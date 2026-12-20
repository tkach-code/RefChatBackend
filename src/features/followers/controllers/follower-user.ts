import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import HTTP_STATUS from 'http-status-codes';
import { FollowerCache } from '@service/redis/follower.cache';
import { UserCache } from '@service/redis/user.cache';
import { userService } from '@service/db/user.service';
import { IUserDocument } from '@user/interfaces/user.interface';
import { IFollowerData } from '@follower/interfaces/follower.interface';
import mongoose from 'mongoose';
import { socketIOFollowerObject } from '@socket/follower';
import { followerQueue } from '@service/queues/follower.queue';
import { Helpers } from '@global/helpers/helpers';
import { BadRequestError, NotFoundError } from '@global/helpers/error-handler';
import { emitToAudience, isBlockedBetween, userAudience } from '@global/helpers/visibility';
import { followerService } from '@service/db/follower.service';
import { publicUser } from '@global/helpers/user-view';

const followerCache: FollowerCache = new FollowerCache();
const userCache: UserCache = new UserCache();

export class Add {
  public async follower(req: Request, res: Response): Promise<void> {
    const { followerId } = Helpers.params(req);
    const currentUserId = `${req.currentUser!.userId}`;
    if (!mongoose.isValidObjectId(followerId) || followerId === currentUserId) {
      throw new BadRequestError('Invalid user to follow');
    }
    // A block hides the users from each other: to the follower the other user does not exist.
    if (await isBlockedBetween(currentUserId, `${followerId}`)) {
      throw new NotFoundError('User not found');
    }
    // The cached following list decides; Mongo only when the list is not cached.
    const inCache: boolean | null = await followerCache.isInListInCache(`following:${currentUserId}`, `${followerId}`);
    if (inCache ?? (await followerService.isFollowing(currentUserId, `${followerId}`))) {
      throw new BadRequestError('You already follow this user');
    }
    // update count in cache
    const followersCount: Promise<void> = followerCache.updateFollowersCountInCache(`${followerId}`, 'followersCount', 1);
    const followeeCount: Promise<void> = followerCache.updateFollowersCountInCache(`${req.currentUser!.userId}`, 'followingCount', 1);
    await Promise.all([followersCount, followeeCount]);

    const userFromCacheOrDB = async (userId: string): Promise<IUserDocument> =>
      (await userCache.getUserFromCache(userId)) ?? (await userService.getUserById(userId));
    const cachedFollower: Promise<IUserDocument> = userFromCacheOrDB(`${followerId}`);
    const cachedFollowee: Promise<IUserDocument> = userFromCacheOrDB(`${req.currentUser!.userId}`);
    const response: [IUserDocument, IUserDocument] = await Promise.all([cachedFollower, cachedFollowee]);

    const followerObjectId: ObjectId = new ObjectId();
    const addFolloweeData: IFollowerData = Add.prototype.userData(response[0]);
    // To the users who may see the followed user.
    emitToAudience(socketIOFollowerObject, await userAudience(`${followerId}`), 'add follower', addFolloweeData);

    const addFollowerToCache: Promise<void> = followerCache.saveFollowerToCache(`following:${req.currentUser!.userId}`, `${followerId}`);
    const addFolloweeToCache: Promise<void> = followerCache.saveFollowerToCache(`followers:${followerId}`, `${req.currentUser!.userId}`);
    await Promise.all([addFollowerToCache, addFolloweeToCache]);

    followerQueue.addFollowerJob('addFollowerToDB', {
      keyOne: `${req.currentUser!.userId}`,
      keyTwo: `${followerId}`,
      username: req.currentUser!.username,
      followerDocumentId: followerObjectId
    });
    res.status(HTTP_STATUS.OK).json({ message: 'Following user now' });
  }

  private userData(user: IUserDocument): IFollowerData {
    return {
      _id: new mongoose.Types.ObjectId(user._id),
      username: user.username!,
      avatarColor: user.avatarColor!,
      postCount: user.postsCount,
      followersCount: user.followersCount,
      followingCount: user.followingCount,
      profilePicture: user.profilePicture,
      uId: user.uId!,
      userProfile: publicUser(user)
    };
  }
}
