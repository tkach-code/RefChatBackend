import { Request, Response } from 'express';
import { authUserPayload } from '@root/mocks/auth.mock';
import { Delete } from '@chat/controllers/delete-chat-message';
import { Server } from 'socket.io';
import * as chatServer from '@socket/chat';
import { chatMockRequest, chatMockResponse, mockMessageId } from '@root/mocks/chat.mock';
import { existingUser } from '@root/mocks/user.mock';
import { MessageCache } from '@service/redis/message.cache';
import { chatQueue } from '@service/queues/chat.queue';
import { messageDataMock } from '@root/mocks/chat.mock';
import mongoose from 'mongoose';

jest.useFakeTimers();
jest.mock('@service/queues/base.queue');
jest.mock('@service/redis/message.cache');

// Set the module's socket object the way the server does at startup.
new chatServer.SocketIOChatHandler(new Server());

describe('Delete', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.clearAllTimers();
  });

  describe('markMessageAsDeleted', () => {
    it('should reject deleting in a conversation the user is not part of with 403', async () => {
      const req: Request = chatMockRequest({}, {}, authUserPayload, {
        senderId: '60263f14648fed5246e322d7',
        receiverId: '60263f14648fed5246e322d8',
        messageId: `${mockMessageId}`,
        type: 'deleteForMe'
      }) as Request;
      jest.spyOn(MessageCache.prototype, 'markMessageAsDeleted');
      await expect(Delete.prototype.markMessageAsDeleted(req, chatMockResponse())).rejects.toMatchObject({ statusCode: 403 });
      expect(MessageCache.prototype.markMessageAsDeleted).not.toHaveBeenCalled();
    });

    it('should reject deleting a received message for everyone with 403', async () => {
      const req: Request = chatMockRequest({}, {}, authUserPayload, {
        senderId: `${existingUser._id}`,
        receiverId: '60263f14648fed5246e322d8',
        messageId: `${mockMessageId}`,
        type: 'deleteForEveryone'
      }) as Request;
      jest
        .spyOn(MessageCache.prototype, 'getChatMessageFromCache')
        .mockResolvedValue({ ...messageDataMock, senderId: '60263f14648fed5246e322d8' });
      jest.spyOn(MessageCache.prototype, 'markMessageAsDeleted');
      await expect(Delete.prototype.markMessageAsDeleted(req, chatMockResponse())).rejects.toMatchObject({ statusCode: 403 });
      expect(MessageCache.prototype.markMessageAsDeleted).not.toHaveBeenCalled();
    });

    it('should send correct json response (deleteForMe)', async () => {
      const req: Request = chatMockRequest({}, {}, authUserPayload, {
        senderId: `${existingUser._id}`,
        receiverId: '60263f14648fed5246e322d8',
        messageId: `${mockMessageId}`,
        type: 'deleteForMe'
      }) as Request;
      const res: Response = chatMockResponse();
      jest.spyOn(MessageCache.prototype, 'markMessageAsDeleted').mockResolvedValue(messageDataMock);
      jest.spyOn(chatServer.socketIOChatObject, 'emit');

      jest.spyOn(chatServer.socketIOChatObject, 'to').mockReturnValue(chatServer.socketIOChatObject as never);
      jest.spyOn(chatQueue, 'addChatJob');

      await Delete.prototype.markMessageAsDeleted(req, res);
      expect(chatServer.socketIOChatObject.emit).toHaveBeenCalledTimes(2);

      expect(chatServer.socketIOChatObject.to).toHaveBeenCalledWith(['user:60263f14648fed5246e322d9', 'user:60263f14648fed5246e322d8']);
      expect(chatServer.socketIOChatObject.emit).toHaveBeenCalledWith('message deleted', messageDataMock);
      expect(chatServer.socketIOChatObject.emit).toHaveBeenCalledWith('chat list', messageDataMock);
      expect(chatQueue.addChatJob).toHaveBeenCalledWith('markMessageAsDeletedInDB', {
        messageId: new mongoose.Types.ObjectId(mockMessageId),
        type: 'deleteForMe'
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Message marked as deleted'
      });
    });

    it('should send correct json response (deleteForEveryone)', async () => {
      const req: Request = chatMockRequest({}, {}, authUserPayload, {
        senderId: `${existingUser._id}`,
        receiverId: '60263f14648fed5246e322d8',
        messageId: `${mockMessageId}`,
        type: 'deleteForEveryone'
      }) as Request;
      const res: Response = chatMockResponse();
      jest.spyOn(MessageCache.prototype, 'getChatMessageFromCache').mockResolvedValue(messageDataMock);
      jest.spyOn(MessageCache.prototype, 'markMessageAsDeleted').mockResolvedValue(messageDataMock);
      jest.spyOn(chatServer.socketIOChatObject, 'emit');

      jest.spyOn(chatServer.socketIOChatObject, 'to').mockReturnValue(chatServer.socketIOChatObject as never);
      jest.spyOn(chatQueue, 'addChatJob');

      await Delete.prototype.markMessageAsDeleted(req, res);
      expect(chatServer.socketIOChatObject.emit).toHaveBeenCalledTimes(2);

      expect(chatServer.socketIOChatObject.to).toHaveBeenCalledWith(['user:60263f14648fed5246e322d9', 'user:60263f14648fed5246e322d8']);
      expect(chatServer.socketIOChatObject.emit).toHaveBeenCalledWith('message deleted', messageDataMock);
      expect(chatServer.socketIOChatObject.emit).toHaveBeenCalledWith('chat list', messageDataMock);
      expect(chatQueue.addChatJob).toHaveBeenCalledWith('markMessageAsDeletedInDB', {
        messageId: new mongoose.Types.ObjectId(mockMessageId),
        type: 'deleteForEveryone'
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Message marked as deleted'
      });
    });
  });
});
