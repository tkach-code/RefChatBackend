import { Helpers } from '@global/helpers/helpers';
import { IPostDocument } from '@post/interfaces/post.interface';
import { PostModel } from '@post/models/post.schema';
import { IQueryReaction, IReactionDocument, IReactionJob } from '@reaction/interfaces/reaction.interface';
import { ReactionModel } from '@reaction/models/reaction.schema';
import { UserCache } from '@service/redis/user.cache';
import { userService } from '@service/db/user.service';
import { omit } from 'lodash';
import mongoose from 'mongoose';
import { INotificationTemplate } from '@notification/interfaces/notification.interface';
import { notificationService } from '@service/db/notification.service';
import { PostNotSavedError } from '@global/helpers/wait-for-post';
import { socketIONotificationObject } from '@socket/notification';
import { userRoom } from '@socket/auth';
import { notificationTemplate } from '@service/emails/templates/notifications/notification-template';
import { emailQueue } from '@service/queues/email.queue';
import { reactionIncrement } from '@global/helpers/reaction-counts';

const userCache: UserCache = new UserCache();

class ReactionService {
  public async addReactionDataToDB(reactionData: IReactionJob): Promise<void> {
    const { postId, userTo, userFrom, username, type, reactionObject } = reactionData;
    // The post's own job may not have run yet (queues are not ordered): write nothing until it has.
    if (!(await PostModel.exists({ _id: postId }))) {
      throw new PostNotSavedError(postId);
    }

    // Every step can run again when the job is retried. `countedType` records which type the
    // post's counters include for this reaction, so the counters change only when it is switched.
    // A reaction saved before that field existed has its type counted: record that first.
    const existing = await ReactionModel.findOne({ postId, username }, { type: 1, countedType: 1 }).lean().exec();
    if (existing && existing.countedType === undefined) {
      await ReactionModel.updateOne(
        { _id: existing._id, countedType: { $exists: false } },
        { $set: { countedType: existing.type } }
      ).exec();
    }
    const reaction = await ReactionModel.findOneAndUpdate(
      { postId, username },
      { $set: omit(reactionObject, ['_id', 'countedType']), $setOnInsert: { _id: reactionObject?._id, countedType: '' } },
      { upsert: true, returnDocument: 'after' }
    )
      .lean()
      .exec();

    // Claim the counter change: only the run that switches countedType to `type` applies it.
    const claimed = await ReactionModel.findOneAndUpdate(
      { _id: reaction._id, countedType: { $ne: type } },
      { $set: { countedType: type } },
      { returnDocument: 'before', projection: { countedType: 1 } }
    )
      .lean()
      .exec();
    const [user, post] = await Promise.all([
      userCache.getUserFromCache(`${userTo}`).then((cached) => cached ?? userService.getUserById(`${userTo}`)),
      claimed
        ? PostModel.findOneAndUpdate({ _id: postId }, { $inc: reactionIncrement(claimed.countedType, type) }, { returnDocument: 'after' })
            .lean<IPostDocument>()
            .exec()
        : PostModel.findById(postId).lean<IPostDocument>().exec()
    ]);

    if (!post || !user?.notifications?.reactions || userTo === userFrom) {
      return;
    }
    const { inserted, notifications } = await notificationService.insertNotificationOnce({
      userFrom: userFrom as string,
      userTo: userTo as string,
      message: `${username} reacted to your post.`,
      notificationType: 'reactions',
      entityId: new mongoose.Types.ObjectId(postId),
      createdItemId: new mongoose.Types.ObjectId(`${reaction._id}`),
      createdAt: new Date(),
      comment: '',
      post: post.post,
      imgId: post.imgId!,
      imgVersion: post.imgVersion!,
      gifUrl: post.gifUrl!,
      reaction: type!
    });
    // Emitting again on a retry is harmless (it sends the whole list); the email goes out once.
    socketIONotificationObject.to(userRoom(`${userTo}`)).emit('insert notification', notifications, { userTo });
    if (inserted) {
      const templateParams: INotificationTemplate = {
        username: user.username!,
        message: `${username} reacted to your post.`,
        header: 'Post Reaction Notification'
      };
      const template: string = notificationTemplate.notificationMessageTemplate(templateParams);
      emailQueue.addEmailJob('reactionsEmail', {
        receiverEmail: user.email!,
        template,
        subject: 'Post reaction notification'
      });
    }
  }

  public async removeReactionDataFromDB(reactionData: IReactionJob): Promise<void> {
    const { postId, username } = reactionData;
    const removed = await ReactionModel.findOneAndDelete({ postId, username }).lean().exec();
    if (removed) {
      // Take off what the counters include: countedType, or the type for a reaction saved before
      // countedType existed. '' means it was never counted.
      await PostModel.updateOne({ _id: postId }, { $inc: reactionIncrement(removed.countedType ?? removed.type) }).exec();
    }
  }

  public async getPostReactions(query: IQueryReaction, sort: Record<string, 1 | -1>): Promise<[IReactionDocument[], number]> {
    const reactions: IReactionDocument[] = await ReactionModel.aggregate([{ $match: query }, { $sort: sort }]);
    return [reactions, reactions.length];
  }

  public async getSinglePostReactionByUsername(postId: string, username: string): Promise<[IReactionDocument, number] | []> {
    const reactions: IReactionDocument[] = await ReactionModel.aggregate([
      { $match: { postId: new mongoose.Types.ObjectId(postId), username: Helpers.firstLetterUppercase(username) } }
    ]);
    return reactions.length ? [reactions[0], 1] : [];
  }

  public async getReactionsByUsername(username: string): Promise<IReactionDocument[]> {
    const reactions: IReactionDocument[] = await ReactionModel.aggregate([
      { $match: { username: Helpers.firstLetterUppercase(username) } }
    ]);
    return reactions;
  }
}

export const reactionService: ReactionService = new ReactionService();
