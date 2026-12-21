import { Helpers } from '@global/helpers/helpers';
import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { authUserPayload } from '@root/mocks/auth.mock';
import { followersMockRequest, followersMockResponse, mockFollowerData } from '@root/mocks/followers.mock';
import { FollowerCache } from '@service/redis/follower.cache';
import { Get } from '@follower/controllers/get-followers';
import { followerService } from '@service/db/follower.service';
import { existingUser, existingUserTwo } from '@root/mocks/user.mock';
import { UserCache } from '@service/redis/user.cache';
import { userService } from '@service/db/user.service';
import { IUserDocument } from '@user/interfaces/user.interface';

jest.useFakeTimers();
jest.mock('@service/queues/base.queue');
jest.mock('@service/redis/follower.cache');
jest.mock('@service/redis/user.cache');
jest.mock('@global/helpers/visibility', () => jest.requireActual('@root/mocks/visibility.mock').visibilityMock());

describe('Get', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.clearAllTimers();
  });

  describe('userFollowing', () => {
    it('should send correct json response if user following exist in cache', async () => {
      const req: Request = followersMockRequest({}, authUserPayload) as Request;
      const res: Response = followersMockResponse();
      jest.spyOn(FollowerCache.prototype, 'getFollowersFromCache').mockResolvedValue([mockFollowerData]);

      await Get.prototype.userFollowing(req, res);
      expect(FollowerCache.prototype.getFollowersFromCache).toHaveBeenCalledWith(`following:${req.currentUser?.userId}`);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'User following',
        following: [mockFollowerData]
      });
    });

    it('should send correct json response if user following exist in database', async () => {
      const req: Request = followersMockRequest({}, authUserPayload) as Request;
      const res: Response = followersMockResponse();
      jest.spyOn(FollowerCache.prototype, 'getFollowersFromCache').mockResolvedValue([]);
      jest.spyOn(followerService, 'getFolloweeData').mockResolvedValue([mockFollowerData]);

      await Get.prototype.userFollowing(req, res);
      expect(followerService.getFolloweeData).toHaveBeenCalledWith(new mongoose.Types.ObjectId(req.currentUser!.userId));
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'User following',
        following: [mockFollowerData]
      });
    });

    it('should return empty following if user following does not exist', async () => {
      const req: Request = followersMockRequest({}, authUserPayload) as Request;
      const res: Response = followersMockResponse();
      jest.spyOn(FollowerCache.prototype, 'getFollowersFromCache').mockResolvedValue([]);
      jest.spyOn(followerService, 'getFolloweeData').mockResolvedValue([]);

      await Get.prototype.userFollowing(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'User following',
        following: []
      });
    });
  });

  describe('userFollowers', () => {
    it('should send correct json response if user follower exist in cache', async () => {
      const req: Request = followersMockRequest({}, authUserPayload, { userId: `${existingUserTwo._id}` }) as Request;
      const res: Response = followersMockResponse();
      jest.spyOn(FollowerCache.prototype, 'getFollowersFromCache').mockResolvedValue([mockFollowerData]);

      await Get.prototype.userFollowers(req, res);
      expect(FollowerCache.prototype.getFollowersFromCache).toHaveBeenCalledWith(`followers:${req.params.userId}`);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'User followers',
        followers: [mockFollowerData]
      });
    });

    it('should send correct json response if user following exist in database', async () => {
      const req: Request = followersMockRequest({}, authUserPayload, { userId: `${existingUserTwo._id}` }) as Request;
      const res: Response = followersMockResponse();
      jest.spyOn(FollowerCache.prototype, 'getFollowersFromCache').mockResolvedValue([]);
      jest.spyOn(followerService, 'getFollowerData').mockResolvedValue([mockFollowerData]);

      await Get.prototype.userFollowers(req, res);
      expect(followerService.getFollowerData).toHaveBeenCalledWith(new mongoose.Types.ObjectId(Helpers.params(req).userId));
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'User followers',
        followers: [mockFollowerData]
      });
    });

    it('should return empty following if user following does not exist', async () => {
      const req: Request = followersMockRequest({}, authUserPayload, { userId: `${existingUserTwo._id}` }) as Request;
      const res: Response = followersMockResponse();
      jest.spyOn(FollowerCache.prototype, 'getFollowersFromCache').mockResolvedValue([]);
      jest.spyOn(followerService, 'getFollowerData').mockResolvedValue([]);

      await Get.prototype.userFollowers(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'User followers',
        followers: []
      });
    });
  });

  describe('blockedUsers', () => {
    it('should send the users the current user blocked, in the public view', async () => {
      const req: Request = followersMockRequest({}, authUserPayload) as Request;
      const res: Response = followersMockResponse();
      const me = {
        ...existingUser,
        blocked: [`${existingUserTwo._id}`, `${existingUserTwo._id}`, 'not-an-id']
      } as unknown as IUserDocument;
      const blocked = { ...existingUserTwo, blockedBy: [`${existingUser._id}`], email: 'two@example.com' } as unknown as IUserDocument;
      jest
        .spyOn(UserCache.prototype, 'getUserFromCache')
        .mockImplementation(async (id: string) => (id === `${existingUserTwo._id}` ? blocked : me));

      await Get.prototype.blockedUsers(req, res);
      expect(res.status).toHaveBeenCalledWith(200);
      const { message, users } = (res.json as jest.Mock).mock.calls[0][0];
      expect(message).toBe('Blocked users');
      expect(users).toHaveLength(1);
      expect(users[0]).toMatchObject({ _id: existingUserTwo._id, username: existingUserTwo.username });
      // The public view: no email, settings or block lists.
      expect(users[0]).not.toHaveProperty('email');
      expect(users[0]).not.toHaveProperty('blockedBy');
      expect(users[0]).not.toHaveProperty('notifications');
    });

    it('should read the users from the database when the cache has none', async () => {
      const req: Request = followersMockRequest({}, authUserPayload) as Request;
      const res: Response = followersMockResponse();
      jest.spyOn(UserCache.prototype, 'getUserFromCache').mockResolvedValue(null as unknown as IUserDocument);
      jest.spyOn(userService, 'getUserById').mockResolvedValue({ ...existingUser, blocked: [] } as unknown as IUserDocument);

      await Get.prototype.blockedUsers(req, res);
      expect(userService.getUserById).toHaveBeenCalledWith(`${authUserPayload.userId}`);
      expect(res.json).toHaveBeenCalledWith({ message: 'Blocked users', users: [] });
    });
  });
});
