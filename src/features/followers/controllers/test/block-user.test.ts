import { Request, Response } from 'express';
import { authUserPayload } from '@root/mocks/auth.mock';
import { followersMockRequest, followersMockResponse } from '@root/mocks/followers.mock';
import { AddUser } from '@follower/controllers/block-user';
import { FollowerCache } from '@service/redis/follower.cache';
import { blockedUserQueue } from '@service/queues/blocked.queue';
import { Server } from 'socket.io';
import * as notificationServer from '@socket/notification';
import { notificationService } from '@service/db/notification.service';
import { notificationData } from '@root/mocks/notification.mock';

jest.useFakeTimers();
jest.mock('@service/queues/base.queue');
jest.mock('@service/redis/follower.cache');
jest.mock('@service/db/notification.service');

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
      jest.spyOn(blockedUserQueue, 'addBlockedUserJob');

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
      expect(blockedUserQueue.addBlockedUserJob).toHaveBeenCalledWith('addBlockedUserToDB', {
        keyOne: `${req.currentUser?.userId}`,
        keyTwo: '6064861bc25eaa5a5d2f9bf4',
        type: 'block'
      });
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
      jest.spyOn(blockedUserQueue, 'addBlockedUserJob');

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
      expect(blockedUserQueue.addBlockedUserJob).toHaveBeenCalledWith('removeBlockedUserFromDB', {
        keyOne: `${req.currentUser?.userId}`,
        keyTwo: '6064861bc25eaa5a5d2f9bf4',
        type: 'unblock'
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'User unblocked'
      });
    });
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
