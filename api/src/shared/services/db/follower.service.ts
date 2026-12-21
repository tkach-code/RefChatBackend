import { FollowerModel } from '@follower/models/follower.schema';
import { UserModel } from '@user/models/user.schema';
import { ObjectId, BulkWriteResult } from 'mongodb';
import mongoose from 'mongoose';
import { IFollowerData } from '@follower/interfaces/follower.interface';
import { IUserDocument } from '@user/interfaces/user.interface';
import { INotificationDocument, INotificationTemplate } from '@notification/interfaces/notification.interface';
import { NotificationModel } from '@notification/models/notification.schema';
import { socketIONotificationObject } from '@socket/notification';
import { userRoom } from '@socket/auth';
import { notificationTemplate } from '@service/emails/templates/notifications/notification-template';
import { emailQueue } from '@service/queues/email.queue';
import { UserCache } from '@service/redis/user.cache';
import { map } from 'lodash';
import { publicUser } from '@global/helpers/user-view';

// The aggregate's userProfile is the raw User document: keep only what others may see, with the Auth
// fields it lacks.
function withPublicProfile(list: IFollowerData[]): IFollowerData[] {
  return list.map((data) => ({
    ...data,
    userProfile: publicUser({ ...data.userProfile, username: data.username, uId: data.uId, avatarColor: data.avatarColor })
  }));
}

const userCache: UserCache = new UserCache();

class FollowerService {
  public async isFollowing(userId: string, followeeId: string): Promise<boolean> {
    if (!mongoose.isValidObjectId(userId) || !mongoose.isValidObjectId(followeeId)) {
      return false;
    }
    return (await FollowerModel.exists({ followerId: userId, followeeId }).exec()) !== null;
  }

  public async addFollowerToDB(userId: string, followeeId: string, username: string, followerDocumentId: ObjectId): Promise<void> {
    const followeeObjectId: ObjectId = new mongoose.Types.ObjectId(followeeId);
    const followerObjectId: ObjectId = new mongoose.Types.ObjectId(userId);
    // A retried job or a duplicate request must not add a second Follower document or count it twice.
    if (await this.isFollowing(userId, followeeId)) {
      return;
    }

    const following = await FollowerModel.create({
      _id: followerDocumentId,
      followeeId: followeeObjectId,
      followerId: followerObjectId
    });

    const users: Promise<BulkWriteResult> = UserModel.bulkWrite([
      {
        updateOne: {
          filter: { _id: userId },
          update: { $inc: { followingCount: 1 } }
        }
      },
      {
        updateOne: {
          filter: { _id: followeeId },
          update: { $inc: { followersCount: 1 } }
        }
      }
    ]);

    const response: [BulkWriteResult, IUserDocument | null] = await Promise.all([
      users,
      // UserModel directly: user.service imports this module.
      userCache
        .getUserFromCache(followeeId)
        .then((cached) => cached ?? (UserModel.findById(followeeId, { notifications: 1 }).lean().exec() as Promise<IUserDocument | null>))
    ]);

    if (response[1]?.notifications.follows && userId !== followeeId) {
      const notificationModel: INotificationDocument = new NotificationModel();
      const notifications = await notificationModel.insertNotification({
        userFrom: userId,
        userTo: followeeId,
        message: `${username} is now following you.`,
        notificationType: 'follows',
        entityId: new mongoose.Types.ObjectId(userId),
        createdItemId: new mongoose.Types.ObjectId(following._id),
        createdAt: new Date(),
        comment: '',
        post: '',
        imgId: '',
        imgVersion: '',
        gifUrl: '',
        reaction: ''
      });
      socketIONotificationObject.to(userRoom(`${followeeId}`)).emit('insert notification', notifications, { userTo: followeeId });
      const templateParams: INotificationTemplate = {
        username: response[1].username!,
        message: `${username} is now following you.`,
        header: 'Follower Notification'
      };
      const template: string = notificationTemplate.notificationMessageTemplate(templateParams);
      emailQueue.addEmailJob('followersEmail', {
        receiverEmail: response[1].email!,
        template,
        subject: `${username} is now following you.`
      });
    }
  }

  // Safe to retry: the counts change only when the follow was still there.
  public async removeFollowerFromDB(followeeId: string, followerId: string): Promise<void> {
    const { deletedCount } = await FollowerModel.deleteOne({
      followeeId: new mongoose.Types.ObjectId(followeeId),
      followerId: new mongoose.Types.ObjectId(followerId)
    });
    if (!deletedCount) {
      return;
    }
    await UserModel.bulkWrite([
      { updateOne: { filter: { _id: followerId }, update: { $inc: { followingCount: -1 } } } },
      { updateOne: { filter: { _id: followeeId }, update: { $inc: { followersCount: -1 } } } }
    ]);
  }

  public async getFolloweeData(userObjectId: ObjectId): Promise<IFollowerData[]> {
    const followee: IFollowerData[] = await FollowerModel.aggregate([
      { $match: { followerId: userObjectId } },
      { $lookup: { from: 'User', localField: 'followeeId', foreignField: '_id', as: 'followeeId' } },
      { $unwind: '$followeeId' },
      { $lookup: { from: 'Auth', localField: 'followeeId.authId', foreignField: '_id', as: 'authId' } },
      { $unwind: '$authId' },
      {
        $addFields: {
          _id: '$followeeId._id',
          username: '$authId.username',
          avatarColor: '$authId.avatarColor',
          uId: '$authId.uId',
          postCount: '$followeeId.postsCount',
          followersCount: '$followeeId.followersCount',
          followingCount: '$followeeId.followingCount',
          profilePicture: '$followeeId.profilePicture',
          userProfile: '$followeeId'
        }
      },
      {
        $project: {
          authId: 0,
          followerId: 0,
          followeeId: 0,
          createdAt: 0,
          __v: 0
        }
      }
    ]);
    return withPublicProfile(followee);
  }

  public async getFollowerData(userObjectId: ObjectId): Promise<IFollowerData[]> {
    const follower: IFollowerData[] = await FollowerModel.aggregate([
      { $match: { followeeId: userObjectId } },
      { $lookup: { from: 'User', localField: 'followerId', foreignField: '_id', as: 'followerId' } },
      { $unwind: '$followerId' },
      { $lookup: { from: 'Auth', localField: 'followerId.authId', foreignField: '_id', as: 'authId' } },
      { $unwind: '$authId' },
      {
        $addFields: {
          _id: '$followerId._id',
          username: '$authId.username',
          avatarColor: '$authId.avatarColor',
          uId: '$authId.uId',
          postCount: '$followerId.postsCount',
          followersCount: '$followerId.followersCount',
          followingCount: '$followerId.followingCount',
          profilePicture: '$followerId.profilePicture',
          userProfile: '$followerId'
        }
      },
      {
        $project: {
          authId: 0,
          followerId: 0,
          followeeId: 0,
          createdAt: 0,
          __v: 0
        }
      }
    ]);
    return withPublicProfile(follower);
  }

  public async getFolloweesIds(userId: string): Promise<string[]> {
    const followee = await FollowerModel.aggregate([
      { $match: { followerId: new mongoose.Types.ObjectId(userId) } },
      {
        $project: {
          followeeId: 1,
          _id: 0
        }
      }
    ]);
    return map(followee, (result) => result.followeeId.toString());
  }

  // The ids of the users who follow userId.
  public async getFollowerIds(userId: string): Promise<string[]> {
    const ids: mongoose.Types.ObjectId[] = await FollowerModel.distinct('followerId', { followeeId: new mongoose.Types.ObjectId(userId) });
    return ids.map((id) => `${id}`);
  }
}

export const followerService: FollowerService = new FollowerService();
