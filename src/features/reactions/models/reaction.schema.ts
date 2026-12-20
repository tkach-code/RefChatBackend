import { IReactionDocument } from '@reaction/interfaces/reaction.interface';
import mongoose, { model, Model, Schema } from 'mongoose';

const reactionSchema: Schema = new Schema({
  postId: { type: mongoose.Schema.Types.ObjectId, ref: 'Post', index: true },
  type: { type: String, default: '' },
  // The type the post's reaction counters include for this reaction: '' until counted. Lets a
  // retried job tell whether it already changed the counters (see reaction.service.ts). No
  // default: reactions saved before this field existed don't have it, and their type is counted.
  countedType: { type: String },
  // The version of the last change applied (reaction.cache.ts): a job applies only a newer change.
  // A removal keeps the document with type '' as a marker, so an older add that runs later is skipped.
  version: { type: Number },
  username: { type: String, default: '' },
  avataColor: { type: String, default: '' },
  profilePicture: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
});

// One document per user and post: a job that applies an older change over a newer one would try to
// insert a second document, and this index refuses it (reaction.service.ts).
reactionSchema.index({ postId: 1, username: 1 }, { unique: true });

const ReactionModel: Model<IReactionDocument> = model<IReactionDocument>('Reaction', reactionSchema, 'Reaction');

export { ReactionModel };
