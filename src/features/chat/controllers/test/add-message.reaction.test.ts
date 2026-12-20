import { Request, Response } from 'express';
import { authUserPayload } from '@root/mocks/auth.mock';
import { Server } from 'socket.io';
import * as chatServer from '@socket/chat';
import { chatMockRequest, chatMockResponse, mockMessageId } from '@root/mocks/chat.mock';
import { MessageCache } from '@service/redis/message.cache';
import { chatQueue } from '@service/queues/chat.queue';
import { messageDataMock } from '@root/mocks/chat.mock';
import { Message } from '@chat/controllers/add-message-reaction';
import { chatService } from '@service/db/chat.service';

jest.useFakeTimers();
jest.mock('@service/queues/base.queue');
jest.mock('@service/redis/message.cache');
jest.mock('@service/db/chat.service');
jest.mock('@global/helpers/visibility', () => jest.requireActual('@root/mocks/visibility.mock').visibilityMock());

// Set the module's socket object the way the server does at startup.
new chatServer.SocketIOChatHandler(new Server());

describe('Message', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(MessageCache.prototype, 'isConversationInChatList').mockResolvedValue(true);
  });

  afterEach(() => {
    jest.clearAllMocks();
    jest.clearAllTimers();
  });

  describe('message', () => {
    it('should reject a reaction in a conversation the user is not part of with 403', async () => {
      jest.spyOn(MessageCache.prototype, 'isConversationInChatList').mockResolvedValue(false);
      jest.spyOn(chatService, 'isConversationMember').mockResolvedValue(false);
      const req: Request = chatMockRequest(
        {},
        { conversationId: '602854c81c9ca7939aaeba43', messageId: `${mockMessageId}`, reaction: 'love', type: 'add' },
        authUserPayload
      ) as Request;
      jest.spyOn(chatQueue, 'addChatJob');
      await expect(Message.prototype.reaction(req, chatMockResponse())).rejects.toMatchObject({ statusCode: 403 });
      expect(chatService.isConversationMember).toHaveBeenCalledWith(`${authUserPayload.userId}`, '602854c81c9ca7939aaeba43');
      expect(chatQueue.addChatJob).not.toHaveBeenCalled();
    });

    it('should call updateMessageReaction', async () => {
      const req: Request = chatMockRequest(
        {},
        {
          conversationId: '602854c81c9ca7939aaeba43',
          messageId: `${mockMessageId}`,
          reaction: 'love',
          type: 'add'
        },
        authUserPayload
      ) as Request;
      const res: Response = chatMockResponse();
      jest.spyOn(MessageCache.prototype, 'updateMessageReaction').mockResolvedValue(messageDataMock);
      jest.spyOn(chatServer.socketIOChatObject, 'emit');

      jest.spyOn(chatServer.socketIOChatObject, 'to').mockReturnValue(chatServer.socketIOChatObject as never);

      await Message.prototype.reaction(req, res);
      expect(MessageCache.prototype.updateMessageReaction).toHaveBeenCalledWith(
        '602854c81c9ca7939aaeba43',
        `${mockMessageId}`,
        'love',
        `${authUserPayload.username}`,
        'add'
      );
      expect(chatServer.socketIOChatObject.emit).toHaveBeenCalledTimes(1);

      expect(chatServer.socketIOChatObject.to).toHaveBeenCalledWith(['user:60263f14648fed5246e322d9', 'user:60263f14648fed5246e322d8']);
      expect(chatServer.socketIOChatObject.emit).toHaveBeenCalledWith('message reaction', messageDataMock);
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Message reaction added'
      });
    });

    it('should call chatQueue addChatJob', async () => {
      const req: Request = chatMockRequest(
        {},
        {
          conversationId: '602854c81c9ca7939aaeba43',
          messageId: `${mockMessageId}`,
          reaction: 'love',
          type: 'add'
        },
        authUserPayload
      ) as Request;
      const res: Response = chatMockResponse();
      jest.spyOn(chatQueue, 'addChatJob');

      await Message.prototype.reaction(req, res);
      expect(chatQueue.addChatJob).toHaveBeenCalledWith('updateMessageReaction', {
        messageId: mockMessageId,
        senderName: req.currentUser!.username,
        reaction: 'love',
        type: 'add'
      });
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith({
        message: 'Message reaction added'
      });
    });
  });
});
