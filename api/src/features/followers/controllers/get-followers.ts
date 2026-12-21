import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import HTTP_STATUS from 'http-status-codes';
import mongoose from 'mongoose';
import { FollowerCache } from '@service/redis/follower.cache';
import { IFollowerData } from '@follower/interfaces/follower.interface';
import { followerService } from '@service/db/follower.service';
import { Helpers } from '@global/helpers/helpers';
import { assertCanSeeUser, canSeeUser, getViewer, IViewer } from '@global/helpers/visibility';
import { publicUser } from '@global/helpers/user-view';
import { UserCache } from '@service/redis/user.cache';
import { userService } from '@service/db/user.service';
import { IUserDocument } from '@user/interfaces/user.interface';

const followerCache: FollowerCache = new FollowerCache();
const userCache: UserCache = new UserCache();

export class Get {
  public async userFollowing(req: Request, res: Response): Promise<void> {
    const userObjectId: ObjectId = new mongoose.Types.ObjectId(req.currentUser!.userId);
    const cachedFollowees: IFollowerData[] = await followerCache.getFollowersFromCache(`following:${req.currentUser!.userId}`);
    const following: IFollowerData[] = cachedFollowees.length ? cachedFollowees : await followerService.getFolloweeData(userObjectId);
    const viewer: IViewer = await getViewer(`${req.currentUser!.userId}`);
    res
      .status(HTTP_STATUS.OK)
      .json({ message: 'User following', following: following.filter((user) => canSeeUser(viewer, `${user._id}`)) });
  }

  public async userFollowers(req: Request, res: Response): Promise<void> {
    const viewer: IViewer = await getViewer(`${req.currentUser!.userId}`);
    assertCanSeeUser(viewer, Helpers.params(req).userId);
    const userObjectId: ObjectId = new mongoose.Types.ObjectId(Helpers.params(req).userId);
    const cachedFollowers: IFollowerData[] = await followerCache.getFollowersFromCache(`followers:${Helpers.params(req).userId}`);
    const followers: IFollowerData[] = cachedFollowers.length ? cachedFollowers : await followerService.getFollowerData(userObjectId);
    res
      .status(HTTP_STATUS.OK)
      .json({ message: 'User followers', followers: followers.filter((user) => canSeeUser(viewer, `${user._id}`)) });
  }

  /**
   * The people the current user blocked, in the public view, for unblocking them: their profiles and
   * search answer 404 across the block, so this is the only place their names come from. Never who
   * blocked the current user (a blocked user is not told).
   */
  public async blockedUsers(req: Request, res: Response): Promise<void> {
    const userFromCacheOrDB = async (userId: string): Promise<IUserDocument | null> =>
      (await userCache.getUserFromCache(userId)) ?? (await userService.getUserById(userId)) ?? null;
    const user: IUserDocument | null = await userFromCacheOrDB(`${req.currentUser!.userId}`);
    const ids: string[] = [...new Set((user?.blocked ?? []).map((id) => `${id}`))].filter((id) => mongoose.isValidObjectId(id));
    const blocked: (IUserDocument | null)[] = await Promise.all(ids.map(userFromCacheOrDB));
    res.status(HTTP_STATUS.OK).json({
      message: 'Blocked users',
      users: blocked.filter((item): item is IUserDocument => !!item).map((item) => publicUser(item))
    });
  }
}
