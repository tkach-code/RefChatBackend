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

/** A comment (ICommentDocument). Comments can't be edited or deleted. */
export interface Comment {
  _id: string;
  postId: string;
  username: string;
  avatarColor: string;
  profilePicture: string;
  comment: string;
  createdAt?: string;
}

/** A user's reaction to a post (IReactionDocument; the API spells avatarColor `avataColor` here). */
export interface Reaction {
  _id?: string;
  postId: string;
  type: ReactionType | '';
  username: string;
  avataColor?: string;
  profilePicture: string;
  createdAt?: string;
}

/** A user in search results (ISearchUser). */
export interface SearchUser {
  _id: string;
  username: string;
  avatarColor: string;
  profilePicture: string;
}

/** A user in a followers or following list (IFollowerData). */
export interface FollowUser {
  _id: string;
  uId?: string;
  username: string;
  avatarColor: string;
  profilePicture: string;
  followersCount: number;
  followingCount: number;
  postCount: number;
}

/** An uploaded image (IFileImageDocument): a post's image (imgId, postId) or a cover (bgImageId). */
export interface UserImage {
  _id: string;
  userId: string;
  imgId: string;
  imgVersion: string;
  bgImageId: string;
  bgImageVersion: string;
  postId?: string;
  createdAt?: string;
}

/** Any user shown in a list: enough for an avatar, a name and a link. */
export type PersonSummary = Pick<PublicUser, '_id' | 'username' | 'avatarColor' | 'profilePicture'> &
  Partial<Pick<PublicUser, 'followersCount' | 'postsCount' | 'uId'>>;

/** A reaction to a message: one per person (the API's IReaction). */
export interface MessageReaction {
  senderName: string;
  type: ReactionType;
}

/** A chat message (the API's IMessageData). The conversation list holds the last one of each conversation. */
export interface ChatMessage {
  _id: string;
  conversationId: string;
  senderId: string;
  senderUsername: string;
  senderAvatarColor: string;
  senderProfilePicture: string;
  receiverId: string;
  receiverUsername: string;
  receiverAvatarColor: string;
  receiverProfilePicture: string;
  body: string;
  gifUrl: string;
  /** The image's full URL (through the gateway's /media), or empty. */
  selectedImage: string;
  isRead: boolean;
  reaction: MessageReaction[];
  createdAt: string;
  /** Set by the author's "Delete for me": hidden from the author only (the API keeps no other record of who). */
  deleteForMe: boolean;
  deleteForEveryone: boolean;
}

/** An open chat window: userOne has the conversation with userTwo open (usernames). */
export interface ChatWindow {
  userOne: string;
  userTwo: string;
}

export type NotificationType = 'comment' | 'reactions' | 'follows';

/** A notification (the API's INotificationDocument as GET /notifications returns it). */
export interface AppNotification {
  _id: string;
  userTo: string;
  /** Who it is from; the list gives no id (follows: entityId is theirs). */
  userFrom: { username: string; avatarColor: string; profilePicture: string; uId?: string };
  /** The API's sentence, such as "ana commented on your post." */
  message: string;
  notificationType: NotificationType | string;
  /** The post (comment, reactions) or the follower (follows). */
  entityId: string;
  createdItemId: string;
  comment: string;
  reaction: string;
  /** The post's text. */
  post: string;
  imgId: string;
  imgVersion: string;
  gifUrl: string;
  read: boolean;
  createdAt: string;
}
