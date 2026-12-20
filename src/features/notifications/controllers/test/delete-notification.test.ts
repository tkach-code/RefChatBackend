import { Request, Response } from 'express';
import { Server } from 'socket.io';
import { authUserPayload } from '@root/mocks/auth.mock';
import * as notificationServer from '@socket/notification';
import { notificationMockRequest, notificationMockResponse } from '@root/mocks/notification.mock';
import { notificationQueue } from '@service/queues/notification.queue';
import { notificationService } from '@service/db/notification.service';
import { Delete } from '@notification/controllers/delete-notification';

jest.useFakeTimers();
jest.mock('@service/queues/base.queue');
jest.mock('@service/db/notification.service');

// Set the module's socket object the way the server does at startup.
new notificationServer.SocketIONotificationHandler().listen(new Server());

describe('Delete', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(notificationService, 'getNotificationRecipient').mockResolvedValue(`${authUserPayload.userId}`);
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.clearAllTimers();
  });

  it('should reject a notification sent to another user with 403', async () => {
    jest.spyOn(notificationService, 'getNotificationRecipient').mockResolvedValue('someone-else');
    const req: Request = notificationMockRequest({}, authUserPayload, { notificationId: '12345' }) as Request;
    jest.spyOn(notificationQueue, 'addNotificationJob');
    await expect(Delete.prototype.notification(req, notificationMockResponse())).rejects.toMatchObject({ statusCode: 403 });
    expect(notificationQueue.addNotificationJob).not.toHaveBeenCalled();
  });

  it('should return 404 when the notification does not exist', async () => {
    jest.spyOn(notificationService, 'getNotificationRecipient').mockResolvedValue(null);
    const req: Request = notificationMockRequest({}, authUserPayload, { notificationId: '12345' }) as Request;
    await expect(Delete.prototype.notification(req, notificationMockResponse())).rejects.toMatchObject({ statusCode: 404 });
  });

  it('should send correct json response', async () => {
    const req: Request = notificationMockRequest({}, authUserPayload, { notificationId: '12345' }) as Request;
    const res: Response = notificationMockResponse();
    jest.spyOn(notificationServer.socketIONotificationObject, 'emit');

    jest.spyOn(notificationServer.socketIONotificationObject, 'to').mockReturnValue(notificationServer.socketIONotificationObject as never);
    jest.spyOn(notificationQueue, 'addNotificationJob');

    await Delete.prototype.notification(req, res);
    expect(notificationServer.socketIONotificationObject.to).toHaveBeenCalledWith(`user:${authUserPayload.userId}`);

    expect(notificationServer.socketIONotificationObject.emit).toHaveBeenCalledWith('delete notification', req.params.notificationId);
    expect(notificationQueue.addNotificationJob).toHaveBeenCalledWith('deleteNotification', { key: req.params.notificationId });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      message: 'Notification deleted successfully'
    });
  });
});
