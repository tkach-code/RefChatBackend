import { INotification, INotificationDocument } from '@notification/interfaces/notification.interface';
import { NotificationModel } from '@notification/models/notification.schema';
import mongoose from 'mongoose';
import { omit } from 'lodash';
import { hiddenUserIds } from '@global/helpers/visibility';

// What makes a notification unique: a job retried after it saved the notification finds it again.
const NOTIFICATION_KEY: (keyof INotification)[] = ['userTo', 'userFrom', 'notificationType', 'createdItemId', 'reaction'];

class NotificationService {
  /**
   * Saves a notification unless one with the same recipient, sender, type, item and reaction exists
   * (a retried job), and returns the recipient's notifications. `inserted` is false for a repeat.
   */
  public async insertNotificationOnce(notification: INotification): Promise<{ inserted: boolean; notifications: INotificationDocument[] }> {
    const filter = Object.fromEntries(NOTIFICATION_KEY.map((key) => [key, notification[key]]));
    const result = await NotificationModel.updateOne(
      filter,
      { $setOnInsert: omit(notification, NOTIFICATION_KEY) },
      { upsert: true }
    ).exec();
    const notifications: INotificationDocument[] = await this.getNotifications(notification.userTo);
    return { inserted: result.upsertedCount === 1, notifications };
  }

  /**
   * The user's notifications, leaving out those from users in a block with them. They are kept, not
   * deleted, so they come back after an unblock, as the users' comments and reactions do.
   */
  public async getNotifications(userId: string): Promise<INotificationDocument[]> {
    const hidden: mongoose.Types.ObjectId[] = [...(await hiddenUserIds(userId))]
      .filter((id) => mongoose.isValidObjectId(id))
      .map((id) => new mongoose.Types.ObjectId(id));
    const notifications: INotificationDocument[] = await NotificationModel.aggregate([
      { $match: { userTo: new mongoose.Types.ObjectId(userId), ...(hidden.length ? { userFrom: { $nin: hidden } } : {}) } },
      { $lookup: { from: 'User', localField: 'userFrom', foreignField: '_id', as: 'userFrom' } },
      { $unwind: '$userFrom' },
      { $lookup: { from: 'Auth', localField: 'userFrom.authId', foreignField: '_id', as: 'authId' } },
      { $unwind: '$authId' },
      {
        $project: {
          _id: 1,
          message: 1,
          comment: 1,
          createdAt: 1,
          createdItemId: 1,
          entityId: 1,
          notificationType: 1,
          gifUrl: 1,
          imgId: 1,
          imgVersion: 1,
          post: 1,
          reaction: 1,
          read: 1,
          userTo: 1,
          userFrom: {
            profilePicture: '$userFrom.profilePicture',
            username: '$authId.username',
            avatarColor: '$authId.avatarColor',
            uId: '$authId.uId'
          }
        }
      }
    ]);
    return notifications;
  }

  // The id of the user the notification was sent to, or null when there is no such notification.
  public async getNotificationRecipient(notificationId: string): Promise<string | null> {
    if (!mongoose.isValidObjectId(notificationId)) {
      return null;
    }
    const notification = await NotificationModel.findById(notificationId, { userTo: 1 }).lean().exec();
    return notification?.userTo ? `${notification.userTo}` : null;
  }

  public async updateNotification(notificationId: string): Promise<void> {
    await NotificationModel.updateOne({ _id: notificationId }, { $set: { read: true } }).exec();
  }

  public async deleteNotification(notificationId: string): Promise<void> {
    await NotificationModel.deleteOne({ _id: notificationId }).exec();
  }
}

export const notificationService: NotificationService = new NotificationService();
