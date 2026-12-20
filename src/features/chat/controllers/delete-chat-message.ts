import { Request, Response } from 'express';
import HTTP_STATUS from 'http-status-codes';
import mongoose from 'mongoose';
import { MessageCache } from '@service/redis/message.cache';
import { IMessageData } from '@chat/interfaces/chat.interface';
import { chatRooms, socketIOChatObject } from '@socket/chat';
import { chatQueue } from '@service/queues/chat.queue';
import { Helpers } from '@global/helpers/helpers';
import { assertOwner } from '@global/helpers/ownership';
import { assertChatParticipant } from '@chat/controllers/chat-access';

const messageCache: MessageCache = new MessageCache();

export class Delete {
  public async markMessageAsDeleted(req: Request, res: Response): Promise<void> {
    const { senderId, receiverId, messageId, type } = Helpers.params(req);
    const currentUserId = `${req.currentUser!.userId}`;
    assertChatParticipant(currentUserId, senderId, receiverId);
    if (type !== 'deleteForMe') {
      // Only the author can delete a message for everyone.
      const message: IMessageData | null = await messageCache.getChatMessageFromCache(`${senderId}`, `${receiverId}`, `${messageId}`);
      assertOwner(message?.senderId, currentUserId, 'Message');
    }
    const updatedMessage: IMessageData = await messageCache.markMessageAsDeleted(`${senderId}`, `${receiverId}`, `${messageId}`, type);
    const rooms: string[] = chatRooms(`${senderId}`, `${receiverId}`);
    socketIOChatObject.to(rooms).emit('message deleted', updatedMessage);
    socketIOChatObject.to(rooms).emit('chat list', updatedMessage);
    chatQueue.addChatJob('markMessageAsDeletedInDB', {
      messageId: new mongoose.Types.ObjectId(messageId),
      type
    });

    res.status(HTTP_STATUS.OK).json({ message: 'Message marked as deleted' });
  }
}
