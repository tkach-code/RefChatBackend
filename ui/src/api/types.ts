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
