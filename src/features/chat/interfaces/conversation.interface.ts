import mongoose, { Document } from 'mongoose';

export interface IConversationDocument extends Document<mongoose.Types.ObjectId> {
  _id: mongoose.Types.ObjectId;
  senderId: mongoose.Types.ObjectId;
  receiverId: mongoose.Types.ObjectId;
}
