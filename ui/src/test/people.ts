import type { PublicUser } from '@/api/types';

/** Another user, "Ana", with the fields given. */
export function testPerson(fields: Partial<PublicUser> = {}): PublicUser {
  return {
    _id: '6064861bc25eaa5a5d2f9bf4',
    uId: '123456',
    username: 'Ana',
    avatarColor: '#38644b',
    profilePicture: '',
    postsCount: 1,
    followersCount: 0,
    followingCount: 2,
    work: '',
    school: '',
    quote: '',
    location: '',
    social: { facebook: '', instagram: '', twitter: '', youtube: '' },
    bgImageId: '',
    bgImageVersion: '',
    ...fields
  };
}
