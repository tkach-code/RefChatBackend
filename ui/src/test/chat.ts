import type { ChatMessage } from '@/api/types';
import { testPerson } from './people';
import { testUser } from './render';

const ana = testPerson();

/** A message from Ana to the test user (Mira), sent a minute ago, with the fields given. */
export function testMessage(fields: Partial<ChatMessage> = {}): ChatMessage {
  return {
    _id: 'm1',
    conversationId: 'c1',
    senderId: ana._id,
    senderUsername: ana.username,
    senderAvatarColor: ana.avatarColor,
    senderProfilePicture: 'https://media.example/ana.png',
    receiverId: testUser._id,
    receiverUsername: testUser.username,
    receiverAvatarColor: testUser.avatarColor,
    receiverProfilePicture: 'https://media.example/mira.png',
    body: 'Hello Mira',
    gifUrl: '',
    selectedImage: '',
    isRead: false,
    reaction: [],
    createdAt: new Date(Date.now() - 60_000).toISOString(),
    deleteForMe: false,
    deleteForEveryone: false,
    ...fields
  };
}

/** A message from the test user to Ana. */
export function myMessage(fields: Partial<ChatMessage> = {}): ChatMessage {
  return testMessage({
    _id: 'm0',
    senderId: testUser._id,
    senderUsername: testUser.username,
    senderAvatarColor: testUser.avatarColor,
    senderProfilePicture: 'https://media.example/mira.png',
    receiverId: ana._id,
    receiverUsername: ana.username,
    receiverAvatarColor: ana.avatarColor,
    receiverProfilePicture: 'https://media.example/ana.png',
    body: 'Hi Ana',
    ...fields
  });
}
