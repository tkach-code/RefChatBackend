import { Request, Response } from 'express';
import HTTP_STATUS from 'http-status-codes';
import mongoose from 'mongoose';
import { MessageCache } from '@service/redis/message.cache';
import { IMessageData } from '@chat/interfaces/chat.interface';
import { chatRooms, socketIOChatObject } from '@socket/chat';
import { chatQueue } from '@service/queues/chat.queue';
import { assertConversationMember, assertConversationNotBlocked } from '@chat/controllers/chat-access';

const messageCache: MessageCache = new MessageCache();

export class Message {
  public async reaction(req: Request, res: Response): Promise<void> {
    const { conversationId, messageId, reaction, type } = req.body;
    await assertConversationMember(`${req.currentUser!.userId}`, `${conversationId}`);
    await assertConversationNotBlocked(`${req.currentUser!.userId}`, `${conversationId}`);
    const updatedMessage: IMessageData = await messageCache.updateMessageReaction(
      `${conversationId}`,
      `${messageId}`,
      `${reaction}`,
      `${req.currentUser!.username}`,
      type
    );
    socketIOChatObject.to(chatRooms(`${updatedMessage.senderId}`, `${updatedMessage.receiverId}`)).emit('message reaction', updatedMessage);
    chatQueue.addChatJob('updateMessageReaction', {
      messageId: new mongoose.Types.ObjectId(messageId),
      senderName: req.currentUser!.username,
      reaction,
      type
    });
    res.status(HTTP_STATUS.OK).json({ message: 'Message reaction added' });
  }
}
