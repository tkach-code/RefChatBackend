import { Request, Response } from 'express';
import { Server } from 'socket.io';
import { authUserPayload } from '@root/mocks/auth.mock';
import * as imageServer from '@socket/image';
import { fileDocumentMock, imagesMockRequest, imagesMockResponse } from '@root/mocks/image.mock';
import { imageQueue } from '@service/queues/image.queue';
import { Delete } from '@image/controllers/delete-image';
import { imageService } from '@service/db/image.service';
import { UserCache } from '@service/redis/user.cache';

jest.useFakeTimers();
jest.mock('@service/queues/base.queue');
jest.mock('@service/redis/user.cache');
jest.mock('@global/helpers/visibility', () => jest.requireActual('@root/mocks/visibility.mock').visibilityMock());

// Set the module's socket object the way the server does at startup.
new imageServer.SocketIOImageHandler().listen(new Server());

describe('Delete', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(imageService, 'getImageOwner').mockResolvedValue(`${authUserPayload.userId}`);
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.clearAllTimers();
  });

  it('should reject deleting an image uploaded by another user with 403', async () => {
    jest.spyOn(imageService, 'getImageOwner').mockResolvedValue('someone-else');
    const req: Request = imagesMockRequest({}, {}, authUserPayload, { imageId: '12345' }) as Request;
    jest.spyOn(imageQueue, 'addImageJob');
    await expect(Delete.prototype.image(req, imagesMockResponse())).rejects.toMatchObject({ statusCode: 403 });
    expect(imageQueue.addImageJob).not.toHaveBeenCalled();
  });

  it('should reject deleting a background image that does not exist with 404', async () => {
    const req: Request = imagesMockRequest({}, {}, authUserPayload, { bgImageId: '12345' }) as Request;
    jest.spyOn(imageService, 'getImageByBackgroundId').mockResolvedValue(null as unknown as typeof fileDocumentMock);
    jest.spyOn(UserCache.prototype, 'updateSingleUserItemInCache');
    await expect(Delete.prototype.backgroundImage(req, imagesMockResponse())).rejects.toMatchObject({ statusCode: 404 });
    expect(UserCache.prototype.updateSingleUserItemInCache).not.toHaveBeenCalled();
  });

  it('should send correct json response for image upload', async () => {
    const req: Request = imagesMockRequest({}, {}, authUserPayload, { imageId: '12345' }) as Request;
    const res: Response = imagesMockResponse();
    jest.spyOn(imageServer.socketIOImageObject, 'emit');
    jest.spyOn(imageQueue, 'addImageJob');

    await Delete.prototype.image(req, res);
    expect(imageServer.socketIOImageObject.emit).toHaveBeenCalledWith('delete image', req.params.imageId);
    expect(imageQueue.addImageJob).toHaveBeenCalledWith('removeImageFromDB', { imageId: req.params.imageId });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      message: 'Image deleted successfully'
    });
  });

  it('should send correct json response for background image upload', async () => {
    const req: Request = imagesMockRequest({}, {}, authUserPayload, { bgImageId: '12345' }) as Request;
    const res: Response = imagesMockResponse();
    jest.spyOn(imageServer.socketIOImageObject, 'emit');
    jest.spyOn(imageQueue, 'addImageJob');
    jest.spyOn(imageService, 'getImageByBackgroundId').mockResolvedValue(fileDocumentMock);
    jest.spyOn(UserCache.prototype, 'updateSingleUserItemInCache');

    await Delete.prototype.backgroundImage(req, res);
    expect(imageServer.socketIOImageObject.emit).toHaveBeenCalledWith('delete image', fileDocumentMock._id);
    expect(imageQueue.addImageJob).toHaveBeenCalledWith('removeBackgroundImageFromDB', {
      key: `${req.currentUser?.userId}`,
      imageId: `${fileDocumentMock._id}`
    });
    expect(UserCache.prototype.updateSingleUserItemInCache).toHaveBeenCalledWith(`${req.currentUser?.userId}`, 'bgImageVersion', '');
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      message: 'Image deleted successfully'
    });
  });
});
