import { IUserDocument } from '@user/interfaces/user.interface';

// What one user may see of another, and of themself (doc/12-privacy-and-blocking.md §12.4).
//
// The public view is an allowlist, so a field added to the user later stays private until it is added
// here. Left out: email, the block lists (whom someone blocked, and who blocked them), notification
// settings and the auth id.
export const PUBLIC_USER_FIELDS = [
  '_id',
  'uId',
  'username',
  'avatarColor',
  'profilePicture',
  'postsCount',
  'followersCount',
  'followingCount',
  'work',
  'school',
  'quote',
  'location',
  'social',
  'bgImageId',
  'bgImageVersion',
  'createdAt'
] as const;

export type IPublicUser = Partial<Pick<IUserDocument, (typeof PUBLIC_USER_FIELDS)[number]>>;

/** The user as anyone else sees them. */
export function publicUser(user: Partial<IUserDocument>): IPublicUser {
  const view: Record<string, unknown> = {};
  for (const field of PUBLIC_USER_FIELDS) {
    if (user[field] !== undefined) {
      view[field] = user[field];
    }
  }
  return view as IPublicUser;
}

/** The user as they see themself: everything but `blockedBy`, since a blocked user is not told. */
export function ownUser<T extends Partial<IUserDocument>>(user: T): Omit<T, 'blockedBy' | 'password'> {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { blockedBy, password, ...view } = user;
  return view;
}

/** `ownUser` when the viewer is the user, else `publicUser`. */
export function userViewFor(
  viewerId: string,
  user: Partial<IUserDocument>
): IPublicUser | Omit<Partial<IUserDocument>, 'blockedBy' | 'password'> {
  return `${user._id}` === `${viewerId}` ? ownUser(user) : publicUser(user);
}
