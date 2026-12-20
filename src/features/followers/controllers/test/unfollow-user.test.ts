import { Request, Response } from 'express';
import { authUserPayload } from '@root/mocks/auth.mock';
import { followersMockRequest, followersMockResponse } from '@root/mocks/followers.mock';
import { existingUser } from '@root/mocks/user.mock';
import { followerQueue } from '@service/queues/follower.queue';
import { FollowerCache } from '@service/redis/follower.cache';
import { Remove } from '@follower/controllers/unfollow-user';
import { CustomError } from '@global/helpers/error-handler';

jest.useFakeTimers();
jest.mock('@service/queues/base.queue');
jest.mock('@service/redis/follower.cache');

describe('Remove', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.clearAllTimers();
  });

  it('should end the current user follow, whatever the followerId segment says', async () => {
    const req: Request = followersMockRequest({}, authUserPayload, {
      followerId: '6064861bc25eaa5a5d2f9bf4',
      followeeId: `${existingUser._id}`
    }) as Request;
    const res: Response = followersMockResponse();
    jest.spyOn(FollowerCache.prototype, 'removeFollowInCache').mockResolvedValue(true);
    jest.spyOn(followerQueue, 'addFollowerJob');

    await Remove.prototype.follower(req, res);
    expect(FollowerCache.prototype.removeFollowInCache).toHaveBeenCalledWith(`${authUserPayload.userId}`, `${existingUser._id}`);
    expect(followerQueue.addFollowerJob).toHaveBeenCalledWith('removeFollowerFromDB', {
      keyOne: `${existingUser._id}`,
      keyTwo: `${authUserPayload.userId}`
    });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ message: 'Unfollowed user now' });
  });

  it('should throw for an invalid user id', async () => {
    const req: Request = followersMockRequest({}, authUserPayload, { followerId: 'x', followeeId: 'not-an-id' }) as Request;
    const res: Response = followersMockResponse();
    await Remove.prototype.follower(req, res).catch((error: CustomError) => {
      expect(error.statusCode).toEqual(400);
      expect(error.serializeErrors().message).toEqual('Invalid user to unfollow');
    });
    expect.assertions(2);
  });
});
