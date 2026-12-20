// Who sees a post: everyone, the author's followers, or only the author (see visibility.ts).
// Kept free of imports so the post model and schemas can use it without a circular import.
export const POST_PRIVACY = ['Public', 'Followers', 'Private'] as const;
export type PostPrivacy = (typeof POST_PRIVACY)[number];
export const DEFAULT_PRIVACY: PostPrivacy = 'Public';
