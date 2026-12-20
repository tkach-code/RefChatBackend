import { Request, Response } from 'express';
import HTTP_STATUS from 'http-status-codes';
import { UserCache } from '@service/redis/user.cache';
import { userService } from '@service/db/user.service';
import { IUserDocument } from '@user/interfaces/user.interface';
import { joiValidation } from '@global/decorators/joi-validation.decorators';
import { addChatSchema, chatUsersSchema } from '@chat/schemes/chat';
import { ObjectId } from 'mongodb';
import mongoose from 'mongoose';
import { IMediaUploadResult, uploadImage } from '@global/helpers/media-upload';
import { IChatUsers, IMessageData, IMessageNotification } from '@chat/interfaces/chat.interface';
import { chatRooms, socketIOChatObject } from '@socket/chat';
import { INotificationTemplate } from '@notification/interfaces/notification.interface';
import { notificationTemplate } from '@service/emails/templates/notifications/notification-template';
import { emailQueue } from '@service/queues/email.queue';
import { MessageCache } from '@service/redis/message.cache';
import { chatQueue } from '@service/queues/chat.queue';
import { assertNotBlocked } from '@chat/controllers/chat-access';
import { isBlockedBetween } from '@global/helpers/visibility';
import { userRoom } from '@socket/auth';
import { BadRequestError, NotFoundError } from '@global/helpers/error-handler';

const userCache: UserCache = new UserCache();
const messageCache: MessageCache = new MessageCache();

export class Add {
  @joiValidation(addChatSchema)
  public async message(req: Request, res: Response): Promise<void> {
    const {
      conversationId,
      receiverId,
      receiverUsername,
      receiverAvatarColor,
      receiverProfilePicture,
      body,
      gifUrl,
      isRead,
      selectedImage
    } = req.body;
    // 403 across a block, before anything is uploaded or saved.
    await assertNotBlocked(`${req.currentUser!.userId}`, `${receiverId}`);
    let fileUrl = '';
    const messageObjectId: ObjectId = new ObjectId();
    const conversationObjectId: ObjectId = !conversationId ? new ObjectId() : new mongoose.Types.ObjectId(conversationId);

    const sender: IUserDocument =
      (await userCache.getUserFromCache(`${req.currentUser!.userId}`)) ?? (await userService.getUserById(`${req.currentUser!.userId}`));

    if (selectedImage) {
      const result: IMediaUploadResult = await uploadImage(selectedImage, 'chat');
      fileUrl = result.url;
    }

    const messageData: IMessageData = {
      _id: `${messageObjectId}`,
      conversationId: new mongoose.Types.ObjectId(conversationObjectId),
      receiverId,
      receiverAvatarColor,
      receiverProfilePicture,
      receiverUsername,
      senderUsername: `${req.currentUser!.username}`,
      senderId: `${req.currentUser!.userId}`,
      senderAvatarColor: `${req.currentUser!.avatarColor}`,
      senderProfilePicture: `${sender.profilePicture}`,
      body,
      isRead,
      gifUrl,
      selectedImage: fileUrl,
      reaction: [],
      createdAt: new Date(),
      deleteForEveryone: false,
      deleteForMe: false
    };
    Add.prototype.emitSocketIOEvent(messageData);

    if (!isRead) {
      await Add.prototype.messageNotification({
        currentUser: req.currentUser!,
        message: body,
        receiverName: receiverUsername,
        receiverId,
        messageData
      });
    }

    await messageCache.addChatListToCache(`${req.currentUser!.userId}`, `${receiverId}`, `${conversationObjectId}`);
    await messageCache.addChatListToCache(`${receiverId}`, `${req.currentUser!.userId}`, `${conversationObjectId}`);
    await messageCache.addChatMessageToCache(`${conversationObjectId}`, messageData);
    chatQueue.addChatJob('addChatMessageToDB', messageData);

    res.status(HTTP_STATUS.OK).json({ message: 'Message added', conversationId: conversationObjectId });
  }

  // Open chat windows ({ userOne, userTwo } usernames) let a client see whether the other person has
  // the chat open. Only the two users of a pair are told, each about the pairs they are part of.
  @joiValidation(chatUsersSchema)
  public async addChatUsers(req: Request, res: Response): Promise<void> {
    const { pair, partnerId } = await Add.prototype.chatPair(req);
    // 403 across a block, like the rest of chat.
    await assertNotBlocked(`${req.currentUser!.userId}`, partnerId);
    const chatUsers: IChatUsers[] = await messageCache.addChatUsersToCache(pair);
    Add.prototype.emitChatUsers(req, 'add chat users', chatUsers, pair, partnerId, true);
    res.status(HTTP_STATUS.OK).json({ message: 'Users added' });
  }

  @joiValidation(chatUsersSchema)
  public async removeChatUsers(req: Request, res: Response): Promise<void> {
    const { pair, partnerId } = await Add.prototype.chatPair(req);
    const chatUsers: IChatUsers[] = await messageCache.removeChatUsersFromCache(pair);
    const partnerMaySee = !(await isBlockedBetween(`${req.currentUser!.userId}`, partnerId));
    Add.prototype.emitChatUsers(req, 'remove chat users', chatUsers, pair, partnerId, partnerMaySee);
    res.status(HTTP_STATUS.OK).json({ message: 'Users removed' });
  }

  // The pair from the body, which must include the current user, and the other user's id.
  private async chatPair(req: Request): Promise<{ pair: IChatUsers; partnerId: string }> {
    const pair: IChatUsers = { userOne: `${req.body.userOne}`, userTwo: `${req.body.userTwo}` };
    const me = `${req.currentUser!.username}`.toLowerCase();
    const [one, two] = [pair.userOne.toLowerCase(), pair.userTwo.toLowerCase()];
    if (one === two || (one !== me && two !== me)) {
      throw new BadRequestError('Invalid chat users');
    }
    const partnerId: string | null = await userService.getUserIdByUsername(one === me ? pair.userTwo : pair.userOne);
    if (!partnerId) {
      throw new NotFoundError('User not found');
    }
    return { pair, partnerId };
  }

  private emitChatUsers(
    req: Request,
    event: string,
    chatUsers: IChatUsers[],
    pair: IChatUsers,
    partnerId: string,
    toPartner: boolean
  ): void {
    const me = `${req.currentUser!.username}`.toLowerCase();
    const partner = (pair.userOne.toLowerCase() === me ? pair.userTwo : pair.userOne).toLowerCase();
    const pairsOf = (username: string): IChatUsers[] =>
      chatUsers.filter((item) => `${item.userOne}`.toLowerCase() === username || `${item.userTwo}`.toLowerCase() === username);
    socketIOChatObject.to(userRoom(`${req.currentUser!.userId}`)).emit(event, pairsOf(me));
    if (toPartner) {
      socketIOChatObject.to(userRoom(partnerId)).emit(event, pairsOf(partner));
    }
  }

  private emitSocketIOEvent(data: IMessageData): void {
    const rooms: string[] = chatRooms(`${data.senderId}`, `${data.receiverId}`);
    socketIOChatObject.to(rooms).emit('message received', data);
    socketIOChatObject.to(rooms).emit('chat list', data);
  }

  private async messageNotification({ currentUser, message, receiverName, receiverId }: IMessageNotification): Promise<void> {
    const cachedUser: IUserDocument | undefined =
      (await userCache.getUserFromCache(`${receiverId}`)) ?? (await userService.getUserById(`${receiverId}`));
    if (cachedUser?.notifications?.messages) {
      const templateParams: INotificationTemplate = {
        username: receiverName,
        message,
        header: `Message notification from ${currentUser.username}`
      };
      const template: string = notificationTemplate.notificationMessageTemplate(templateParams);
      emailQueue.addEmailJob('directMessageEmail', {
        receiverEmail: cachedUser.email!,
        template,
        subject: `You've received messages from ${currentUser.username}`
      });
    }
  }
}
