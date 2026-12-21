import { Request, Response } from 'express';
import { Server } from 'socket.io';
import { authUserPayload } from '@root/mocks/auth.mock';
import * as followerServer from '@socket/follower';
import { followersMockRequest, followersMockResponse } from '@root/mocks/followers.mock';
import { existingUser } from '@root/mocks/user.mock';
import { followerQueue } from '@service/queues/follower.queue';
import { Add } from '@follower/controllers/follower-user';
import { UserCache } from '@service/redis/user.cache';
import { FollowerCache } from '@service/redis/follower.cache';
import { userService } from '@service/db/user.service';
import { followerService } from '@service/db/follower.service';

jest.useFakeTimers();
jest.mock('@service/queues/base.queue');
jest.mock('@service/redis/user.cache');
jest.mock('@service/redis/follower.cache');
jest.mock('@service/db/user.service');
jest.mock('@service/db/follower.service');
jest.mock('@global/helpers/visibility', () => jest.requireActual('@root/mocks/visibility.mock').visibilityMock());

// Set the module's socket object the way the server does at startup.
new followerServer.SocketIOFollowerHandler(new Server());

describe('Add', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(FollowerCache.prototype, 'isInListInCache').mockResolvedValue(false);
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.clearAllTimers();
  });

  describe('follower', () => {
    it('should reject following a user twice with 400', async () => {
      jest.spyOn(FollowerCache.prototype, 'isInListInCache').mockResolvedValue(true);
      jest.spyOn(followerQueue, 'addFollowerJob');
      const req: Request = followersMockRequest({}, authUserPayload, { followerId: '6064861bc25eaa5a5d2f9bf4' }) as Request;
      await expect(Add.prototype.follower(req, followersMockResponse())).rejects.toMatchObject({ statusCode: 400 });
      expect(followerQueue.addFollowerJob).not.toHaveBeenCalled();
    });

    it('should check Mongo when the following list is not cached', async () => {
      jest.spyOn(FollowerCache.prototype, 'isInListInCache').mockResolvedValue(null);
      jest.spyOn(followerService, 'isFollowing').mockResolvedValue(true);
      const req: Request = followersMockRequest({}, authUserPayload, { followerId: '6064861bc25eaa5a5d2f9bf4' }) as Request;
      await expect(Add.prototype.follower(req, followersMockResponse())).rejects.toMatchObject({ statusCode: 400 });
      expect(followerService.isFollowing).toHaveBeenCalledWith(`${authUserPayload.userId}`, '6064861bc25eaa5a5d2f9bf4');
    });

    it('should reject following yourself with 400', async () => {
      const req: Request = followersMockRequest({}, authUserPayload, { followerId: `${authUserPayload.userId}` }) as Request;
      await expect(Add.prototype.follower(req, followersMockResponse())).rejects.toMatchObject({ statusCode: 400 });
    });

    it('should read users missing from the cache from Mongo', async () => {
      const req: Request = followersMockRequest({}, authUserPayload, { followerId: '6064861bc25eaa5a5d2f9bf4' }) as Request;
      jest.spyOn(UserCache.prototype, 'getUserFromCache').mockResolvedValue(null);
      jest.spyOn(userService, 'getUserById').mockResolvedValue(existingUser);
      jest.spyOn(followerServer.socketIOFollowerObject, 'emit');

      await Add.prototype.follower(req, followersMockResponse());
      expect(userService.getUserById).toHaveBeenCalledWith('6064861bc25eaa5a5d2f9bf4');
      expect(userService.getUserById).toHaveBeenCalledWith(`${authUserPayload.userId}`);
    });

    it('should call updateFollowersCountInCache', async () => {
      const req: Request = followersMockRequest({}, authUserPayload, { followerId: '6064861bc25eaa5a5d2f9bf4' }) as Request;
      const res: Response = followersMockResponse();
      jest.spyOn(FollowerCache.prototype, 'updateFollowersCountInCache');
      jest.spyOn(UserCache.prototype, 'getUserFromCache').mockResolvedValue(existingUser);

      await Add.prototype.follower(req, res);
      expect(FollowerCache.prototype.updateFollowersCountInCache).toHaveBeenCalledTimes(2);
      expect(FollowerCache.prototype.updateFollowersCountInCache).toHaveBeenCalledWith('6064861bc25eaa5a5d2f9bf4', 'followersCount', 1);
      expect(FollowerCache.prototype.updateFollowersCountInCache).toHaveBeenCalledWith(`${existingUser._id}`, 'followingCount', 1);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Following user now'
      });
    });

    it('should call saveFollowerToCache', async () => {
      const req: Request = followersMockRequest({}, authUserPayload, { followerId: '6064861bc25eaa5a5d2f9bf4' }) as Request;
      const res: Response = followersMockResponse();
      jest.spyOn(followerServer.socketIOFollowerObject, 'emit');
      jest.spyOn(FollowerCache.prototype, 'saveFollowerToCache');
      jest.spyOn(UserCache.prototype, 'getUserFromCache').mockResolvedValue(existingUser);

      await Add.prototype.follower(req, res);
      expect(UserCache.prototype.getUserFromCache).toHaveBeenCalledTimes(2);
      expect(FollowerCache.prototype.saveFollowerToCache).toHaveBeenCalledTimes(2);
      expect(FollowerCache.prototype.saveFollowerToCache).toHaveBeenCalledWith(
        `following:${req.currentUser!.userId}`,
        '6064861bc25eaa5a5d2f9bf4'
      );
      expect(FollowerCache.prototype.saveFollowerToCache).toHaveBeenCalledWith('followers:6064861bc25eaa5a5d2f9bf4', `${existingUser._id}`);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Following user now'
      });
    });

    it('should call followerQueue addFollowerJob', async () => {
      const req: Request = followersMockRequest({}, authUserPayload, { followerId: '6064861bc25eaa5a5d2f9bf4' }) as Request;
      const res: Response = followersMockResponse();
      const spy = jest.spyOn(followerQueue, 'addFollowerJob');
      jest.spyOn(UserCache.prototype, 'getUserFromCache').mockResolvedValue(existingUser);

      await Add.prototype.follower(req, res);
      expect(followerQueue.addFollowerJob).toHaveBeenCalledWith('addFollowerToDB', {
        keyOne: `${req.currentUser?.userId}`,
        keyTwo: '6064861bc25eaa5a5d2f9bf4',
        username: req.currentUser?.username,
        followerDocumentId: spy.mock.calls[0][1].followerDocumentId
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Following user now'
      });
    });
  });
});
