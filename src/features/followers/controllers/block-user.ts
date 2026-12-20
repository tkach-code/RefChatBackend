import { Request, Response } from 'express';
import HTTP_STATUS from 'http-status-codes';
import mongoose from 'mongoose';
import { FollowerCache } from '@service/redis/follower.cache';
import { blockedUserQueue } from '@service/queues/blocked.queue';
import { Helpers } from '@global/helpers/helpers';
import { BadRequestError } from '@global/helpers/error-handler';
import { removeFollow } from '@follower/controllers/unfollow-user';
import { sendOnlineUsersTo } from '@socket/user';

const followerCache: FollowerCache = new FollowerCache();

// A block works both ways (visibility.ts): the two users stop seeing each other, and any follow
// between them ends.
export class AddUser {
  public async block(req: Request, res: Response): Promise<void> {
    const followerId: string = AddUser.prototype.otherUser(req);
    const userId = `${req.currentUser!.userId}`;
    await AddUser.prototype.updateBlockedUser(followerId, userId, 'block');
    await Promise.all([removeFollow(userId, followerId), removeFollow(followerId, userId)]);
    void sendOnlineUsersTo([userId, followerId]);
    blockedUserQueue.addBlockedUserJob('addBlockedUserToDB', { keyOne: userId, keyTwo: followerId, type: 'block' });
    res.status(HTTP_STATUS.OK).json({ message: 'User blocked' });
  }

  public async unblock(req: Request, res: Response): Promise<void> {
    const followerId: string = AddUser.prototype.otherUser(req);
    const userId = `${req.currentUser!.userId}`;
    await AddUser.prototype.updateBlockedUser(followerId, userId, 'unblock');
    void sendOnlineUsersTo([userId, followerId]);
    blockedUserQueue.addBlockedUserJob('removeBlockedUserFromDB', { keyOne: userId, keyTwo: followerId, type: 'unblock' });
    res.status(HTTP_STATUS.OK).json({ message: 'User unblocked' });
  }

  private otherUser(req: Request): string {
    const { followerId } = Helpers.params(req);
    if (!mongoose.isValidObjectId(followerId) || followerId === `${req.currentUser!.userId}`) {
      throw new BadRequestError('Invalid user');
    }
    return followerId;
  }

  private async updateBlockedUser(followerId: string, userId: string, type: 'block' | 'unblock'): Promise<void> {
    const blocked: Promise<void> = followerCache.updateBlockedUserPropInCache(`${userId}`, 'blocked', `${followerId}`, type);
    const blockedBy: Promise<void> = followerCache.updateBlockedUserPropInCache(`${followerId}`, 'blockedBy', `${userId}`, type);
    await Promise.all([blocked, blockedBy]);
  }
}
