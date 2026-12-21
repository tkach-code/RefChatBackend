import { Helpers } from '@global/helpers/helpers';
import { IPostDocument } from '@post/interfaces/post.interface';
import { PostModel } from '@post/models/post.schema';
import { IQueryReaction, IReactionDocument, IReactionJob } from '@reaction/interfaces/reaction.interface';
import { ReactionModel } from '@reaction/models/reaction.schema';
import { UserCache } from '@service/redis/user.cache';
import { userService } from '@service/db/user.service';
import { omit } from 'lodash';
import mongoose, { UpdateQuery } from 'mongoose';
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
    const { postId, userTo, userFrom, username, type, reactionObject, version = 0 } = reactionData;
    // The post's own job may not have run yet (queues are not ordered): write nothing until it has.
    if (!(await PostModel.exists({ _id: postId }))) {
      throw new PostNotSavedError(postId);
    }

    // Every step can run again when the job is retried, and jobs for one reaction can run in any
    // order: a change is applied only over an older one (`version`). `countedType` records which type
    // the post's counters include, so the counters change only when it is switched.
    await this.recordLegacyCountedType(postId, username);
    const reaction = await this.applyChange(postId, username, version, {
      $set: { ...omit(reactionObject, ['_id', 'countedType', 'version']), version },
      $setOnInsert: { _id: reactionObject?._id, countedType: '' }
    });
    if (!reaction) {
      return; // A newer change of this reaction is already stored.
    }

    // Claim the counter change: only the run that switches countedType to `type` applies it, and only
    // while this change is still the latest.
    const claimed = await ReactionModel.findOneAndUpdate(
      { _id: reaction._id, version, countedType: { $ne: type } },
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
    const { postId, username, version = 0 } = reactionData;
    // The document stays as a marker with no type, so an older add that runs later is skipped.
    await this.recordLegacyCountedType(postId, username);
    const marker = await this.applyChange(postId, username, version, { $set: { type: '', version }, $setOnInsert: { countedType: '' } });
    if (!marker) {
      return; // A newer change of this reaction is already stored.
    }
    // Take off what the counters include, once: only the run that clears countedType applies it.
    const claimed = await ReactionModel.findOneAndUpdate(
      { _id: marker._id, version, countedType: { $ne: '' } },
      { $set: { countedType: '' } },
      { returnDocument: 'before', projection: { countedType: 1 } }
    )
      .lean()
      .exec();
    if (claimed?.countedType) {
      await PostModel.updateOne({ _id: postId }, { $inc: reactionIncrement(claimed.countedType) }).exec();
    }
  }

  /**
   * Writes the user's reaction document unless it already holds a newer change. Null when it does:
   * the unique (postId, username) index makes the upsert fail instead of adding a second document.
   * Two jobs inserting the first document at once: the loser tries once more against the winner's.
   */
  private async applyChange(postId: string, username: string, version: number, update: UpdateQuery<IReactionDocument>) {
    const notNewer = { postId, username, $or: [{ version: { $lte: version } }, { version: { $exists: false } }] };
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await ReactionModel.findOneAndUpdate(notNewer, update, { upsert: true, returnDocument: 'after' }).lean().exec();
      } catch (error) {
        if ((error as { code?: number })?.code !== 11000) {
          throw error;
        }
      }
    }
    return null;
  }

  // A reaction saved before countedType existed has its type counted: record that first.
  private async recordLegacyCountedType(postId: string, username: string): Promise<void> {
    const existing = await ReactionModel.findOne({ postId, username }, { type: 1, countedType: 1 }).lean().exec();
    if (existing && existing.countedType === undefined) {
      await ReactionModel.updateOne(
        { _id: existing._id, countedType: { $exists: false } },
        { $set: { countedType: existing.type } }
      ).exec();
    }
  }

  public async getPostReactions(query: IQueryReaction, sort: Record<string, 1 | -1>): Promise<[IReactionDocument[], number]> {
    // type '' is a removal marker, not a reaction.
    const reactions: IReactionDocument[] = await ReactionModel.aggregate([{ $match: { ...query, type: { $ne: '' } } }, { $sort: sort }]);
    return [reactions, reactions.length];
  }

  public async getSinglePostReactionByUsername(postId: string, username: string): Promise<[IReactionDocument, number] | []> {
    const reactions: IReactionDocument[] = await ReactionModel.aggregate([
      { $match: { postId: new mongoose.Types.ObjectId(postId), username: Helpers.firstLetterUppercase(username), type: { $ne: '' } } }
    ]);
    return reactions.length ? [reactions[0], 1] : [];
  }

  public async getReactionsByUsername(username: string): Promise<IReactionDocument[]> {
    const reactions: IReactionDocument[] = await ReactionModel.aggregate([
      { $match: { username: Helpers.firstLetterUppercase(username), type: { $ne: '' } } }
    ]);
    return reactions;
  }
}

export const reactionService: ReactionService = new ReactionService();
