import { api, request, upload } from './client';
import type { ChatMessage, PersonSummary } from './types';

const id = encodeURIComponent;

/** The last message of each of the current user's conversations (people across a block left out). */
export async function fetchConversations(signal?: AbortSignal): Promise<ChatMessage[]> {
  const response = await api.get<{ list: ChatMessage[] }>('/chat/message/conversation-list', signal);
  return (response.list ?? []).filter(Boolean);
}

/** The messages with one person, oldest first; 403 across a block. */
export async function fetchMessages(userId: string, signal?: AbortSignal): Promise<ChatMessage[]> {
  const response = await api.get<{ messages: ChatMessage[] }>(`/chat/message/user/${id(userId)}`, signal);
  return response.messages ?? [];
}

export interface MessageInput {
  /** Empty for the first message: the API starts a conversation and returns its id. */
  conversationId: string;
  receiver: Pick<PersonSummary, '_id' | 'username' | 'avatarColor' | 'profilePicture'>;
  body: string;
  /** A data URL. */
  image?: string;
  /** The receiver has this conversation open: the message is read at once and no email is sent. */
  isRead: boolean;
}

/** Sends a message; one with an image reports its upload progress (0 to 1). */
export async function sendMessage(input: MessageInput, onProgress?: (sent: number) => void): Promise<{ conversationId: string }> {
  const body = {
    conversationId: input.conversationId || '',
    receiverId: `${input.receiver._id}`,
    receiverUsername: input.receiver.username,
    receiverAvatarColor: input.receiver.avatarColor,
    // Required non-empty by the API; every account has a picture (sign-up draws one).
    receiverProfilePicture: input.receiver.profilePicture,
    body: input.body,
    gifUrl: '',
    selectedImage: input.image ?? '',
    isRead: input.isRead
  };
  const response = input.image
    ? await upload<{ conversationId: string }>('POST', '/chat/message', body, onProgress)
    : await api.post<{ conversationId: string }>('/chat/message', body);
  return { conversationId: `${response.conversationId}` };
}

/** Marks what `senderId` sent to `receiverId` (the current user) as read. */
export function markRead(senderId: string, receiverId: string): Promise<unknown> {
  return api.put('/chat/message/mark-as-read', { senderId, receiverId });
}

/** Adds the current user's reaction to a message, replacing theirs, or takes it back. */
export function reactToMessage(
  message: Pick<ChatMessage, '_id' | 'conversationId'>,
  reaction: string,
  type: 'add' | 'remove'
): Promise<unknown> {
  return api.put('/chat/message/reaction', { conversationId: `${message.conversationId}`, messageId: message._id, reaction, type });
}

export type DeleteType = 'deleteForMe' | 'deleteForEveryone';

export function deleteMessage(message: Pick<ChatMessage, '_id' | 'senderId' | 'receiverId'>, type: DeleteType): Promise<unknown> {
  return api.delete(`/chat/message/mark-as-deleted/${id(message._id)}/${id(message.senderId)}/${id(message.receiverId)}/${type}`);
}

/**
 * Registers the conversation of `me` with `them` as open, or closes it (`keepalive` lets the request
 * outlive a closing page).
 */
export function setChatOpen(me: string, them: string, open: boolean, keepalive = false): Promise<unknown> {
  const path = open ? '/chat/message/add-chat-users' : '/chat/message/remove-chat-users';
  return request('POST', path, { body: { userOne: me, userTwo: them }, keepalive });
}
