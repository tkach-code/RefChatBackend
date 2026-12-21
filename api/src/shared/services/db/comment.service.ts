import { ICommentDocument, ICommentJob, ICommentNameList, IQueryComment } from '@comment/interfaces/comment.interface';
import { CommentsModel } from '@comment/models/comment.schema';
import { IPostDocument } from '@post/interfaces/post.interface';
import { PostModel } from '@post/models/post.schema';
import mongoose from 'mongoose';
import { omit } from 'lodash';
import { UserCache } from '@service/redis/user.cache';
import { userService } from '@service/db/user.service';
import { INotificationTemplate } from '@notification/interfaces/notification.interface';
import { notificationService } from '@service/db/notification.service';
import { PostNotSavedError } from '@global/helpers/wait-for-post';
import { socketIONotificationObject } from '@socket/notification';
import { userRoom } from '@socket/auth';
import { notificationTemplate } from '@service/emails/templates/notifications/notification-template';
import { emailQueue } from '@service/queues/email.queue';

const userCache: UserCache = new UserCache();

class CommentService {
  public async addCommentToDB(commentData: ICommentJob): Promise<void> {
    const { postId, userTo, userFrom, comment, username } = commentData;
    // The post's own job may not have run yet (queues are not ordered): write nothing until it has.
    if (!(await PostModel.exists({ _id: postId }))) {
      throw new PostNotSavedError(postId);
    }

    // Every step can run again when the job is retried: the comment is upserted by its id, and the
    // count is recomputed. Comments are only deleted with their post, so the count only grows and
    // $max keeps it right when two comment jobs for one post finish in either order.
    await CommentsModel.updateOne({ _id: comment._id }, { $setOnInsert: omit(comment, ['_id']) }, { upsert: true }).exec();
    const commentsCount: number = await CommentsModel.countDocuments({ postId }).exec();
    const [post, user] = await Promise.all([
      PostModel.findOneAndUpdate({ _id: postId }, { $max: { commentsCount } }, { returnDocument: 'after' }).lean<IPostDocument>().exec(),
      userCache.getUserFromCache(userTo).then((cached) => cached ?? userService.getUserById(userTo))
    ]);

    if (!post || !user?.notifications?.comments || userFrom === userTo) {
      return;
    }
    const { inserted, notifications } = await notificationService.insertNotificationOnce({
      userFrom,
      userTo,
      message: `${username} commented on your post.`,
      notificationType: 'comment',
      entityId: new mongoose.Types.ObjectId(postId),
      createdItemId: new mongoose.Types.ObjectId(`${comment._id}`),
      createdAt: new Date(),
      comment: comment.comment,
      post: post.post,
      imgId: post.imgId!,
      imgVersion: post.imgVersion!,
      gifUrl: post.gifUrl!,
      reaction: ''
    });
    // Emitting again on a retry is harmless (it sends the whole list); the email goes out once.
    socketIONotificationObject.to(userRoom(`${userTo}`)).emit('insert notification', notifications, { userTo });
    if (inserted) {
      const templateParams: INotificationTemplate = {
        username: user.username!,
        message: `${username} commented on your post.`,
        header: 'Comment Notification'
      };
      const template: string = notificationTemplate.notificationMessageTemplate(templateParams);
      emailQueue.addEmailJob('commentsEmail', { receiverEmail: user.email!, template, subject: 'Post notification' });
    }
  }

  public async getPostComments(query: IQueryComment, sort: Record<string, 1 | -1>): Promise<ICommentDocument[]> {
    const comments: ICommentDocument[] = await CommentsModel.aggregate([{ $match: query }, { $sort: sort }]);
    return comments;
  }

  public async getPostCommentNames(query: IQueryComment, sort: Record<string, 1 | -1>): Promise<ICommentNameList[]> {
    const commentsNamesList: ICommentNameList[] = await CommentsModel.aggregate([
      { $match: query },
      { $sort: sort },
      { $group: { _id: null, names: { $addToSet: '$username' }, count: { $sum: 1 } } },
      { $project: { _id: 0 } }
    ]);
    return commentsNamesList;
  }
}

export const commentService: CommentService = new CommentService();
