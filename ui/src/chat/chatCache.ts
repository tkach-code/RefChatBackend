import type { ChatMessage, ChatWindow, PersonSummary } from '@/api/types';

/** The other person of a message, seen by `myId`. */
export function otherParty(message: ChatMessage, myId: string): PersonSummary {
  return `${message.senderId}` === `${myId}`
    ? {
        _id: `${message.receiverId}`,
        username: message.receiverUsername,
        avatarColor: message.receiverAvatarColor,
        profilePicture: message.receiverProfilePicture
      }
    : {
        _id: `${message.senderId}`,
        username: message.senderUsername,
        avatarColor: message.senderAvatarColor,
        profilePicture: message.senderProfilePicture
      };
}

export const isMine = (message: ChatMessage, myId: string) => `${message.senderId}` === `${myId}`;

/**
 * What `myId` sees of a message: its content, or that it was deleted. Delete for me is offered on one's
 * own messages only (the API records no one else), so it hides the message from its author alone.
 */
export function isDeletedFor(message: ChatMessage, myId: string): boolean {
  return message.deleteForEveryone || (message.deleteForMe && isMine(message, myId));
}

/** A message sent to `myId` that they haven't read. */
export const isUnreadBy = (message: ChatMessage, myId: string) =>
  `${message.receiverId}` === `${myId}` && !message.isRead && !message.deleteForEveryone;

/** Conversations whose last message is unread by `myId`. */
export const unreadCount = (conversations: ChatMessage[], myId: string) => conversations.filter((item) => isUnreadBy(item, myId)).length;

const time = (message: ChatMessage) => new Date(message.createdAt).getTime() || 0;

/** Newest conversation first. */
export const sortConversations = (list: ChatMessage[]) => [...list].sort((a, b) => time(b) - time(a));

/**
 * The conversation list after a `chat list` or `message received` event: the message becomes its
 * conversation's last one, unless it is an older one (a deleted or reacted-to message).
 */
export function upsertConversation(list: ChatMessage[], message: ChatMessage): ChatMessage[] {
  const index = list.findIndex((item) => `${item.conversationId}` === `${message.conversationId}`);
  if (index === -1) {
    return sortConversations([message, ...list]);
  }
  const current = list[index];
  if (current._id !== message._id && time(message) < time(current)) {
    return list;
  }
  return sortConversations(list.map((item, at) => (at === index ? message : item)));
}

/** The thread with a new or changed message: replaced by id, or added in time order. */
export function upsertMessage(list: ChatMessage[], message: ChatMessage): ChatMessage[] {
  if (list.some((item) => item._id === message._id)) {
    return list.map((item) => (item._id === message._id ? message : item));
  }
  const next = [...list, message];
  return next.sort((a, b) => time(a) - time(b));
}

/** The last of `myId`'s messages that the other person has read, shown with "Read". */
export function lastReadId(messages: ChatMessage[], myId: string): string | null {
  for (let at = messages.length - 1; at >= 0; at -= 1) {
    const message = messages[at];
    if (isMine(message, myId) && message.isRead && !isDeletedFor(message, myId)) {
      return message._id;
    }
  }
  return null;
}

export interface DayGroup {
  /** YYYY-MM-DD, local time. */
  day: string;
  messages: ChatMessage[];
}

const dayOf = (message: ChatMessage) => {
  const date = new Date(message.createdAt);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

/** The thread split by day (local time), in order. */
export function byDay(messages: ChatMessage[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const message of messages) {
    const day = dayOf(message);
    const last = groups[groups.length - 1];
    if (last?.day === day) {
      last.messages.push(message);
    } else {
      groups.push({ day, messages: [message] });
    }
  }
  return groups;
}

/** Whether `them` has their conversation with `me` open (usernames, compared without case). */
export function hasOpen(windows: ChatWindow[], them: string, me: string): boolean {
  const [a, b] = [them.toLowerCase(), me.toLowerCase()];
  return windows.some((item) => item.userOne.toLowerCase() === a && item.userTwo.toLowerCase() === b);
}

/** A short line for the conversation list. */
export function excerpt(message: ChatMessage, myId: string): string {
  if (isDeletedFor(message, myId)) {
    return 'Message deleted';
  }
  const text = message.body?.trim() || (message.selectedImage ? 'Photo' : message.gifUrl ? 'GIF' : '');
  return isMine(message, myId) ? `You: ${text}` : text;
}
