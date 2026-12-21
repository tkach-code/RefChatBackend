import { Request, Response } from 'express';
import { authUserPayload } from '@root/mocks/auth.mock';
import { Update } from '@chat/controllers/update-chat-message';
import { Server } from 'socket.io';
import * as chatServer from '@socket/chat';
import { chatMockRequest, chatMockResponse } from '@root/mocks/chat.mock';
import { existingUser } from '@root/mocks/user.mock';
import { MessageCache } from '@service/redis/message.cache';
import { chatQueue } from '@service/queues/chat.queue';
import { messageDataMock } from '@root/mocks/chat.mock';

jest.useFakeTimers();
jest.mock('@service/queues/base.queue');
jest.mock('@service/redis/message.cache');

// Set the module's socket object the way the server does at startup.
new chatServer.SocketIOChatHandler(new Server());

describe('Update', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.clearAllTimers();
  });

  describe('message', () => {
    it('should reject marking messages between two other users with 403', async () => {
      const req: Request = chatMockRequest(
        {},
        { senderId: '60263f14648fed5246e322d7', receiverId: '60263f14648fed5246e322d8' },
        authUserPayload
      ) as Request;
      jest.spyOn(MessageCache.prototype, 'updateChatMessages');
      await expect(Update.prototype.message(req, chatMockResponse())).rejects.toMatchObject({ statusCode: 403 });
      expect(MessageCache.prototype.updateChatMessages).not.toHaveBeenCalled();
    });

    it('should send correct json response from redis cache', async () => {
      const req: Request = chatMockRequest(
        {},
        {
          senderId: `${existingUser._id}`,
          receiverId: '60263f14648fed5246e322d8'
        },
        authUserPayload
      ) as Request;
      const res: Response = chatMockResponse();
      jest.spyOn(MessageCache.prototype, 'updateChatMessages').mockResolvedValue(messageDataMock);
      jest.spyOn(chatServer.socketIOChatObject, 'emit');

      jest.spyOn(chatServer.socketIOChatObject, 'to').mockReturnValue(chatServer.socketIOChatObject as never);

      await Update.prototype.message(req, res);
      expect(chatServer.socketIOChatObject.emit).toHaveBeenCalledTimes(2);

      expect(chatServer.socketIOChatObject.to).toHaveBeenCalledWith(['user:60263f14648fed5246e322d9', 'user:60263f14648fed5246e322d8']);
      expect(chatServer.socketIOChatObject.emit).toHaveBeenCalledWith('message read', messageDataMock);
      expect(chatServer.socketIOChatObject.emit).toHaveBeenCalledWith('chat list', messageDataMock);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Message marked as read'
      });
    });

    it('should call chatQueue addChatJob', async () => {
      const req: Request = chatMockRequest(
        {},
        {
          senderId: `${existingUser._id}`,
          receiverId: '60263f14648fed5246e322d8'
        },
        authUserPayload
      ) as Request;
      const res: Response = chatMockResponse();
      jest.spyOn(MessageCache.prototype, 'updateChatMessages').mockResolvedValue(messageDataMock);
      jest.spyOn(chatQueue, 'addChatJob');

      await Update.prototype.message(req, res);
      expect(chatQueue.addChatJob).toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Message marked as read'
      });
    });
  });
});
