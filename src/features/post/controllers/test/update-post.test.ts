/* eslint-disable @typescript-eslint/no-explicit-any */
import { Request, Response } from 'express';
import { Server } from 'socket.io';
import { authUserPayload } from '@root/mocks/auth.mock';
import * as postServer from '@socket/post';
import { postMockData, postMockRequest, postMockResponse, updatedPost, updatedPostWithImage } from '@root/mocks/post.mock';
import { PostCache } from '@service/redis/post.cache';
import { postQueue } from '@service/queues/post.queue';
import { imageQueue } from '@service/queues/image.queue';
import { Update } from '@post/controllers/update-post';
import * as mediaUpload from '@global/helpers/media-upload';
import { postService } from '@service/db/post.service';
import { CustomError } from '@global/helpers/error-handler';

jest.useFakeTimers();
jest.mock('@service/queues/base.queue');
jest.mock('@service/redis/post.cache');
jest.mock('@service/db/post.service');
jest.mock('@global/helpers/media-upload');
jest.mock('@global/helpers/visibility', () => jest.requireActual('@root/mocks/visibility.mock').visibilityMock());

// Set the module's socket object the way the server does at startup.
new postServer.SocketIOPostHandler(new Server());

describe('Update', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(PostCache.prototype, 'getPostOwnerFromCache').mockResolvedValue(`${authUserPayload.userId}`);
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.clearAllTimers();
  });

  describe('posts', () => {
    it('should send correct json response', async () => {
      const req: Request = postMockRequest(updatedPost, authUserPayload, { postId: `${postMockData._id}` }) as Request;
      const res: Response = postMockResponse();
      const postSpy = jest.spyOn(PostCache.prototype, 'updatePostInCache').mockResolvedValue(postMockData);
      jest.spyOn(postServer.socketIOPostObject, 'emit');
      jest.spyOn(postQueue, 'addPostJob');

      await Update.prototype.posts(req, res);
      expect(postSpy).toHaveBeenCalledWith(`${postMockData._id}`, updatedPost);
      expect(postServer.socketIOPostObject.emit).toHaveBeenCalledWith('update post', postMockData, 'posts');
      expect(postQueue.addPostJob).toHaveBeenCalledWith('updatePostInDB', { key: `${postMockData._id}`, value: postMockData });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Post updated successfully'
      });
    });
  });

  describe('ownership', () => {
    it('should reject updating a post owned by another user with 403', async () => {
      jest.spyOn(PostCache.prototype, 'getPostOwnerFromCache').mockResolvedValue('someone-else');
      const req: Request = postMockRequest(updatedPost, authUserPayload, { postId: `${postMockData._id}` }) as Request;
      const updateSpy = jest.spyOn(PostCache.prototype, 'updatePostInCache');
      await expect(Update.prototype.posts(req, postMockResponse())).rejects.toMatchObject({ statusCode: 403 });
      expect(updateSpy).not.toHaveBeenCalled();
    });

    it('should fall back to Mongo and return 404 when the post does not exist', async () => {
      jest.spyOn(PostCache.prototype, 'getPostOwnerFromCache').mockResolvedValue(null);
      jest.spyOn(postService, 'getPostOwner').mockResolvedValue(null);
      const req: Request = postMockRequest(updatedPost, authUserPayload, { postId: `${postMockData._id}` }) as Request;
      const error: CustomError = (await Update.prototype.posts(req, postMockResponse()).catch((e: CustomError) => e)) as CustomError;
      expect(error.statusCode).toEqual(404);
      expect(postService.getPostOwner).toHaveBeenCalledWith(`${postMockData._id}`);
    });
  });

  describe('postWithImage', () => {
    it('should send correct json response if imgId and imgVersion exists', async () => {
      updatedPostWithImage.imgId = '1234';
      updatedPostWithImage.imgVersion = '1234';
      updatedPost.imgId = '1234';
      updatedPost.imgVersion = '1234';
      updatedPost.post = updatedPostWithImage.post;
      updatedPostWithImage.image = 'data:text/plain;base64,SGVsbG8sIFdvcmxkIQ==';
      const req: Request = postMockRequest(updatedPostWithImage, authUserPayload, { postId: `${postMockData._id}` }) as Request;
      const res: Response = postMockResponse();
      const postSpy = jest.spyOn(PostCache.prototype, 'updatePostInCache').mockImplementationOnce(() => Promise.resolve(postMockData));
      jest.spyOn(postServer.socketIOPostObject, 'emit');
      jest.spyOn(postQueue, 'addPostJob');

      await Update.prototype.postWithImage(req, res);
      expect(PostCache.prototype.updatePostInCache).toHaveBeenCalledWith(`${postMockData._id}`, postSpy.mock.calls[0][1]);
      expect(postServer.socketIOPostObject.emit).toHaveBeenCalledWith('update post', postMockData, 'posts');
      expect(postQueue.addPostJob).toHaveBeenCalledWith('updatePostInDB', { key: `${postMockData._id}`, value: postMockData });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Post with image updated successfully'
      });
    });

    it('should send correct json response if no imgId and imgVersion', async () => {
      updatedPostWithImage.imgId = '1234';
      updatedPostWithImage.imgVersion = '1234';
      updatedPost.imgId = '1234';
      updatedPost.imgVersion = '1234';
      updatedPost.post = updatedPostWithImage.post;
      updatedPostWithImage.image = 'data:text/plain;base64,SGVsbG8sIFdvcmxkIQ==';
      const req: Request = postMockRequest(updatedPostWithImage, authUserPayload, { postId: `${postMockData._id}` }) as Request;
      const res: Response = postMockResponse();
      const postSpy = jest.spyOn(PostCache.prototype, 'updatePostInCache').mockImplementationOnce(() => Promise.resolve(postMockData));
      jest
        .spyOn(mediaUpload, 'uploadImage')
        .mockImplementation((): any => Promise.resolve({ version: '1234', publicId: '123456', url: 'https://media.test/t/123456' }));
      jest.spyOn(postServer.socketIOPostObject, 'emit');
      jest.spyOn(postQueue, 'addPostJob');

      await Update.prototype.postWithImage(req, res);
      expect(PostCache.prototype.updatePostInCache).toHaveBeenCalledWith(`${postMockData._id}`, postSpy.mock.calls[0][1]);
      expect(postServer.socketIOPostObject.emit).toHaveBeenCalledWith('update post', postMockData, 'posts');
      expect(postQueue.addPostJob).toHaveBeenCalledWith('updatePostInDB', { key: `${postMockData._id}`, value: postMockData });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Post with image updated successfully'
      });
    });

    it('should save a newly uploaded image to the gallery with its post', async () => {
      const body = { ...updatedPostWithImage, imgId: '', imgVersion: '', image: 'data:text/plain;base64,SGVsbG8sIFdvcmxkIQ==' };
      const req: Request = postMockRequest(body, authUserPayload, { postId: `${postMockData._id}` }) as Request;
      jest.spyOn(PostCache.prototype, 'updatePostInCache').mockResolvedValueOnce(postMockData);
      jest
        .spyOn(mediaUpload, 'uploadImage')
        .mockImplementation((): any => Promise.resolve({ version: '1234', publicId: '123456', url: 'https://media.test/t/123456' }));
      jest.spyOn(imageQueue, 'addImageJob');

      await Update.prototype.postWithImage(req, postMockResponse());

      // The gallery record carries its post, so the gallery follows the post's privacy.
      expect(imageQueue.addImageJob).toHaveBeenCalledWith('addImageToDB', {
        key: `${req.currentUser?.userId}`,
        imgId: '123456',
        imgVersion: '1234',
        postId: `${postMockData._id}`
      });
    });
  });
});
