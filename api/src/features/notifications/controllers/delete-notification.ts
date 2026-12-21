import { notificationQueue } from '@service/queues/notification.queue';
import { socketIONotificationObject } from '@socket/notification';
import { userRoom } from '@socket/auth';
import { Request, Response } from 'express';
import HTTP_STATUS from 'http-status-codes';
import { Helpers } from '@global/helpers/helpers';
import { notificationService } from '@service/db/notification.service';
import { assertOwner } from '@global/helpers/ownership';

export class Delete {
  public async notification(req: Request, res: Response): Promise<void> {
    const { notificationId } = Helpers.params(req);
    const recipientId: string | null = await notificationService.getNotificationRecipient(notificationId);
    assertOwner(recipientId, `${req.currentUser!.userId}`, 'Notification');
    socketIONotificationObject.to(userRoom(`${req.currentUser!.userId}`)).emit('delete notification', notificationId);
    notificationQueue.addNotificationJob('deleteNotification', { key: notificationId });
    res.status(HTTP_STATUS.OK).json({ message: 'Notification deleted successfully' });
  }
}
