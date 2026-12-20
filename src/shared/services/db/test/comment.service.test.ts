/* eslint-disable @typescript-eslint/no-explicit-any */
import { commentService } from '@service/db/comment.service';
import { notificationService } from '@service/db/notification.service';
import { CommentsModel } from '@comment/models/comment.schema';
import { PostModel } from '@post/models/post.schema';
import { UserCache } from '@service/redis/user.cache';
import { emailQueue } from '@service/queues/email.queue';
import { PostNotSavedError } from '@global/helpers/wait-for-post';
import { ICommentJob } from '@comment/interfaces/comment.interface';

jest.mock('@service/queues/base.queue');
jest.mock('@service/queues/email.queue');
jest.mock('@service/redis/user.cache');
jest.mock('@socket/notification', () => ({ socketIONotificationObject: { to: jest.fn().mockReturnValue({ emit: jest.fn() }) } }));

// A Mongoose query stand-in: awaitable, with lean() and exec().
const query = (value: unknown): any => ({
  lean: () => query(value),
  exec: () => Promise.resolve(value),
  then: (f: any, r: any) => Promise.resolve(value).then(f, r)
});

const POST_ID = '60263f14648fed5246e322d9';
const job: ICommentJob = {
  postId: POST_ID,
  userTo: '60263f14648fed5246e322aa',
  userFrom: '60263f14648fed5246e322bb',
  username: 'Danny',
  comment: { _id: '60263f14648fed5246e322cc', postId: POST_ID, comment: 'hi', username: 'Danny' } as any
};
const owner = { username: 'Manny', email: 'manny@me.com', notifications: { comments: true } };

describe('commentService.addCommentToDB', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
    jest.spyOn(PostModel, 'exists').mockReturnValue(query({ _id: POST_ID }));
    jest.spyOn(CommentsModel, 'updateOne').mockReturnValue(query({ upsertedCount: 1 }));
    jest.spyOn(CommentsModel, 'countDocuments').mockReturnValue(query(3));
    jest.spyOn(PostModel, 'findOneAndUpdate').mockReturnValue(query({ _id: POST_ID, post: 'text' }));
    jest.spyOn(UserCache.prototype, 'getUserFromCache').mockResolvedValue(owner as any);
    jest.spyOn(notificationService, 'insertNotificationOnce').mockResolvedValue({ inserted: true, notifications: [] });
  });

  it('should write nothing while the post is not saved', async () => {
    jest.spyOn(PostModel, 'exists').mockReturnValue(query(null));

    await expect(commentService.addCommentToDB(job)).rejects.toBeInstanceOf(PostNotSavedError);
    expect(CommentsModel.updateOne).not.toHaveBeenCalled();
    expect(PostModel.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('should upsert the comment by id and set the count from the saved comments', async () => {
    await commentService.addCommentToDB(job);

    expect(CommentsModel.updateOne).toHaveBeenCalledWith(
      { _id: job.comment._id },
      { $setOnInsert: expect.not.objectContaining({ _id: expect.anything() }) },
      { upsert: true }
    );
    expect(PostModel.findOneAndUpdate).toHaveBeenCalledWith({ _id: POST_ID }, { $max: { commentsCount: 3 } }, { returnDocument: 'after' });
    expect(emailQueue.addEmailJob).toHaveBeenCalledTimes(1);
  });

  it('should not email again when a retry finds the notification saved', async () => {
    jest.spyOn(notificationService, 'insertNotificationOnce').mockResolvedValue({ inserted: false, notifications: [] });

    await commentService.addCommentToDB(job);

    expect(notificationService.insertNotificationOnce).toHaveBeenCalledWith(expect.objectContaining({ notificationType: 'comment' }));
    expect(emailQueue.addEmailJob).not.toHaveBeenCalled();
  });
});
