import { Request, Response } from 'express';
import HTTP_STATUS from 'http-status-codes';
import { IPostDocument } from '@post/interfaces/post.interface';
import { IFeedPage, IFeedPosition, PostCache } from '@service/redis/post.cache';
import { FeedKind, postService } from '@service/db/post.service';
import { Helpers } from '@global/helpers/helpers';
import { assertCanSeePost, canSeePost, getViewer, IViewer, withVisibleCounts } from '@global/helpers/visibility';
import { NotFoundError } from '@global/helpers/error-handler';

const postCache: PostCache = new PostCache();
const PAGE_SIZE = 10;

const hasImage = (post: IPostDocument): boolean => !!((post.imgId && post.imgVersion) || post.gifUrl);
const hasVideo = (post: IPostDocument): boolean => !!(post.videoId && post.videoVersion);
const kindFilter: Record<FeedKind, (post: IPostDocument) => boolean> = { all: () => true, images: hasImage, videos: hasVideo };

// A page of the posts the current user may see (privacy and blocks), from the cached feed or Mongo,
// with counters that leave out the comments and reactions of users hidden from them. A page starts
// where the page before it ended when it was served to this user, so a deep page doesn't walk the feed
// from the top, and scrolling doesn't repeat posts when new ones arrive; page 1 starts over.
async function feedPage(req: Request, kind: FeedKind): Promise<{ viewer: IViewer; posts: IPostDocument[] }> {
  const { skip, limit } = Helpers.page(Helpers.params(req).page, PAGE_SIZE);
  const page: number = skip / limit + 1;
  const viewer: IViewer = await getViewer(`${req.currentUser!.userId}`);
  const keep = (post: IPostDocument): boolean =>
    kindFilter[kind](post) && canSeePost(viewer, { userId: `${post.userId}`, privacy: `${post.privacy}` });
  const start = await postCache.getFeedStart(viewer.userId, kind, page, limit);
  const cached: IFeedPage | null = await postCache.getFeedFromCache(keep, start.skip, limit, start.after);
  let posts: IPostDocument[];
  if (cached) {
    posts = cached.posts;
    await postCache.saveFeedEnds(viewer.userId, kind, start.fromPage + 1, cached.ends, page === 1);
  } else {
    posts = await postService.getFeed(viewer, kind, start.skip, limit, start.after);
    const last: IPostDocument | undefined = posts[posts.length - 1];
    const end: IFeedPosition[] = last ? [{ score: new Date(last.createdAt!).getTime(), id: `${last._id}` }] : [];
    await postCache.saveFeedEnds(viewer.userId, kind, page, end, page === 1);
  }
  return { viewer, posts: await withVisibleCounts(viewer, posts) };
}

export class Get {
  public async posts(req: Request, res: Response): Promise<void> {
    const { viewer, posts } = await feedPage(req, 'all');
    // Counted in Mongo, which can trail the cache by the few seconds a queued post job takes.
    const totalPosts: number = await postService.countFeed(viewer, 'all');
    res.status(HTTP_STATUS.OK).json({ message: 'All posts', posts, totalPosts });
  }

  // One post, for a link or a notification: 404 when it is missing or the current user may not see it,
  // with counters that leave out the comments and reactions of users hidden from them.
  public async post(req: Request, res: Response): Promise<void> {
    const { postId } = Helpers.params(req);
    const viewer: IViewer = await getViewer(`${req.currentUser!.userId}`);
    await assertCanSeePost(viewer, postId);
    const post: IPostDocument | null = (await postCache.getPostFromCache(postId)) ?? (await postService.getPostById(postId));
    if (!post) {
      throw new NotFoundError('Post not found');
    }
    const [visible] = await withVisibleCounts(viewer, [post]);
    res.status(HTTP_STATUS.OK).json({ message: 'Single post', post: visible });
  }

  public async postsWithImages(req: Request, res: Response): Promise<void> {
    const { posts } = await feedPage(req, 'images');
    res.status(HTTP_STATUS.OK).json({ message: 'All posts with images', posts });
  }

  public async postsWithVideos(req: Request, res: Response): Promise<void> {
    const { posts } = await feedPage(req, 'videos');
    res.status(HTTP_STATUS.OK).json({ message: 'All posts with videos', posts });
  }
}
