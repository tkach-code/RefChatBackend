import { Request, Response } from 'express';
import { authUserPayload } from '@root/mocks/auth.mock';
import { followersMockRequest, followersMockResponse } from '@root/mocks/followers.mock';
import { AddUser } from '@follower/controllers/block-user';
import { FollowerCache } from '@service/redis/follower.cache';
import { blockUserService } from '@service/db/block-user.service';
import { Server } from 'socket.io';
import * as notificationServer from '@socket/notification';
import { notificationService } from '@service/db/notification.service';
import { notificationData } from '@root/mocks/notification.mock';

jest.useFakeTimers();
jest.mock('@service/queues/base.queue');
jest.mock('@service/redis/follower.cache');
jest.mock('@service/db/notification.service');
jest.mock('@service/db/block-user.service');

new notificationServer.SocketIONotificationHandler().listen(new Server());

const OTHER = '6064861bc25eaa5a5d2f9bf4';
// The lists are sent after the response: let those promises settle (timers are fake here).
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

describe('AddUser', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.clearAllTimers();
  });

  describe('block', () => {
    it('should send correct json response', async () => {
      const req: Request = followersMockRequest({}, authUserPayload, { followerId: '6064861bc25eaa5a5d2f9bf4' }) as Request;
      const res: Response = followersMockResponse();
      jest.spyOn(FollowerCache.prototype, 'updateBlockedUserPropInCache');

      await AddUser.prototype.block(req, res);
      expect(FollowerCache.prototype.updateBlockedUserPropInCache).toHaveBeenCalledWith(
        '6064861bc25eaa5a5d2f9bf4',
        'blockedBy',
        `${req.currentUser?.userId}`,
        'block'
      );
      expect(FollowerCache.prototype.updateBlockedUserPropInCache).toHaveBeenCalledWith(
        `${req.currentUser?.userId}`,
        'blocked',
        '6064861bc25eaa5a5d2f9bf4',
        'block'
      );
      // Mongo first, in the request: it is the source for a user whose Redis hash is missing.
      expect(blockUserService.blockUser).toHaveBeenCalledWith(`${req.currentUser?.userId}`, '6064861bc25eaa5a5d2f9bf4');
      expect(jest.mocked(blockUserService.blockUser).mock.invocationCallOrder[0]).toBeLessThan(
        jest.mocked(FollowerCache.prototype.updateBlockedUserPropInCache).mock.invocationCallOrder[0]
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'User blocked'
      });
    });
  });

  describe('unblock', () => {
    it('should send correct json response', async () => {
      const req: Request = followersMockRequest({}, authUserPayload, { followerId: '6064861bc25eaa5a5d2f9bf4' }) as Request;
      const res: Response = followersMockResponse();
      jest.spyOn(FollowerCache.prototype, 'updateBlockedUserPropInCache');

      await AddUser.prototype.unblock(req, res);
      expect(FollowerCache.prototype.updateBlockedUserPropInCache).toHaveBeenCalledWith(
        '6064861bc25eaa5a5d2f9bf4',
        'blockedBy',
        `${req.currentUser?.userId}`,
        'unblock'
      );
      expect(FollowerCache.prototype.updateBlockedUserPropInCache).toHaveBeenCalledWith(
        `${req.currentUser?.userId}`,
        'blocked',
        '6064861bc25eaa5a5d2f9bf4',
        'unblock'
      );
      // Mongo first, in the request: it is the source for a user whose Redis hash is missing.
      expect(blockUserService.unblockUser).toHaveBeenCalledWith(`${req.currentUser?.userId}`, '6064861bc25eaa5a5d2f9bf4');
      expect(jest.mocked(blockUserService.unblockUser).mock.invocationCallOrder[0]).toBeLessThan(
        jest.mocked(FollowerCache.prototype.updateBlockedUserPropInCache).mock.invocationCallOrder[0]
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'User unblocked'
      });
    });
  });

  it('should fail without touching the cache when Mongo refuses the block', async () => {
    const req: Request = followersMockRequest({}, authUserPayload, { followerId: OTHER }) as Request;
    jest.mocked(blockUserService.blockUser).mockRejectedValueOnce(new Error('mongo down'));

    await expect(AddUser.prototype.block(req, followersMockResponse())).rejects.toThrow('mongo down');
    expect(FollowerCache.prototype.updateBlockedUserPropInCache).not.toHaveBeenCalled();
  });

  describe('notification lists', () => {
    it.each(['block', 'unblock'] as const)('should send both users their notification list again after a %s', async (action) => {
      const req: Request = followersMockRequest({}, authUserPayload, { followerId: OTHER }) as Request;
      jest.spyOn(notificationService, 'getNotifications').mockResolvedValue([notificationData]);
      const emit = jest.fn();
      jest.spyOn(notificationServer.socketIONotificationObject, 'to').mockReturnValue({ emit } as never);

      await AddUser.prototype[action](req, followersMockResponse());
      await settle();

      const me = `${req.currentUser!.userId}`;
      expect(notificationService.getNotifications).toHaveBeenCalledWith(me);
      expect(notificationService.getNotifications).toHaveBeenCalledWith(OTHER);
      expect(notificationServer.socketIONotificationObject.to).toHaveBeenCalledWith(`user:${me}`);
      expect(notificationServer.socketIONotificationObject.to).toHaveBeenCalledWith(`user:${OTHER}`);
      expect(emit).toHaveBeenCalledWith('insert notification', [notificationData], { userTo: OTHER });
    });
  });
});
