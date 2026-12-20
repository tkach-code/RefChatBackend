import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { redisClient } from '@service/redis/base.cache';
import { followerService } from '@service/db/follower.service';
import { PostModel } from '@post/models/post.schema';
import { CommentsModel } from '@comment/models/comment.schema';
import { ReactionModel } from '@reaction/models/reaction.schema';
import type { IPostDocument } from '@post/interfaces/post.interface';
import type { IReactions } from '@reaction/interfaces/reaction.interface';
import { UserModel } from '@user/models/user.schema';
import { NotFoundError } from '@global/helpers/error-handler';
import { Helpers } from '@global/helpers/helpers';
import { userRoom } from '@socket/auth';
import { PresenceCache } from '@service/redis/presence.cache';
import { FollowerCache } from '@service/redis/follower.cache';

const presenceCache: PresenceCache = new PresenceCache();
const followerCache: FollowerCache = new FollowerCache();

// Who may see what (doc/13-privacy-and-blocking.md):
// - A post is seen by its author, and otherwise by: everyone (Public), the author's followers
//   (Followers), nobody else (Private). The values are in post-privacy.ts.
// - A block works both ways: while either user has blocked the other, neither sees the other's
//   profile, posts, comments or reactions, and neither can follow, comment, react or chat.

/** What a request's user may see. Build it once per request with getViewer. */
export interface IViewer {
  userId: string;
  /** Ids of the users the viewer follows. */
  following: Set<string>;
  /** Ids of the users the viewer has blocked or is blocked by. */
  hidden: Set<string>;
  /** The usernames of `hidden`: comments and reactions name their author by username. */
  hiddenUsernames: Set<string>;
}

/** The fields of a post that decide who sees it. */
export interface IPostAccess {
  userId: string;
  privacy: string;
}

const parseIds = (value: string | null | undefined): string[] => {
  const parsed: unknown = value ? Helpers.parseJson(value) : [];
  return Array.isArray(parsed) ? parsed.map((id) => `${id}`) : [];
};

/** Ids of the users that userId has blocked or is blocked by: the Redis user hash, else Mongo. */
export async function hiddenUserIds(userId: string): Promise<Set<string>> {
  const [blocked, blockedBy] = await redisClient.HMGET(`users:${userId}`, ['blocked', 'blockedBy']);
  if (blocked !== null || blockedBy !== null) {
    return new Set([...parseIds(blocked), ...parseIds(blockedBy)]);
  }
  if (!mongoose.isValidObjectId(userId)) {
    return new Set();
  }
  const user = await UserModel.findById(userId, { blocked: 1, blockedBy: 1 }).lean().exec();
  return new Set([...(user?.blocked ?? []), ...(user?.blockedBy ?? [])].map((id) => `${id}`));
}

/** Whether either user has blocked the other. */
export async function isBlockedBetween(userId: string, otherUserId: string): Promise<boolean> {
  return (await hiddenUserIds(userId)).has(`${otherUserId}`);
}

// The cached follow lists hold no key when empty, so an empty list may also mean "not cached":
// ask Mongo then, as the follower controllers do.
async function followingIds(userId: string): Promise<string[]> {
  const cached: string[] = await redisClient.LRANGE(`following:${userId}`, 0, -1);
  return cached.length ? cached : await followerService.getFolloweesIds(userId);
}

async function followerIds(userId: string): Promise<string[]> {
  const cached: string[] = await redisClient.LRANGE(`followers:${userId}`, 0, -1);
  return cached.length ? cached : await followerService.getFollowerIds(userId);
}

async function usernamesOf(userIds: string[]): Promise<Set<string>> {
  if (!userIds.length) {
    return new Set();
  }
  const cached: (string | null)[] = await Promise.all(userIds.map((id) => redisClient.HGET(`users:${id}`, 'username')));
  const missing: string[] = userIds.filter((id, index) => !cached[index] && mongoose.isValidObjectId(id));
  const fromDb = missing.length
    ? await UserModel.find({ _id: { $in: missing } }, { username: 1 })
        .lean()
        .exec()
    : [];
  return new Set([...cached.filter((name): name is string => !!name), ...fromDb.map((user) => `${user.username}`)]);
}

export async function getViewer(userId: string): Promise<IViewer> {
  const [hidden, following] = await Promise.all([hiddenUserIds(userId), followingIds(userId)]);
  return { userId: `${userId}`, following: new Set(following), hidden, hiddenUsernames: await usernamesOf([...hidden]) };
}

export function canSeeUser(viewer: IViewer, userId: string): boolean {
  return !viewer.hidden.has(`${userId}`);
}

export function canSeePost(viewer: IViewer, post: IPostAccess): boolean {
  const author = `${post.userId}`;
  if (author === viewer.userId) {
    return true;
  }
  if (viewer.hidden.has(author)) {
    return false;
  }
  switch (post.privacy) {
    case 'Public':
      return true;
    case 'Followers':
      return viewer.following.has(author);
    default:
      // Private, and any value that is not one of POST_PRIVACY.
      return false;
  }
}

/** Throws NotFoundError when the viewer may not see the user: a block looks like a missing user. */
export function assertCanSeeUser(viewer: IViewer, userId: string): void {
  if (!canSeeUser(viewer, userId)) {
    throw new NotFoundError('User not found');
  }
}

/** Removes items whose author is hidden from the viewer (comments, reactions: by username). */
export function withoutHiddenUsernames<T extends { username?: string }>(viewer: IViewer, items: T[]): T[] {
  return viewer.hiddenUsernames.size ? items.filter((item) => !viewer.hiddenUsernames.has(`${item.username}`)) : items;
}

/**
 * The posts with their `commentsCount` and `reactions` counters lowered by what users hidden from the
 * viewer contributed, so the counts match the comments and reactions the viewer can list.
 *
 * Counted in Mongo, which holds what the counters include: a comment or reaction counts from the
 * moment its queued job has run (seconds after the cache), and a reaction under its `countedType`.
 * Viewers who hide nobody, nearly all of them, cost nothing.
 */
export async function withVisibleCounts<T extends IPostDocument>(viewer: IViewer, posts: T[]): Promise<T[]> {
  if (!viewer.hiddenUsernames.size || !posts.length) {
    return posts;
  }
  const match = {
    postId: {
      $in: posts.filter((post) => mongoose.isValidObjectId(`${post._id}`)).map((post) => new mongoose.Types.ObjectId(`${post._id}`))
    },
    username: { $in: [...viewer.hiddenUsernames] }
  };
  const [comments, reactions] = await Promise.all([
    CommentsModel.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
      { $match: match },
      { $group: { _id: '$postId', count: { $sum: 1 } } }
    ]),
    ReactionModel.aggregate<{ _id: { postId: mongoose.Types.ObjectId; type: string }; count: number }>([
      { $match: match },
      { $group: { _id: { postId: '$postId', type: { $ifNull: ['$countedType', '$type'] } }, count: { $sum: 1 } } }
    ])
  ]);
  if (!comments.length && !reactions.length) {
    return posts;
  }

  const hiddenComments = new Map(comments.map((row) => [`${row._id}`, row.count]));
  const hiddenReactions = new Map<string, Partial<Record<keyof IReactions, number>>>();
  for (const { _id, count } of reactions) {
    // '' is a reaction whose job has not counted it yet.
    if (_id.type) {
      const byType = hiddenReactions.get(`${_id.postId}`) ?? {};
      byType[_id.type as keyof IReactions] = count;
      hiddenReactions.set(`${_id.postId}`, byType);
    }
  }
  return posts.map((post) => {
    const commentsLess = hiddenComments.get(`${post._id}`) ?? 0;
    const reactionsLess = hiddenReactions.get(`${post._id}`);
    if (!commentsLess && !reactionsLess) {
      return post;
    }
    const adjusted: T = { ...post, commentsCount: Math.max(0, Number(post.commentsCount ?? 0) - commentsLess) };
    if (reactionsLess && post.reactions) {
      const counts = { ...post.reactions };
      for (const [type, count] of Object.entries(reactionsLess) as [keyof IReactions, number][]) {
        if (type in counts) {
          counts[type] = Math.max(0, Number(counts[type] ?? 0) - count);
        }
      }
      adjusted.reactions = counts;
    }
    return adjusted;
  });
}

/** The author and privacy of a post: the Redis post hash, else Mongo. Null when there is no such post. */
export async function getPostAccess(postId: string): Promise<IPostAccess | null> {
  if (!mongoose.isValidObjectId(postId)) {
    return null;
  }
  const [userId, privacy] = await redisClient.HMGET(`posts:${postId}`, ['userId', 'privacy']);
  if (userId) {
    return { userId, privacy: `${privacy}` };
  }
  const post = await PostModel.findById(postId, { userId: 1, privacy: 1 }).lean().exec();
  return post ? { userId: `${post.userId}`, privacy: `${post.privacy}` } : null;
}

/** getPostAccess for many posts, from Mongo, keyed by post id; missing posts are left out. */
export async function getPostsAccess(postIds: string[]): Promise<Map<string, IPostAccess>> {
  const ids: string[] = [...new Set(postIds.map((id) => `${id}`))].filter((id) => mongoose.isValidObjectId(id));
  const access = new Map<string, IPostAccess>();
  if (!ids.length) {
    return access;
  }
  // The cache first, as getPostAccess: it has a new post before its Mongo job has run.
  const multi = redisClient.multi();
  for (const id of ids) {
    multi.HMGET(`posts:${id}`, ['userId', 'privacy']);
  }
  const cached = (await multi.exec()) as unknown as [string | null, string | null][];
  const missing: string[] = [];
  ids.forEach((id, index) => {
    const [userId, privacy] = cached[index] ?? [null, null];
    if (userId) {
      access.set(id, { userId, privacy: `${privacy}` });
    } else {
      missing.push(id);
    }
  });
  if (missing.length) {
    const posts = await PostModel.find({ _id: { $in: missing } }, { userId: 1, privacy: 1 })
      .lean()
      .exec();
    for (const post of posts) {
      access.set(`${post._id}`, { userId: `${post.userId}`, privacy: `${post.privacy}` });
    }
  }
  return access;
}

/** Throws NotFoundError unless the post exists and the viewer may see it. */
export async function assertCanSeePost(viewer: IViewer, postId: string): Promise<IPostAccess> {
  const post: IPostAccess | null = await getPostAccess(postId);
  if (!post || !canSeePost(viewer, post)) {
    throw new NotFoundError('Post not found');
  }
  return post;
}

/**
 * The users a socket event about a post goes to: `only` these users, or everyone except `allExcept`.
 * Matches canSeePost, using the user:<id> room every authenticated socket joins.
 */
export type Audience = { only: string[] } | { allExcept: string[] };

export async function postAudience(post: IPostAccess): Promise<Audience> {
  const author = `${post.userId}`;
  if (post.privacy === 'Public') {
    return { allExcept: [...(await hiddenUserIds(author))] };
  }
  if (post.privacy === 'Followers') {
    const [followers, hidden] = await Promise.all([followerIds(author), hiddenUserIds(author)]);
    return { only: [author, ...followers.filter((id) => !hidden.has(id))] };
  }
  return { only: [author] };
}

/** The users who may see userId's profile: everyone except those in a block with them. */
export async function userAudience(userId: string): Promise<Audience> {
  return { allExcept: [...(await hiddenUserIds(userId))] };
}

/** Whether userId is in the audience. */
export function audienceIncludes(audience: Audience, userId: string): boolean {
  return 'only' in audience ? audience.only.includes(`${userId}`) : !audience.allExcept.includes(`${userId}`);
}

/** The audience without the given users. */
export function audienceWithout(audience: Audience, userIds: string[]): Audience {
  if ('only' in audience) {
    const left = new Set(userIds.map(String));
    return { only: audience.only.filter((id) => !left.has(id)) };
  }
  return { allExcept: [...new Set([...audience.allExcept, ...userIds.map(String)])] };
}

/**
 * The online users of an audience who are or were in a block (users:inBlocks): only they can hide
 * someone, so only they may need counts other than the stored ones (withVisibleCounts). A user who
 * is offline gets no event anyway.
 */
export async function onlineViewersInBlocks(audience: Audience): Promise<string[]> {
  const online: string[] = (await presenceCache.getOnlineUsers()).filter((id) => audienceIncludes(audience, id));
  return followerCache.usersInBlocks(online);
}

const rooms = (userIds: string[]): string[] => userIds.map((id) => userRoom(id));

// io.to([]) would reach every socket: an empty `only` sends nothing.
export function emitToAudience(io: Server, audience: Audience, event: string, ...args: unknown[]): void {
  if ('only' in audience) {
    if (audience.only.length) {
      io.to(rooms(audience.only)).emit(event, ...args);
    }
  } else if (audience.allExcept.length) {
    io.except(rooms(audience.allExcept)).emit(event, ...args);
  } else {
    io.emit(event, ...args);
  }
}

/** Sends to everyone outside the audience, e.g. 'delete post' after a post became less visible. */
export function emitOutsideAudience(io: Server, audience: Audience, event: string, ...args: unknown[]): void {
  if ('only' in audience) {
    io.except(rooms(audience.only)).emit(event, ...args);
  } else if (audience.allExcept.length) {
    io.to(rooms(audience.allExcept)).emit(event, ...args);
  }
}
