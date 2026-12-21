import { Request, Response } from 'express';
import HTTP_STATUS from 'http-status-codes';
import mongoose from 'mongoose';
import { FollowerCache } from '@service/redis/follower.cache';
import { followerQueue } from '@service/queues/follower.queue';
import { Helpers } from '@global/helpers/helpers';
import { BadRequestError } from '@global/helpers/error-handler';

const followerCache: FollowerCache = new FollowerCache();

/** Ends the follow follower → followee in the cache now and in Mongo through the queue. Safe to repeat. */
export async function removeFollow(followerId: string, followeeId: string): Promise<void> {
  await followerCache.removeFollowInCache(followerId, followeeId);
  // Always queued: the follow can be in Mongo while the cached lists are not loaded.
  followerQueue.addFollowerJob('removeFollowerFromDB', { keyOne: `${followeeId}`, keyTwo: `${followerId}` });
}

export class Remove {
  // PUT /user/unfollow/:followeeId/:followerId. The follower is always the current user: the
  // :followerId segment is kept so existing clients still match the route, and is ignored.
  public async follower(req: Request, res: Response): Promise<void> {
    const { followeeId } = Helpers.params(req);
    if (!mongoose.isValidObjectId(followeeId)) {
      throw new BadRequestError('Invalid user to unfollow');
    }
    await removeFollow(`${req.currentUser!.userId}`, followeeId);
    res.status(HTTP_STATUS.OK).json({ message: 'Unfollowed user now' });
  }
}
