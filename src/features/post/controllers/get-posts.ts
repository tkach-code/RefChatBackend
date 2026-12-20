import { Request, Response } from 'express';
import HTTP_STATUS from 'http-status-codes';
import { IPostDocument } from '@post/interfaces/post.interface';
import { PostCache } from '@service/redis/post.cache';
import { FeedKind, postService } from '@service/db/post.service';
import { Helpers } from '@global/helpers/helpers';
import { canSeePost, getViewer, IViewer, withVisibleCounts } from '@global/helpers/visibility';

const postCache: PostCache = new PostCache();
const PAGE_SIZE = 10;

const hasImage = (post: IPostDocument): boolean => !!((post.imgId && post.imgVersion) || post.gifUrl);
const hasVideo = (post: IPostDocument): boolean => !!(post.videoId && post.videoVersion);
const kindFilter: Record<FeedKind, (post: IPostDocument) => boolean> = { all: () => true, images: hasImage, videos: hasVideo };

// A page of the posts the current user may see (privacy and blocks), from the cached feed or Mongo,
// with counters that leave out the comments and reactions of users hidden from them.
async function feedPage(req: Request, kind: FeedKind): Promise<{ viewer: IViewer; posts: IPostDocument[] }> {
  const { skip, limit } = Helpers.page(Helpers.params(req).page, PAGE_SIZE);
  const viewer: IViewer = await getViewer(`${req.currentUser!.userId}`);
  const keep = (post: IPostDocument): boolean =>
    kindFilter[kind](post) && canSeePost(viewer, { userId: `${post.userId}`, privacy: `${post.privacy}` });
  const cached: IPostDocument[] | null = await postCache.getFeedFromCache(keep, skip, limit);
  const posts: IPostDocument[] = cached ?? (await postService.getFeed(viewer, kind, skip, limit));
  return { viewer, posts: await withVisibleCounts(viewer, posts) };
}

export class Get {
  public async posts(req: Request, res: Response): Promise<void> {
    const { viewer, posts } = await feedPage(req, 'all');
    // Counted in Mongo, which can trail the cache by the few seconds a queued post job takes.
    const totalPosts: number = await postService.countFeed(viewer, 'all');
    res.status(HTTP_STATUS.OK).json({ message: 'All posts', posts, totalPosts });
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
