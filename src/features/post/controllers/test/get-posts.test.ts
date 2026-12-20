import { Request, Response } from 'express';
import { authUserPayload } from '@root/mocks/auth.mock';
import { postMockData, postMockRequest, postMockResponse } from '@root/mocks/post.mock';
import { PostCache } from '@service/redis/post.cache';
import { Get } from '@post/controllers/get-posts';
import { postService } from '@service/db/post.service';
import { IPostDocument } from '@post/interfaces/post.interface';
import { getViewer } from '@global/helpers/visibility';
import { testViewer } from '@root/mocks/visibility.mock';

jest.useFakeTimers();
jest.mock('@service/queues/base.queue');
jest.mock('@service/redis/post.cache');
jest.mock('@global/helpers/visibility', () => jest.requireActual('@root/mocks/visibility.mock').visibilityMock());

const OTHER = '6064861bc25eaa5a5d2f9bf4';
const STRANGER = '6064861bc25eaa5a5d2f9bf5';
const post = (fields: Partial<IPostDocument>): IPostDocument => ({ ...postMockData, ...fields }) as IPostDocument;

// The filter the controller hands to getFeedFromCache.
const keepOf = (): ((post: IPostDocument) => boolean) => jest.mocked(PostCache.prototype.getFeedFromCache).mock.calls[0][0];

describe('Get', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.clearAllTimers();
  });

  describe('posts', () => {
    it('should send the visible page of the cached feed and the visible count', async () => {
      const req: Request = postMockRequest({} as never, authUserPayload, { page: '1' }) as Request;
      const res: Response = postMockResponse();
      jest.spyOn(PostCache.prototype, 'getFeedFromCache').mockResolvedValue([postMockData]);
      jest.spyOn(postService, 'countFeed').mockResolvedValue(1);

      await Get.prototype.posts(req, res);
      expect(PostCache.prototype.getFeedFromCache).toHaveBeenCalledWith(expect.any(Function), 0, 10);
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
      expect(postService.getFeed).toHaveBeenCalledWith(testViewer(authUserPayload.userId), 'all', 10, 10);
      expect(res.json).toHaveBeenCalledWith({ message: 'All posts', posts: [postMockData], totalPosts: 11 });
    });

    it('should keep only the posts the viewer may see', async () => {
      jest.mocked(getViewer).mockResolvedValueOnce(testViewer(authUserPayload.userId, { following: [OTHER], hidden: [STRANGER] }));
      jest.spyOn(PostCache.prototype, 'getFeedFromCache').mockResolvedValue([]);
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
      jest.spyOn(PostCache.prototype, 'getFeedFromCache').mockResolvedValue([postMockData]);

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
      expect(postService.getFeed).toHaveBeenCalledWith(testViewer(authUserPayload.userId), 'images', 0, 10);
    });
  });

  describe('postsWithVideos', () => {
    it('should keep only visible posts with a video', async () => {
      const req: Request = postMockRequest({} as never, authUserPayload, { page: '1' }) as Request;
      const res: Response = postMockResponse();
      jest.spyOn(PostCache.prototype, 'getFeedFromCache').mockResolvedValue([]);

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
      expect(postService.getFeed).toHaveBeenCalledWith(testViewer(authUserPayload.userId), 'videos', 20, 10);
    });
  });
});
