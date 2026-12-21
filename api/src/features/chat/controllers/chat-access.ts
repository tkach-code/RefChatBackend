import { MessageCache } from '@service/redis/message.cache';
import { chatService } from '@service/db/chat.service';
import mongoose from 'mongoose';
import { ForbiddenError } from '@global/helpers/error-handler';
import { IMessageData } from '@chat/interfaces/chat.interface';
import { hiddenUserIds } from '@global/helpers/visibility';

const messageCache: MessageCache = new MessageCache();

// The current user must be one of the two people the request names.
export function assertChatParticipant(currentUserId: string, senderId: string, receiverId: string): void {
  if (currentUserId !== `${senderId}` && currentUserId !== `${receiverId}`) {
    throw new ForbiddenError('You are not part of this conversation');
  }
}

// The conversation must be in the current user's chat list (cache), or name them in Mongo.
export async function assertConversationMember(currentUserId: string, conversationId: string): Promise<void> {
  const isMember: boolean =
    (await messageCache.isConversationInChatList(currentUserId, conversationId)) ||
    (await chatService.isConversationMember(currentUserId, conversationId));
  if (!isMember) {
    throw new ForbiddenError('You are not part of this conversation');
  }
}

const BLOCKED_MESSAGE = 'You cannot message this user';

/** The other person of a conversation must not be in a block with the current user (either way). */
export async function assertNotBlocked(currentUserId: string, otherUserId: string): Promise<void> {
  if ((await hiddenUserIds(currentUserId)).has(`${otherUserId}`)) {
    throw new ForbiddenError(BLOCKED_MESSAGE);
  }
}

/** The current user's conversations, without those with users in a block with them. */
export async function conversationList(currentUserId: string): Promise<IMessageData[]> {
  const cached: IMessageData[] = await messageCache.getUserConversationList(currentUserId);
  const list: IMessageData[] = cached.length
    ? cached
    : await chatService.getUserConversationList(new mongoose.Types.ObjectId(currentUserId));
  const hidden: Set<string> = await hiddenUserIds(currentUserId);
  return hidden.size ? list.filter((item) => !hidden.has(otherParty(currentUserId, item))) : list;
}

/** As assertNotBlocked, for a conversation given by id. */
export async function assertConversationNotBlocked(currentUserId: string, conversationId: string): Promise<void> {
  const hidden: Set<string> = await hiddenUserIds(currentUserId);
  if (!hidden.size) {
    return;
  }
  const cached: IMessageData[] = await messageCache.getUserConversationList(currentUserId);
  const list: IMessageData[] = cached.length
    ? cached
    : await chatService.getUserConversationList(new mongoose.Types.ObjectId(currentUserId));
  const item: IMessageData | undefined = list.find((entry) => `${entry.conversationId}` === `${conversationId}`);
  if (item && hidden.has(otherParty(currentUserId, item))) {
    throw new ForbiddenError(BLOCKED_MESSAGE);
  }
}

const otherParty = (currentUserId: string, item: IMessageData): string =>
  `${item.senderId}` === `${currentUserId}` ? `${item.receiverId}` : `${item.senderId}`;
