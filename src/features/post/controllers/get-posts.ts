import { Request, Response } from 'express';
import HTTP_STATUS from 'http-status-codes';
import { IPostDocument } from '@post/interfaces/post.interface';
import { PostCache } from '@service/redis/post.cache';
import { postService } from '@service/db/post.service';
import { Helpers } from '@global/helpers/helpers';

const postCache: PostCache = new PostCache();
const PAGE_SIZE = 10;

export class Get {
  public async posts(req: Request, res: Response): Promise<void> {
    const { skip, limit, start, end } = Helpers.page(Helpers.params(req).page, PAGE_SIZE);
    let posts: IPostDocument[];
    let totalPosts: number;
    const cachedPosts: IPostDocument[] = await postCache.getPostsFromCache('post', start, end);
    if (cachedPosts.length) {
      posts = cachedPosts;
      totalPosts = await postCache.getTotalPostsInCache();
    } else {
      posts = await postService.getPosts({}, skip, limit, { createdAt: -1 });
      totalPosts = await postService.postsCount();
    }
    res.status(HTTP_STATUS.OK).json({ message: 'All posts', posts, totalPosts });
  }

  public async postsWithImages(req: Request, res: Response): Promise<void> {
    const { skip, limit, start, end } = Helpers.page(Helpers.params(req).page, PAGE_SIZE);

    const cachedPosts: IPostDocument[] = await postCache.getPostsWithImagesFromCache('post', start, end);
    const posts: IPostDocument[] = cachedPosts.length
      ? cachedPosts
      : await postService.getPosts({ imgId: '$ne', gifUrl: '$ne' }, skip, limit, { createdAt: -1 });
    res.status(HTTP_STATUS.OK).json({ message: 'All posts with images', posts });
  }

  public async postsWithVideos(req: Request, res: Response): Promise<void> {
    const { skip, limit, start, end } = Helpers.page(Helpers.params(req).page, PAGE_SIZE);

    const cachedPosts: IPostDocument[] = await postCache.getPostsWithVideosFromCache('post', start, end);
    const posts: IPostDocument[] = cachedPosts.length
      ? cachedPosts
      : await postService.getPosts({ videoId: '$ne' }, skip, limit, { createdAt: -1 });
    res.status(HTTP_STATUS.OK).json({ message: 'All posts with videos', posts });
  }
}
