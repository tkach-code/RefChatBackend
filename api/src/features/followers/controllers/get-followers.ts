import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import HTTP_STATUS from 'http-status-codes';
import mongoose from 'mongoose';
import { FollowerCache } from '@service/redis/follower.cache';
import { IFollowerData } from '@follower/interfaces/follower.interface';
import { followerService } from '@service/db/follower.service';
import { Helpers } from '@global/helpers/helpers';
import { assertCanSeeUser, canSeeUser, getViewer, IViewer } from '@global/helpers/visibility';

const followerCache: FollowerCache = new FollowerCache();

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
}
