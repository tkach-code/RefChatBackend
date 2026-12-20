/* eslint-disable @typescript-eslint/no-explicit-any */
import { Request, Response } from 'express';
import { Server } from 'socket.io';
import * as imageServer from '@socket/image';
import { imagesMockRequest, imagesMockResponse } from '@root/mocks/image.mock';
import { Add } from '@image/controllers/add-image';
import { BadRequestError, CustomError } from '@global/helpers/error-handler';
import { authUserPayload } from '@root/mocks/auth.mock';
import { UserCache } from '@service/redis/user.cache';
import { existingUser } from '@root/mocks/user.mock';
import { imageQueue } from '@service/queues/image.queue';
import * as mediaUpload from '@global/helpers/media-upload';
import { mediaUrl } from '@global/helpers/media-url';
import { ownUser, publicUser } from '@global/helpers/user-view';

jest.useFakeTimers();
jest.mock('@service/queues/base.queue');
jest.mock('@service/redis/user.cache');
jest.mock('@socket/user');
jest.mock('@global/helpers/media-upload');
jest.mock('@global/helpers/visibility', () => jest.requireActual('@root/mocks/visibility.mock').visibilityMock());

// Set the module's socket object the way the server does at startup.
new imageServer.SocketIOImageHandler().listen(new Server());

// `update user` goes to the user's own room (to) and to everyone else (except).
const spyUserUpdate = () => {
  const toEmit = jest.fn();
  const exceptEmit = jest.fn();
  jest.spyOn(imageServer.socketIOImageObject, 'to').mockReturnValue({ emit: toEmit } as any);
  jest.spyOn(imageServer.socketIOImageObject, 'except').mockReturnValue({ emit: exceptEmit } as any);
  return { toEmit, exceptEmit };
};

describe('Add', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.clearAllTimers();
  });

  describe('profileImage', () => {
    it('should call image upload method', async () => {
      const req: Request = imagesMockRequest({}, { image: 'testing' }, authUserPayload) as Request;
      const res: Response = imagesMockResponse();
      jest
        .spyOn(mediaUpload, 'uploadImage')
        .mockImplementation((): any => Promise.resolve({ version: '1234', publicId: '123456', url: 'https://media.test/t/123456' }));

      await Add.prototype.profileImage(req, res);
      expect(mediaUpload.uploadImage).toHaveBeenCalledWith(req.body.image, 'profile');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Image added successfully'
      });
    });

    it('should call updateSingleUserItemInCache method', async () => {
      const req: Request = imagesMockRequest({}, { image: 'testing' }, authUserPayload) as Request;
      const res: Response = imagesMockResponse();
      jest.spyOn(UserCache.prototype, 'updateSingleUserItemInCache').mockResolvedValue(existingUser);
      const { toEmit, exceptEmit } = spyUserUpdate();
      jest
        .spyOn(mediaUpload, 'uploadImage')
        .mockImplementation((): any => Promise.resolve({ version: '1234', publicId: '123456', url: 'https://media.test/t/123456' }));

      const url = 'https://media.test/t/123456';

      await Add.prototype.profileImage(req, res);
      expect(UserCache.prototype.updateSingleUserItemInCache).toHaveBeenCalledWith(`${req.currentUser?.userId}`, 'profilePicture', url);
      expect(exceptEmit).toHaveBeenCalledWith('update user', publicUser(existingUser));
      expect(toEmit).toHaveBeenCalledWith('update user', ownUser(existingUser));
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Image added successfully'
      });
    });

    it('should call addImageJob method', async () => {
      const req: Request = imagesMockRequest({}, { image: 'testing' }, authUserPayload) as Request;
      const res: Response = imagesMockResponse();
      jest
        .spyOn(mediaUpload, 'uploadImage')
        .mockImplementation((): any => Promise.resolve({ version: '1234', publicId: '123456', url: 'https://media.test/t/123456' }));
      jest.spyOn(imageQueue, 'addImageJob');

      await Add.prototype.profileImage(req, res);
      expect(imageQueue.addImageJob).toHaveBeenCalledWith('addUserProfileImageToDB', {
        key: `${req.currentUser?.userId}`,
        value: 'https://media.test/t/123456',
        imgId: '123456',
        imgVersion: '1234'
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Image added successfully'
      });
    });
  });

  describe('backgroundImage', () => {
    it('should upload new image', async () => {
      const req: Request = imagesMockRequest({}, { image: 'data:text/plain;base64,SGVsbG8sIFdvcmxkIQ==' }, authUserPayload) as Request;
      const res: Response = imagesMockResponse();
      jest
        .spyOn(mediaUpload, 'uploadImage')
        .mockImplementation((): any => Promise.resolve({ version: '2467', publicId: '987654', url: 'https://media.test/t/987654' }));

      await Add.prototype.backgroundImage(req, res);
      expect(mediaUpload.uploadImage).toHaveBeenCalledWith(req.body.image, 'background');
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Image added successfully'
      });
    });

    it('should not upload existing image', async () => {
      const req: Request = imagesMockRequest({}, { image: mediaUrl('background/123456.png') }, authUserPayload) as Request;
      const res: Response = imagesMockResponse();
      jest.spyOn(mediaUpload, 'uploadImage');
      jest.spyOn(imageQueue, 'addImageJob');

      await Add.prototype.backgroundImage(req, res);
      expect(mediaUpload.uploadImage).not.toHaveBeenCalled();
      expect(imageQueue.addImageJob).toHaveBeenCalledWith('updateBGImageInDB', {
        key: `${req.currentUser?.userId}`,
        imgId: 'background/123456.png',
        imgVersion: expect.stringMatching(/^\d+$/)
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Image added successfully'
      });
    });

    it('should reject a URL that is not an Openinary image', async () => {
      const req: Request = imagesMockRequest({}, { image: 'https://example.com/t/background/123456.png' }, authUserPayload) as Request;
      const res: Response = imagesMockResponse();
      jest.spyOn(mediaUpload, 'uploadImage');

      await expect(Add.prototype.backgroundImage(req, res)).rejects.toMatchObject({ statusCode: 400, message: 'Invalid image URL' });
      expect(mediaUpload.uploadImage).not.toHaveBeenCalled();
    });

    it('should return bad request error', async () => {
      expect.assertions(2);
      const req: Request = imagesMockRequest({}, { image: 'data:text/plain;base64,SGVsbG8sIFdvcmxkIQ==' }, authUserPayload) as Request;
      const res: Response = imagesMockResponse();
      jest.spyOn(mediaUpload, 'uploadImage').mockRejectedValue(new BadRequestError('Upload error'));

      await Add.prototype.backgroundImage(req, res).catch((error: CustomError) => {
        expect(error.statusCode).toEqual(400);
        expect(error.serializeErrors().message).toEqual('Upload error');
      });
    });

    it('should call updateSingleUserItemInCache method', async () => {
      const req: Request = imagesMockRequest({}, { image: 'data:text/plain;base64,SGVsbG8sIFdvcmxkIQ==' }, authUserPayload) as Request;
      const res: Response = imagesMockResponse();
      jest.spyOn(UserCache.prototype, 'updateSingleUserItemInCache').mockResolvedValue(existingUser);
      const { toEmit, exceptEmit } = spyUserUpdate();
      jest
        .spyOn(mediaUpload, 'uploadImage')
        .mockImplementation((): any => Promise.resolve({ version: '1234', publicId: '123456', url: 'https://media.test/t/123456' }));

      await Add.prototype.backgroundImage(req, res);
      expect(UserCache.prototype.updateSingleUserItemInCache).toHaveBeenCalledWith(`${req.currentUser!.userId}`, 'bgImageId', '123456');
      expect(UserCache.prototype.updateSingleUserItemInCache).toHaveBeenCalledWith(`${req.currentUser!.userId}`, 'bgImageVersion', '1234');
      expect(exceptEmit).toHaveBeenCalledWith('update user', {
        bgImageId: '123456',
        bgImageVersion: '1234',
        userId: publicUser(existingUser)
      });
      expect(toEmit).toHaveBeenCalledWith('update user', {
        bgImageId: '123456',
        bgImageVersion: '1234',
        userId: ownUser(existingUser)
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Image added successfully'
      });
    });

    it('should call addImageJob method', async () => {
      const req: Request = imagesMockRequest({}, { image: 'data:text/plain;base64,SGVsbG8sIFdvcmxkIQ==' }, authUserPayload) as Request;
      const res: Response = imagesMockResponse();
      jest
        .spyOn(mediaUpload, 'uploadImage')
        .mockImplementation((): any => Promise.resolve({ version: '1234', publicId: '123456', url: 'https://media.test/t/123456' }));
      jest.spyOn(imageQueue, 'addImageJob');

      await Add.prototype.backgroundImage(req, res);
      expect(imageQueue.addImageJob).toHaveBeenCalledWith('updateBGImageInDB', {
        key: `${req.currentUser?.userId}`,
        imgId: '123456',
        imgVersion: '1234'
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Image added successfully'
      });
    });
  });
});
