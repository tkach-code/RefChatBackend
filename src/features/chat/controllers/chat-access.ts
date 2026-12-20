import { MessageCache } from '@service/redis/message.cache';
import { chatService } from '@service/db/chat.service';
import { ForbiddenError } from '@global/helpers/error-handler';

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
