import { ObjectId } from 'mongodb';
import { Document } from 'mongoose';

export interface IReactionDocument extends Document<string | ObjectId> {
  _id: string | ObjectId;
  username: string;
  avataColor: string;
  type: string;
  countedType?: string;
  version?: number;
  postId: string;
  profilePicture: string;
  createdAt?: Date;
  userTo?: string | ObjectId;
  comment?: string;
}

export interface IReactions {
  like: number;
  love: number;
  happy: number;
  wow: number;
  sad: number;
  angry: number;
}

export interface IReactionJob {
  postId: string;
  username: string;
  // Not used by the workers any more: they read the user's current reaction from Mongo.
  previousReaction?: string;
  userTo?: string;
  userFrom?: string;
  type?: string;
  reactionObject?: IReactionDocument;
  /** Orders the changes of one user's reaction on a post (reaction.cache.ts). Missing in old jobs: 0. */
  version?: number;
}

export interface IQueryReaction {
  _id?: string | ObjectId;
  postId?: string | ObjectId;
}

export interface IReaction {
  senderName: string;
  type: string;
}
