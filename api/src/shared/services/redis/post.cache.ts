import { BaseCache } from '@service/redis/base.cache';
import Logger from 'bunyan';
import { config } from '@root/config';
import { ServerError } from '@global/helpers/error-handler';
import { ISavePostToCache, IPostDocument } from '@post/interfaces/post.interface';
import { Helpers } from '@global/helpers/helpers';
import { IReactions } from '@reaction/interfaces/reaction.interface';

const log: Logger = config.createLogger('postCache');

// The feed ZSET 'post' and each author's 'userPosts:<uId>' ZSET are scored by the post's createdAt (ms).
export const FEED_KEY = 'post';
export const userPostsKey = (uId: string | number): string => `userPosts:${uId}`;
// Set once the feed has been re-scored from author uId to createdAt (see reindexPostFeed).
export const FEED_REINDEXED_KEY = 'post:feed:createdAt';

// A Date keeps its milliseconds, as Mongo sorts by them; the hash's createdAt string (Date#toString)
// has whole seconds only, which reindexPostFeed accepts for old feeds.
export const postScore = (createdAt: unknown): number => {
  const time: number = createdAt instanceof Date ? createdAt.getTime() : new Date(`${createdAt}`).getTime();
  return Number.isNaN(time) ? Date.now() : time;
};

// The most post ids getFeedFromCache reads per round trip. It starts with twice the posts it still
// needs and doubles that each round trip, so a page from a remembered position reads little more
// than the page.
const FEED_CHUNK = 100;
// The fields a feed filter reads (visibility and the image/video kinds): the walk reads only these.
const FEED_FILTER_FIELDS = ['userId', 'privacy', 'imgId', 'imgVersion', 'gifUrl', 'videoId', 'videoVersion'] as const;

/** Where a feed page ended: its last post's feed score (createdAt in ms) and id. */
export interface IFeedPosition {
  score: number;
  id: string;
}

export interface IFeedPage {
  posts: IPostDocument[];
  // ends[i]: where the (i + 1)-th page counted from the start position ended, for the pages walked
  // (the last one even when it is not full).
  ends: IFeedPosition[];
}

// Each viewer's page ends per feed kind (field = page number), so the next page starts where the last
// one ended instead of walking the feed from the top.
export const feedPagesKey = (viewerId: string, kind: string): string => `feedPages:${viewerId}:${kind}`;
const FEED_PAGES_TTL_S = 60 * 60;

// The feed's order for posts with the same score: Redis orders equal scores by member, and REV reverses
// that. Post ids are 24 lowercase hex characters, so this is also the order of their ObjectIds.
const isAfter = (id: string, position: IFeedPosition): boolean => id < position.id;

/** A string field of a post as cached: missing values become '' (as Mongo's defaults), never "undefined". */
const text = (value: unknown): string => (value === undefined || value === null ? '' : `${value}`);

// Hash fields are strings: parse the ones that are not.
const parseCachedPost = (post: IPostDocument): IPostDocument => {
  post.commentsCount = Helpers.parseJson(`${post.commentsCount}`) as number;
  post.reactions = Helpers.parseJson(`${post.reactions}`) as IReactions;
  post.createdAt = new Date(Helpers.parseJson(`${post.createdAt}`)) as Date;
  return post;
};

export type PostCacheMultiType = string | number | Buffer | unknown[] | IPostDocument | IPostDocument[];

/**
 * The posts:{postId} hash fields of a post, with its author's uId: the same when a post is created and
 * when the cache is rebuilt from Mongo (cache-rebuild.ts).
 */
export function postCacheFields(createdPost: Partial<IPostDocument>, uId: string): Record<string, string> {
  const {
    _id,
    userId,
    username,
    avatarColor,
    profilePicture,
    post,
    bgColor,
    feelings,
    privacy,
    gifUrl,
    commentsCount,
    imgVersion,
    imgId,
    videoId,
    videoVersion,
    reactions,
    createdAt
  } = createdPost;
  return {
    _id: `${_id}`,
    userId: `${userId}`,
    username: text(username),
    avatarColor: text(avatarColor),
    profilePicture: text(profilePicture),
    post: text(post),
    bgColor: text(bgColor),
    feelings: text(feelings),
    privacy: text(privacy),
    gifUrl: text(gifUrl),
    commentsCount: `${commentsCount}`,
    reactions: JSON.stringify(reactions),
    imgVersion: text(imgVersion),
    imgId: text(imgId),
    videoId: text(videoId),
    videoVersion: text(videoVersion),
    uId: `${uId}`,
    createdAt: `${createdAt}`
  };
}

export class PostCache extends BaseCache {
  constructor() {
    super('postCache');
  }

  public async savePostToCache(data: ISavePostToCache): Promise<void> {
    const { key, currentUserId, uId, createdPost } = data;
    const { createdAt } = createdPost;
    const dataToSave: Record<string, string> = postCacheFields(createdPost, uId);

    try {
      const postCount: (string | null)[] = await this.client.HMGET(`users:${currentUserId}`, 'postsCount');
      const multi: ReturnType<typeof this.client.multi> = this.client.multi();
      const score: number = postScore(createdAt);
      multi.ZADD(FEED_KEY, { score, value: `${key}` });
      multi.ZADD(userPostsKey(uId), { score, value: `${key}` });
      for (const [itemKey, itemValue] of Object.entries(dataToSave)) {
        multi.HSET(`posts:${key}`, `${itemKey}`, `${itemValue}`);
      }
      const count: number = parseInt(postCount[0] ?? '0', 10) + 1;
      multi.HSET(`users:${currentUserId}`, 'postsCount', count);
      await multi.exec();
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  /**
   * The posts at [skip, skip + limit) of the feed, newest first, among those `keep` accepts; null when
   * the feed is not cached. What a viewer may see differs per viewer, so a page is not a fixed range of
   * the shared feed: this walks the feed in chunks until the page is full.
   */
  /**
   * A page of the cached feed, newest first: the `limit` posts after the first `skip` that `keep`
   * accepts, counted from `after` (the end of an earlier page) or from the top. Only the fields `keep`
   * needs are read while walking past posts; whole posts only for the page. Null when the feed is not
   * cached.
   */
  public async getFeedFromCache(
    keep: (post: IPostDocument) => boolean,
    skip: number,
    limit: number,
    after: IFeedPosition | null = null
  ): Promise<IFeedPage | null> {
    try {
      if (!(await this.client.EXISTS(FEED_KEY))) {
        return null;
      }
      const page: IFeedPosition[] = [];
      const ends: IFeedPosition[] = [];
      let matched = 0;
      let start: number = after ? await this.feedRankAfter(after) : 0;
      let chunk: number = Math.min(FEED_CHUNK, 2 * (skip + limit));
      walk: for (; ; start += chunk, chunk = Math.min(2 * chunk, FEED_CHUNK)) {
        const entries: { value: string; score: number }[] = await this.client.ZRANGE_WITHSCORES(FEED_KEY, start, start + chunk - 1, {
          REV: true
        });
        const multi: ReturnType<typeof this.client.multi> = this.client.multi();
        for (const { value } of entries) {
          multi.HMGET(`posts:${value}`, [...FEED_FILTER_FIELDS]);
        }
        const replies = (entries.length ? await multi.exec() : []) as unknown as (string | null)[][];
        for (const [index, fields] of replies.entries()) {
          // A post hash can be gone while its id is still in the feed (deleted in between).
          if (!fields?.[0]) {
            continue;
          }
          const post = Object.fromEntries(FEED_FILTER_FIELDS.map((field, i) => [field, fields[i] ?? '']));
          if (!keep(post as unknown as IPostDocument)) {
            continue;
          }
          const position: IFeedPosition = { score: entries[index].score, id: entries[index].value };
          if (++matched > skip) {
            page.push(position);
          }
          if (matched % limit === 0) {
            ends.push(position);
          }
          if (matched === skip + limit) {
            break walk;
          }
        }
        if (entries.length < chunk) {
          break;
        }
      }
      if (matched % limit && page.length) {
        ends.push(page[page.length - 1]);
      }
      return { posts: await this.getPostsByIds(page.map(({ id }) => id)), ends };
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  // How many feed entries come before or at a position: the rank the next page starts at. The position's
  // own post may be gone, so this counts by score.
  private async feedRankAfter(position: IFeedPosition): Promise<number> {
    const [higher, sameScore] = await Promise.all([
      this.client.ZCOUNT(FEED_KEY, `(${position.score}`, '+inf'),
      this.client.ZRANGE(FEED_KEY, position.score, position.score, { BY: 'SCORE' })
    ]);
    return higher + sameScore.filter((id: string) => !isAfter(id, position)).length;
  }

  private async getPostsByIds(ids: string[]): Promise<IPostDocument[]> {
    if (!ids.length) {
      return [];
    }
    const multi: ReturnType<typeof this.client.multi> = this.client.multi();
    for (const id of ids) {
      multi.HGETALL(`posts:${id}`);
    }
    const replies = (await multi.exec()) as unknown as IPostDocument[];
    return replies.filter((reply) => reply && Object.keys(reply).length).map(parseCachedPost);
  }

  /**
   * Where to start a viewer's feed page: after the end of the deepest earlier page served to them
   * (and `skip` the pages between), or at the top.
   */
  public async getFeedStart(
    viewerId: string,
    kind: string,
    page: number,
    limit: number
  ): Promise<{ after: IFeedPosition | null; skip: number; fromPage: number }> {
    if (page > 1) {
      const ends: Record<string, string> = await this.client.HGETALL(feedPagesKey(viewerId, kind));
      const fromPage: number = Math.max(
        0,
        ...Object.keys(ends)
          .map(Number)
          .filter((known: number) => known < page)
      );
      if (fromPage) {
        return { after: JSON.parse(ends[fromPage]) as IFeedPosition, skip: (page - 1 - fromPage) * limit, fromPage };
      }
    }
    return { after: null, skip: (page - 1) * limit, fromPage: 0 };
  }

  /**
   * Remembers where the viewer's pages ended (ends[i] = page firstPage + i). Page 1 starts over: new
   * posts may have moved every later page.
   */
  public async saveFeedEnds(viewerId: string, kind: string, firstPage: number, ends: IFeedPosition[], reset: boolean): Promise<void> {
    const key: string = feedPagesKey(viewerId, kind);
    const multi: ReturnType<typeof this.client.multi> = this.client.multi();
    if (reset) {
      multi.DEL(key);
    }
    for (const [index, end] of ends.entries()) {
      multi.HSET(key, `${firstPage + index}`, JSON.stringify(end));
    }
    multi.EXPIRE(key, FEED_PAGES_TTL_S);
    await multi.exec();
  }

  /** One post from its posts:{postId} hash, or null when it is not cached. */
  public async getPostFromCache(postId: string): Promise<IPostDocument | null> {
    try {
      const [post] = await this.getPostsByIds([postId]);
      return post ?? null;
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  public async getUserPostsFromCache(uId: number): Promise<IPostDocument[]> {
    try {
      const reply: string[] = await this.client.ZRANGE(userPostsKey(uId), 0, -1, { REV: true });
      const multi: ReturnType<typeof this.client.multi> = this.client.multi();
      for (const value of reply) {
        multi.HGETALL(`posts:${value}`);
      }
      const replies: PostCacheMultiType = (await multi.exec()) as PostCacheMultiType;
      const postReplies: IPostDocument[] = [];
      for (const post of replies as IPostDocument[]) {
        post.commentsCount = Helpers.parseJson(`${post.commentsCount}`) as number;
        post.reactions = Helpers.parseJson(`${post.reactions}`) as IReactions;
        post.createdAt = new Date(Helpers.parseJson(`${post.createdAt}`)) as Date;
        postReplies.push(post);
      }
      return postReplies;
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  public async getTotalUserPostsInCache(uId: number): Promise<number> {
    try {
      const count: number = await this.client.ZCARD(userPostsKey(uId));
      return count;
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  // One-time migration: the feed used to be scored by author uId. Re-scores every cached post by createdAt and
  // builds the per-author sets. Safe to run more than once and from several processes at the same time.
  public async reindexPostFeed(): Promise<number> {
    try {
      if (await this.client.EXISTS(FEED_REINDEXED_KEY)) {
        return 0;
      }
      const postIds: string[] = await this.client.ZRANGE(FEED_KEY, 0, -1);
      for (const postId of postIds) {
        const [createdAt, uId, userId]: (string | null)[] = await this.client.HMGET(`posts:${postId}`, ['createdAt', 'uId', 'userId']);
        const authorUId: string | null = uId ?? (userId ? await this.client.HGET(`users:${userId}`, 'uId') : null);
        const score: number = postScore(createdAt);
        const multi: ReturnType<typeof this.client.multi> = this.client.multi();
        multi.ZADD(FEED_KEY, { score, value: postId });
        if (authorUId) {
          multi.ZADD(userPostsKey(authorUId), { score, value: postId });
          multi.HSET(`posts:${postId}`, 'uId', authorUId);
        }
        await multi.exec();
      }
      await this.client.SET(FEED_REINDEXED_KEY, new Date().toISOString());
      return postIds.length;
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  // The id of the post's author, or null when the post is not in the cache.
  public async getPostOwnerFromCache(key: string): Promise<string | null> {
    try {
      return (await this.client.HGET(`posts:${key}`, 'userId')) ?? null;
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  public async deletePostFromCache(key: string, currentUserId: string): Promise<void> {
    try {
      const [postCount, userUId]: (string | null)[] = await this.client.HMGET(`users:${currentUserId}`, ['postsCount', 'uId']);
      const postUId: string | null = (await this.client.HGET(`posts:${key}`, 'uId')) ?? userUId;
      const multi: ReturnType<typeof this.client.multi> = this.client.multi();
      multi.ZREM(FEED_KEY, `${key}`);
      if (postUId) {
        multi.ZREM(userPostsKey(postUId), `${key}`);
      }
      multi.DEL(`posts:${key}`);
      multi.DEL(`comments:${key}`);
      multi.DEL(`reactions:${key}`);
      multi.DEL(`reactionVersions:${key}`);
      const count: number = parseInt(postCount ?? '0', 10) - 1;
      multi.HSET(`users:${currentUserId}`, 'postsCount', count);
      await multi.exec();
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  public async updatePostInCache(key: string, updatedPost: IPostDocument): Promise<IPostDocument> {
    const { post, bgColor, feelings, privacy, gifUrl, imgVersion, imgId, videoId, videoVersion, profilePicture } = updatedPost;
    const dataToSave = { post, bgColor, feelings, privacy, gifUrl, videoId, videoVersion, profilePicture, imgVersion, imgId };

    try {
      // A field the update leaves out keeps its value (privacy in particular must not become "undefined").
      for (const [itemKey, itemValue] of Object.entries(dataToSave)) {
        if (itemValue !== undefined) {
          await this.client.HSET(`posts:${key}`, `${itemKey}`, `${itemValue}`);
        }
      }
      const multi: ReturnType<typeof this.client.multi> = this.client.multi();
      multi.HGETALL(`posts:${key}`);
      const reply: PostCacheMultiType = (await multi.exec()) as PostCacheMultiType;
      const postReply = reply as IPostDocument[];
      postReply[0].commentsCount = Helpers.parseJson(`${postReply[0].commentsCount}`) as number;
      postReply[0].reactions = Helpers.parseJson(`${postReply[0].reactions}`) as IReactions;
      postReply[0].createdAt = new Date(Helpers.parseJson(`${postReply[0].createdAt}`)) as Date;

      return postReply[0];
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }
}
