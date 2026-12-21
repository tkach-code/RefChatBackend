import type { Post } from '@/api/types';

/** A text post by "Ana", with the fields given. */
export function testPost(fields: Partial<Post>): Post {
  return {
    _id: '6064861bc25eaa5a5d2f9c01',
    userId: '6064861bc25eaa5a5d2f9bf4',
    username: 'Ana',
    avatarColor: '#38644b',
    profilePicture: '',
    post: 'A small observation.',
    bgColor: '',
    feelings: '',
    privacy: 'Public',
    gifUrl: '',
    imgId: '',
    imgVersion: '',
    videoId: '',
    videoVersion: '',
    commentsCount: 0,
    reactions: { like: 0, love: 0, happy: 0, wow: 0, sad: 0, angry: 0 },
    createdAt: new Date().toISOString(),
    ...fields
  };
}
