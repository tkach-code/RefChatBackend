import { Request, Response } from 'express';
import { authUserPayload } from '@root/mocks/auth.mock';
import { postMockData, postMockRequest, postMockResponse } from '@root/mocks/post.mock';
import { IFeedPage, IFeedPosition, PostCache } from '@service/redis/post.cache';
import { Get } from '@post/controllers/get-posts';
import { postService } from '@service/db/post.service';
import { IPostDocument } from '@post/interfaces/post.interface';
import { assertCanSeePost, getViewer, withVisibleCounts } from '@global/helpers/visibility';
import { NotFoundError } from '@global/helpers/error-handler';
import { testViewer } from '@root/mocks/visibility.mock';

jest.useFakeTimers();
jest.mock('@service/queues/base.queue');
jest.mock('@service/redis/post.cache');
jest.mock('@global/helpers/visibility', () => jest.requireActual('@root/mocks/visibility.mock').visibilityMock());

const OTHER = '6064861bc25eaa5a5d2f9bf4';
const STRANGER = '6064861bc25eaa5a5d2f9bf5';
const post = (fields: Partial<IPostDocument>): IPostDocument => ({ ...postMockData, ...fields }) as IPostDocument;

const page = (posts: IPostDocument[], ends: IFeedPosition[] = []): IFeedPage => ({ posts, ends });
const END_OF_PAGE_1: IFeedPosition = { score: 1700000000000, id: '6064861bc25eaa5a5d2f9c01' };

// The filter the controller hands to getFeedFromCache.
const keepOf = (): ((post: IPostDocument) => boolean) => jest.mocked(PostCache.prototype.getFeedFromCache).mock.calls[0][0];

describe('Get', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    // No page ends remembered: count from the top.
    jest
      .spyOn(PostCache.prototype, 'getFeedStart')
      .mockImplementation(async (_viewerId, _kind, pageNumber, limit) => ({ after: null, skip: (pageNumber - 1) * limit, fromPage: 0 }));
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.clearAllTimers();
  });

  describe('posts', () => {
    it('should send the visible page of the cached feed and the visible count', async () => {
      const req: Request = postMockRequest({} as never, authUserPayload, { page: '1' }) as Request;
      const res: Response = postMockResponse();
      jest.spyOn(PostCache.prototype, 'getFeedFromCache').mockResolvedValue(page([postMockData], [END_OF_PAGE_1]));
      jest.spyOn(postService, 'countFeed').mockResolvedValue(1);

      await Get.prototype.posts(req, res);
      expect(PostCache.prototype.getFeedFromCache).toHaveBeenCalledWith(expect.any(Function), 0, 10, null);
      // Page 1 starts the remembered page ends over.
      expect(PostCache.prototype.saveFeedEnds).toHaveBeenCalledWith(`${authUserPayload.userId}`, 'all', 1, [END_OF_PAGE_1], true);
      expect(postService.countFeed).toHaveBeenCalledWith(testViewer(authUserPayload.userId), 'all');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: 'All posts', posts: [postMockData], totalPosts: 1 });
    });

    it('should read Mongo when the feed is not cached', async () => {
      const req: Request = postMockRequest({} as never, authUserPayload, { page: '2' }) as Request;
      const res: Response = postMockResponse();
      jest.spyOn(PostCache.prototype, 'getFeedFromCache').mockResolvedValue(null);
      jest.spyOn(postService, 'getFeed').mockResolvedValue([postMockData]);
      jest.spyOn(postService, 'countFeed').mockResolvedValue(11);

      await Get.prototype.posts(req, res);
      expect(postService.getFeed).toHaveBeenCalledWith(testViewer(authUserPayload.userId), 'all', 10, 10, null);
      expect(res.json).toHaveBeenCalledWith({ message: 'All posts', posts: [postMockData], totalPosts: 11 });
    });

    it('should start a page where the page before it ended, and remember where it ends', async () => {
      const END_OF_PAGE_2: IFeedPosition = { score: 1690000000000, id: '6064861bc25eaa5a5d2f9c02' };
      jest.mocked(PostCache.prototype.getFeedStart).mockResolvedValueOnce({ after: END_OF_PAGE_1, skip: 0, fromPage: 1 });
      jest.spyOn(PostCache.prototype, 'getFeedFromCache').mockResolvedValue(page([postMockData], [END_OF_PAGE_2]));
      jest.spyOn(postService, 'countFeed').mockResolvedValue(11);

      await Get.prototype.posts(postMockRequest({} as never, authUserPayload, { page: '2' }) as Request, postMockResponse());
      expect(PostCache.prototype.getFeedStart).toHaveBeenCalledWith(`${authUserPayload.userId}`, 'all', 2, 10);
      expect(PostCache.prototype.getFeedFromCache).toHaveBeenCalledWith(expect.any(Function), 0, 10, END_OF_PAGE_1);
      expect(PostCache.prototype.saveFeedEnds).toHaveBeenCalledWith(`${authUserPayload.userId}`, 'all', 2, [END_OF_PAGE_2], false);
    });

    it('should page Mongo from the remembered end too, and remember where its page ends', async () => {
      const last = post({ _id: '6064861bc25eaa5a5d2f9c09', createdAt: new Date(1680000000000) } as never);
      jest.mocked(PostCache.prototype.getFeedStart).mockResolvedValueOnce({ after: END_OF_PAGE_1, skip: 10, fromPage: 1 });
      jest.spyOn(PostCache.prototype, 'getFeedFromCache').mockResolvedValue(null);
      jest.spyOn(postService, 'getFeed').mockResolvedValue([postMockData, last]);
      jest.spyOn(postService, 'countFeed').mockResolvedValue(30);

      await Get.prototype.posts(postMockRequest({} as never, authUserPayload, { page: '3' }) as Request, postMockResponse());
      expect(postService.getFeed).toHaveBeenCalledWith(testViewer(authUserPayload.userId), 'all', 10, 10, END_OF_PAGE_1);
      expect(PostCache.prototype.saveFeedEnds).toHaveBeenCalledWith(
        `${authUserPayload.userId}`,
        'all',
        3,
        [{ score: 1680000000000, id: '6064861bc25eaa5a5d2f9c09' }],
        false
      );
    });

    it('should keep only the posts the viewer may see', async () => {
      jest.mocked(getViewer).mockResolvedValueOnce(testViewer(authUserPayload.userId, { following: [OTHER], hidden: [STRANGER] }));
      jest.spyOn(PostCache.prototype, 'getFeedFromCache').mockResolvedValue(page([]));
      jest.spyOn(postService, 'countFeed').mockResolvedValue(0);
      await Get.prototype.posts(postMockRequest({} as never, authUserPayload, { page: '1' }) as Request, postMockResponse());

      const keep = keepOf();
      const me = `${authUserPayload.userId}`;
      expect(keep(post({ userId: me, privacy: 'Private' }))).toBe(true);
      expect(keep(post({ userId: OTHER, privacy: 'Public' }))).toBe(true);
      expect(keep(post({ userId: OTHER, privacy: 'Followers' }))).toBe(true);
      expect(keep(post({ userId: OTHER, privacy: 'Private' }))).toBe(false);
      expect(keep(post({ userId: '6064861bc25eaa5a5d2f9bf6', privacy: 'Followers' }))).toBe(false);
      expect(keep(post({ userId: STRANGER, privacy: 'Public' }))).toBe(false);
    });
  });

  describe('postsWithImages', () => {
    it('should keep only visible posts with an image or gif', async () => {
      const req: Request = postMockRequest({} as never, authUserPayload, { page: '1' }) as Request;
      const res: Response = postMockResponse();
      jest.spyOn(PostCache.prototype, 'getFeedFromCache').mockResolvedValue(page([postMockData]));

      await Get.prototype.postsWithImages(req, res);
      const keep = keepOf();
      expect(keep(post({ userId: OTHER, privacy: 'Public', imgId: 'img', imgVersion: '1', gifUrl: '' }))).toBe(true);
      expect(keep(post({ userId: OTHER, privacy: 'Public', imgId: '', imgVersion: '', gifUrl: 'https://gif' }))).toBe(true);
      expect(keep(post({ userId: OTHER, privacy: 'Public', imgId: '', imgVersion: '', gifUrl: '' }))).toBe(false);
      expect(keep(post({ userId: OTHER, privacy: 'Private', imgId: 'img', imgVersion: '1' }))).toBe(false);
      expect(res.json).toHaveBeenCalledWith({ message: 'All posts with images', posts: [postMockData] });
    });

    it('should read Mongo when the feed is not cached', async () => {
      const req: Request = postMockRequest({} as never, authUserPayload, { page: '1' }) as Request;
      jest.spyOn(PostCache.prototype, 'getFeedFromCache').mockResolvedValue(null);
      jest.spyOn(postService, 'getFeed').mockResolvedValue([]);
      await Get.prototype.postsWithImages(req, postMockResponse());
      expect(postService.getFeed).toHaveBeenCalledWith(testViewer(authUserPayload.userId), 'images', 0, 10, null);
    });
  });

  describe('post', () => {
    const POST_ID = '6064861bc25eaa5a5d2f9c05';
    const request = (): Request => postMockRequest({} as never, authUserPayload, { postId: POST_ID }) as Request;

    it('should send the cached post the current user may see', async () => {
      const res: Response = postMockResponse();
      jest.spyOn(PostCache.prototype, 'getPostFromCache').mockResolvedValue(postMockData);
      jest.spyOn(postService, 'getPostById');

      await Get.prototype.post(request(), res);
      expect(assertCanSeePost).toHaveBeenCalledWith(testViewer(authUserPayload.userId), POST_ID);
      expect(PostCache.prototype.getPostFromCache).toHaveBeenCalledWith(POST_ID);
      expect(postService.getPostById).not.toHaveBeenCalled();
      expect(withVisibleCounts).toHaveBeenCalledWith(testViewer(authUserPayload.userId), [postMockData]);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({ message: 'Single post', post: postMockData });
    });

    it('should read Mongo when the post is not cached', async () => {
      const res: Response = postMockResponse();
      jest.spyOn(PostCache.prototype, 'getPostFromCache').mockResolvedValue(null);
      jest.spyOn(postService, 'getPostById').mockResolvedValue(postMockData);

      await Get.prototype.post(request(), res);
      expect(postService.getPostById).toHaveBeenCalledWith(POST_ID);
      expect(res.json).toHaveBeenCalledWith({ message: 'Single post', post: postMockData });
    });

    it('should throw not found for a post the current user may not see, without reading it', async () => {
      const res: Response = postMockResponse();
      jest.mocked(assertCanSeePost).mockRejectedValueOnce(new NotFoundError('Post not found'));
      jest.spyOn(PostCache.prototype, 'getPostFromCache');

      await expect(Get.prototype.post(request(), res)).rejects.toMatchObject({ statusCode: 404, message: 'Post not found' });
      expect(PostCache.prototype.getPostFromCache).not.toHaveBeenCalled();
      expect(res.status).not.toHaveBeenCalled();
    });

    it('should throw not found when the post is gone from the cache and Mongo', async () => {
      const res: Response = postMockResponse();
      jest.spyOn(PostCache.prototype, 'getPostFromCache').mockResolvedValue(null);
      jest.spyOn(postService, 'getPostById').mockResolvedValue(null);

      await expect(Get.prototype.post(request(), res)).rejects.toMatchObject({ statusCode: 404, message: 'Post not found' });
      expect(res.status).not.toHaveBeenCalled();
    });
  });

  describe('postsWithVideos', () => {
    it('should keep only visible posts with a video', async () => {
      const req: Request = postMockRequest({} as never, authUserPayload, { page: '1' }) as Request;
      const res: Response = postMockResponse();
      jest.spyOn(PostCache.prototype, 'getFeedFromCache').mockResolvedValue(page([]));

      await Get.prototype.postsWithVideos(req, res);
      const keep = keepOf();
      expect(keep(post({ userId: OTHER, privacy: 'Public', videoId: 'vid', videoVersion: '1' }))).toBe(true);
      expect(keep(post({ userId: OTHER, privacy: 'Public', videoId: '', videoVersion: '' }))).toBe(false);
      expect(res.json).toHaveBeenCalledWith({ message: 'All posts with videos', posts: [] });
    });

    it('should read Mongo when the feed is not cached', async () => {
      const req: Request = postMockRequest({} as never, authUserPayload, { page: '3' }) as Request;
      jest.spyOn(PostCache.prototype, 'getFeedFromCache').mockResolvedValue(null);
      jest.spyOn(postService, 'getFeed').mockResolvedValue([]);
      await Get.prototype.postsWithVideos(req, postMockResponse());
      expect(postService.getFeed).toHaveBeenCalledWith(testViewer(authUserPayload.userId), 'videos', 20, 10, null);
    });
  });
});
