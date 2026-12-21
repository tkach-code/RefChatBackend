// Query keys for people. A profile is found by name in steps (the API has no lookup by name):
// name -> id (search), id -> user (with uId), user -> notes.
export const userIdKey = (username: string) => ['userId', username.toLowerCase()] as const;
export const userKey = (userId: string) => ['user', userId] as const;
export const userPostsKey = (userId: string) => ['userPosts', userId] as const;
export const followersKey = (userId: string) => ['followers', userId] as const;
export const USER_IMAGES_KEY = ['userImages'] as const;
export const userImagesKey = (userId: string) => [...USER_IMAGES_KEY, userId] as const;
export const FOLLOWING_KEY = ['following'] as const;
export const ONLINE_KEY = ['online'] as const;
export const PEOPLE_KEY = ['people'] as const;
export const SUGGESTIONS_KEY = ['suggestions'] as const;

export function profilePath(username: string): string {
  return `/people/${encodeURIComponent(username)}`;
}
