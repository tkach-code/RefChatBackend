/* eslint-disable @typescript-eslint/no-explicit-any */
import { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import * as chatServer from '@socket/chat';
import { chatMessage, chatMockRequest, chatMockResponse } from '@root/mocks/chat.mock';
import { Add } from '@chat/controllers/add-chat-message';
import { chatQueue } from '@service/queues/chat.queue';
import { authUserPayload } from '@root/mocks/auth.mock';
import { MessageCache } from '@service/redis/message.cache';
import { emailQueue } from '@service/queues/email.queue';
import { existingUser, existingUserTwo } from '@root/mocks/user.mock';
import { notificationTemplate } from '@service/emails/templates/notifications/notification-template';
import { UserCache } from '@service/redis/user.cache';
import { userService } from '@service/db/user.service';
import * as visibility from '@global/helpers/visibility';

jest.useFakeTimers();
jest.mock('@service/queues/base.queue');
jest.mock('@socket/user');
jest.mock('@service/redis/user.cache');
jest.mock('@service/redis/message.cache');
jest.mock('@service/queues/email.queue');
jest.mock('@global/helpers/visibility', () => jest.requireActual('@root/mocks/visibility.mock').visibilityMock());

// Set the module's socket object the way the server does at startup.
new chatServer.SocketIOChatHandler(new Server());

describe('Add', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.clearAllTimers();
  });

  it('should call socket.io emit twice', async () => {
    jest.spyOn(chatServer.socketIOChatObject, 'emit');

    jest.spyOn(chatServer.socketIOChatObject, 'to').mockReturnValue(chatServer.socketIOChatObject as never);
    const req: Request = chatMockRequest({}, chatMessage, authUserPayload) as Request;
    const res: Response = chatMockResponse();
    jest.spyOn(UserCache.prototype, 'getUserFromCache').mockResolvedValue(existingUser);

    await Add.prototype.message(req, res);
    expect(chatServer.socketIOChatObject.emit).toHaveBeenCalledTimes(2);

    expect(chatServer.socketIOChatObject.to).toHaveBeenCalledWith([`user:${authUserPayload.userId}`, `user:${chatMessage.receiverId}`]);
  });

  it('should call addEmailJob method', async () => {
    existingUserTwo.notifications.messages = true;
    const req: Request = chatMockRequest({}, chatMessage, authUserPayload) as Request;
    const res: Response = chatMockResponse();
    jest.spyOn(UserCache.prototype, 'getUserFromCache').mockResolvedValue(existingUserTwo);
    jest.spyOn(emailQueue, 'addEmailJob');

    const templateParams = {
      username: existingUserTwo.username!,
      message: chatMessage.body,
      header: `Message notification from ${req.currentUser!.username}`
    };
    const template: string = notificationTemplate.notificationMessageTemplate(templateParams);

    await Add.prototype.message(req, res);
    expect(emailQueue.addEmailJob).toHaveBeenCalledWith('directMessageEmail', {
      receiverEmail: existingUserTwo.email!,
      template,
      subject: `You've received messages from ${req.currentUser!.username!}`
    });
  });

  it('should not call addEmailJob method', async () => {
    chatMessage.isRead = true;
    const req: Request = chatMockRequest({}, chatMessage, authUserPayload) as Request;
    const res: Response = chatMockResponse();
    jest.spyOn(emailQueue, 'addEmailJob');
    jest.spyOn(UserCache.prototype, 'getUserFromCache').mockResolvedValue(existingUser);

    const templateParams = {
      username: existingUserTwo.username!,
      message: chatMessage.body,
      header: `Message Notification from ${req.currentUser!.username}`
    };
    const template: string = notificationTemplate.notificationMessageTemplate(templateParams);

    await Add.prototype.message(req, res);
    expect(emailQueue.addEmailJob).not.toHaveBeenCalledWith('directMessageMail', {
      receiverEmail: req.currentUser!.email,
      template,
      subject: `You've received messages from ${existingUserTwo.username!}`
    });
  });

  it('should call addChatListToCache twice', async () => {
    jest.spyOn(MessageCache.prototype, 'addChatListToCache');
    const req: Request = chatMockRequest({}, chatMessage, authUserPayload) as Request;
    const res: Response = chatMockResponse();
    jest.spyOn(UserCache.prototype, 'getUserFromCache').mockResolvedValue(existingUser);

    await Add.prototype.message(req, res);
    expect(MessageCache.prototype.addChatListToCache).toHaveBeenCalledTimes(2);
  });

  it('should call addChatMessageToCache', async () => {
    jest.spyOn(MessageCache.prototype, 'addChatMessageToCache');
    const req: Request = chatMockRequest({}, chatMessage, authUserPayload) as Request;
    const res: Response = chatMockResponse();
    jest.spyOn(UserCache.prototype, 'getUserFromCache').mockResolvedValue(existingUser);

    await Add.prototype.message(req, res);
    expect(MessageCache.prototype.addChatMessageToCache).toHaveBeenCalledTimes(1);
  });

  it('should call chatQueue addChatJob', async () => {
    jest.spyOn(chatQueue, 'addChatJob');
    const req: Request = chatMockRequest({}, chatMessage, authUserPayload) as Request;
    const res: Response = chatMockResponse();
    jest.spyOn(UserCache.prototype, 'getUserFromCache').mockResolvedValue(existingUser);

    await Add.prototype.message(req, res);
    expect(chatQueue.addChatJob).toHaveBeenCalledTimes(1);
  });

  it('should send correct json response', async () => {
    const req: Request = chatMockRequest({}, chatMessage, authUserPayload) as Request;
    const res: Response = chatMockResponse();
    jest.spyOn(UserCache.prototype, 'getUserFromCache').mockResolvedValue(existingUser);

    await Add.prototype.message(req, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      message: 'Message added',
      conversationId: new mongoose.Types.ObjectId(`${chatMessage.conversationId}`)
    });
  });

  describe('open chat windows', () => {
    const PARTNER = '60263f14648fed5246e322d8';
    const pair = { userOne: 'Manny', userTwo: 'Danny' };
    // The whole list holds windows of other users too; each user is told only about their own.
    const chatUsers = [pair, { userOne: 'Kenny', userTwo: 'Lenny' }, { userOne: 'Danny', userTwo: 'Kenny' }];
    const spyRooms = () => {
      const emits: Record<string, jest.Mock> = {};
      jest.spyOn(chatServer.socketIOChatObject, 'to').mockImplementation(((room: string) => {
        emits[room] = emits[room] ?? jest.fn();
        return { emit: emits[room] };
      }) as any);
      return emits;
    };

    beforeEach(() => {
      jest.spyOn(userService, 'getUserIdByUsername').mockResolvedValue(PARTNER);
    });

    it('should tell only the two users, each about their own windows, when a chat window closes', async () => {
      jest.spyOn(MessageCache.prototype, 'removeChatUsersFromCache').mockResolvedValue(chatUsers);
      const emits = spyRooms();
      const res: Response = chatMockResponse();
      await Add.prototype.removeChatUsers(chatMockRequest({}, pair as never, authUserPayload) as Request, res);
      expect(Object.keys(emits).sort()).toEqual([`user:${authUserPayload.userId}`, `user:${PARTNER}`].sort());
      expect(emits[`user:${authUserPayload.userId}`]).toHaveBeenCalledWith('remove chat users', [pair]);
      expect(emits[`user:${PARTNER}`]).toHaveBeenCalledWith('remove chat users', [pair, chatUsers[2]]);
      expect(res.json).toHaveBeenCalledWith({ message: 'Users removed' });
    });

    it('should add a window and tell the two users', async () => {
      const add = jest.spyOn(MessageCache.prototype, 'addChatUsersToCache').mockResolvedValue([pair]);
      const emits = spyRooms();
      await Add.prototype.addChatUsers(chatMockRequest({}, pair as never, authUserPayload) as Request, chatMockResponse());
      expect(add).toHaveBeenCalledWith(pair);
      expect(emits[`user:${PARTNER}`]).toHaveBeenCalledWith('add chat users', [pair]);
    });

    it('should refuse a pair without the current user', async () => {
      const add = jest.spyOn(MessageCache.prototype, 'addChatUsersToCache');
      const req = chatMockRequest({}, { userOne: 'Kenny', userTwo: 'Lenny' } as never, authUserPayload) as Request;
      await expect(Add.prototype.addChatUsers(req, chatMockResponse())).rejects.toMatchObject({ statusCode: 400 });
      expect(add).not.toHaveBeenCalled();
    });

    it('should answer 404 for an unknown partner', async () => {
      jest.spyOn(userService, 'getUserIdByUsername').mockResolvedValue(null);
      const req = chatMockRequest({}, pair as never, authUserPayload) as Request;
      await expect(Add.prototype.addChatUsers(req, chatMockResponse())).rejects.toMatchObject({ statusCode: 404 });
    });

    it('should refuse to open a chat window across a block, and not tell the partner when one closes', async () => {
      jest.mocked(visibility.hiddenUserIds).mockResolvedValueOnce(new Set([PARTNER]));
      const add = jest.spyOn(MessageCache.prototype, 'addChatUsersToCache');
      const req = chatMockRequest({}, pair as never, authUserPayload) as Request;
      await expect(Add.prototype.addChatUsers(req, chatMockResponse())).rejects.toMatchObject({ statusCode: 403 });
      expect(add).not.toHaveBeenCalled();

      jest.mocked(visibility.isBlockedBetween).mockResolvedValueOnce(true);
      jest.spyOn(MessageCache.prototype, 'removeChatUsersFromCache').mockResolvedValue([]);
      const emits = spyRooms();
      await Add.prototype.removeChatUsers(chatMockRequest({}, pair as never, authUserPayload) as Request, chatMockResponse());
      expect(Object.keys(emits)).toEqual([`user:${authUserPayload.userId}`]);
    });
  });
});
