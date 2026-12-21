import { expect } from '@playwright/test';
import type { TestUser } from './users';

/** Sends a message through the API (port 3013), starting a conversation. */
export async function sendMessage(from: TestUser, to: TestUser, body: string): Promise<void> {
  const response = await from.api.post('chat/message', {
    data: {
      conversationId: '',
      receiverId: to.user._id,
      receiverUsername: to.user.username,
      receiverAvatarColor: to.user.avatarColor,
      receiverProfilePicture: to.user.profilePicture,
      body,
      gifUrl: '',
      selectedImage: '',
      isRead: false
    }
  });
  expect(response.status(), await response.text()).toBe(200);
}
