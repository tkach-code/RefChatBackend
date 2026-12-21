import type { AppNotification } from '@/api/types';
import { testUser } from './render';

/** A notification for the test user (Mira): Ana commented on her note, a minute ago. */
export function testNotification(fields: Partial<AppNotification> = {}): AppNotification {
  return {
    _id: 'n1',
    userTo: testUser._id,
    userFrom: { username: 'Ana', avatarColor: '#38644b', profilePicture: '', uId: '123456' },
    message: 'Ana commented on your post.',
    notificationType: 'comment',
    entityId: 'p1',
    createdItemId: 'c1',
    comment: 'Lovely light',
    reaction: '',
    post: 'Morning walk by the river',
    imgId: '',
    imgVersion: '',
    gifUrl: '',
    read: false,
    createdAt: new Date(Date.now() - 60_000).toISOString(),
    ...fields
  };
}
