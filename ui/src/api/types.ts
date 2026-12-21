// Shapes of the API's responses, from the backend's interfaces (api/src/features/*/interfaces).

export interface NotificationSettings {
  messages: boolean;
  reactions: boolean;
  comments: boolean;
  follows: boolean;
}

export interface SocialLinks {
  facebook: string;
  instagram: string;
  twitter: string;
  youtube: string;
}

/** Another user as the API shows them (the public view). */
export interface PublicUser {
  _id: string;
  uId?: string;
  username: string;
  avatarColor: string;
  profilePicture: string;
  postsCount: number;
  followersCount: number;
  followingCount: number;
  work: string;
  school: string;
  quote: string;
  location: string;
  social: SocialLinks;
  bgImageId: string;
  bgImageVersion: string;
  createdAt?: string;
}

/** The current user's own profile. */
export interface OwnUser extends PublicUser {
  uId: string;
  email: string;
  blocked: string[];
  notifications: NotificationSettings;
}

export interface CurrentUserResponse {
  token: string;
  isUser: boolean;
  user: OwnUser;
}

export const REACTION_TYPES = ['like', 'love', 'happy', 'wow', 'sad', 'angry'] as const;
export type ReactionType = (typeof REACTION_TYPES)[number];
export type Reactions = Record<ReactionType, number>;

export type PostPrivacy = 'Public' | 'Followers' | 'Private';

/** A post (IPostDocument). Text fields are '' when unused. */
export interface Post {
  _id: string;
  userId: string;
  username: string;
  avatarColor: string;
  profilePicture: string;
  post: string;
  bgColor: string;
  feelings: string;
  privacy: PostPrivacy | string;
  gifUrl: string;
  imgId: string;
  imgVersion: string;
  videoId: string;
  videoVersion: string;
  commentsCount: number;
  reactions: Reactions;
  createdAt: string;
}
