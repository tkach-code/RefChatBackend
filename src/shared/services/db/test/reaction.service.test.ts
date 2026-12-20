/* eslint-disable @typescript-eslint/no-explicit-any */
import { reactionService } from '@service/db/reaction.service';
import { notificationService } from '@service/db/notification.service';
import { ReactionModel } from '@reaction/models/reaction.schema';
import { PostModel } from '@post/models/post.schema';
import { UserCache } from '@service/redis/user.cache';
import { emailQueue } from '@service/queues/email.queue';
import { PostNotSavedError } from '@global/helpers/wait-for-post';
import { IReactionJob } from '@reaction/interfaces/reaction.interface';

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
const REACTION_ID = '60263f14648fed5246e322cc';
const job: IReactionJob = {
  postId: POST_ID,
  username: 'Danny',
  userTo: '60263f14648fed5246e322aa',
  userFrom: '60263f14648fed5246e322bb',
  type: 'love',
  reactionObject: { _id: REACTION_ID, postId: POST_ID, type: 'love', username: 'Danny', avataColor: 'red', profilePicture: '' } as any,
  version: 5
};
// The change applies only over a document that holds no newer change.
const notNewer = (version: number) => ({
  postId: POST_ID,
  username: 'Danny',
  $or: [{ version: { $lte: version } }, { version: { $exists: false } }]
});
const duplicateKey = () => Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
const owner = { username: 'Manny', email: 'manny@me.com', notifications: { reactions: true } };

// findOneAndUpdate is called for the reaction upsert, the counter claim and the post $inc, in that order.
const mockFindOneAndUpdate = (claimed: unknown) => {
  jest
    .spyOn(ReactionModel, 'findOneAndUpdate')
    .mockReturnValueOnce(query({ _id: REACTION_ID, type: 'love' }))
    .mockReturnValueOnce(query(claimed));
};

describe('reactionService.addReactionDataToDB', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
    jest.spyOn(PostModel, 'exists').mockReturnValue(query({ _id: POST_ID }));
    jest.spyOn(ReactionModel, 'findOne').mockReturnValue(query(null));
    jest.spyOn(ReactionModel, 'updateOne').mockReturnValue(query({}));
    jest.spyOn(PostModel, 'findOneAndUpdate').mockReturnValue(query({ _id: POST_ID, post: 'text' }));
    jest.spyOn(PostModel, 'findById').mockReturnValue(query({ _id: POST_ID, post: 'text' }));
    jest.spyOn(UserCache.prototype, 'getUserFromCache').mockResolvedValue(owner as any);
    jest.spyOn(notificationService, 'insertNotificationOnce').mockResolvedValue({ inserted: true, notifications: [] });
  });

  it('should write nothing while the post is not saved', async () => {
    jest.spyOn(PostModel, 'exists').mockReturnValue(query(null));
    const upsert = jest.spyOn(ReactionModel, 'findOneAndUpdate');

    await expect(reactionService.addReactionDataToDB(job)).rejects.toBeInstanceOf(PostNotSavedError);
    expect(upsert).not.toHaveBeenCalled();
  });

  it('should count a new reaction once, when it claims countedType', async () => {
    mockFindOneAndUpdate({ _id: REACTION_ID, countedType: '' });

    await reactionService.addReactionDataToDB(job);

    expect(ReactionModel.findOneAndUpdate).toHaveBeenNthCalledWith(
      1,
      notNewer(5),
      {
        $set: expect.objectContaining({ type: 'love', version: 5 }),
        $setOnInsert: { _id: REACTION_ID, countedType: '' }
      },
      { upsert: true, returnDocument: 'after' }
    );
    expect(ReactionModel.findOneAndUpdate).toHaveBeenNthCalledWith(
      2,
      { _id: REACTION_ID, version: 5, countedType: { $ne: 'love' } },
      { $set: { countedType: 'love' } },
      expect.objectContaining({ returnDocument: 'before' })
    );
    expect(PostModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: POST_ID },
      { $inc: { 'reactions.love': 1 } },
      { returnDocument: 'after' }
    );
    expect(emailQueue.addEmailJob).toHaveBeenCalledTimes(1);
  });

  it('should move the count from the counted type when the reaction changes', async () => {
    mockFindOneAndUpdate({ _id: REACTION_ID, countedType: 'like' });

    await reactionService.addReactionDataToDB(job);

    expect(PostModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: POST_ID },
      { $inc: { 'reactions.like': -1, 'reactions.love': 1 } },
      { returnDocument: 'after' }
    );
  });

  it('should not change the counters or email again on a retry', async () => {
    mockFindOneAndUpdate(null);
    jest.spyOn(notificationService, 'insertNotificationOnce').mockResolvedValue({ inserted: false, notifications: [] });

    await reactionService.addReactionDataToDB(job);

    expect(PostModel.findOneAndUpdate).not.toHaveBeenCalled();
    expect(PostModel.findById).toHaveBeenCalledWith(POST_ID);
    expect(emailQueue.addEmailJob).not.toHaveBeenCalled();
  });

  it('should record the counted type of a reaction saved before countedType existed', async () => {
    jest.spyOn(ReactionModel, 'findOne').mockReturnValue(query({ _id: REACTION_ID, type: 'like' }));
    mockFindOneAndUpdate({ _id: REACTION_ID, countedType: 'like' });

    await reactionService.addReactionDataToDB(job);

    expect(ReactionModel.updateOne).toHaveBeenCalledWith(
      { _id: REACTION_ID, countedType: { $exists: false } },
      { $set: { countedType: 'like' } }
    );
  });

  it('should skip a change older than the stored one: no counters, no notification', async () => {
    // The unique (postId, username) index refuses the upsert, as a newer change is stored.
    jest.spyOn(ReactionModel, 'findOneAndUpdate').mockImplementation(() => {
      throw duplicateKey();
    });

    await reactionService.addReactionDataToDB(job);

    expect(ReactionModel.findOneAndUpdate).toHaveBeenCalledTimes(2);
    expect(PostModel.findOneAndUpdate).not.toHaveBeenCalled();
    expect(notificationService.insertNotificationOnce).not.toHaveBeenCalled();
  });

  it('should try once more when another job inserted the document first', async () => {
    jest
      .spyOn(ReactionModel, 'findOneAndUpdate')
      .mockImplementationOnce(() => {
        throw duplicateKey();
      })
      .mockReturnValueOnce(query({ _id: REACTION_ID, type: 'love' }))
      .mockReturnValueOnce(query({ _id: REACTION_ID, countedType: '' }));

    await reactionService.addReactionDataToDB(job);

    expect(PostModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: POST_ID },
      { $inc: { 'reactions.love': 1 } },
      { returnDocument: 'after' }
    );
  });
});

describe('reactionService.removeReactionDataFromDB', () => {
  const removal: IReactionJob = { postId: POST_ID, username: 'Danny', version: 9 };

  beforeEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
    jest.spyOn(PostModel, 'updateOne').mockReturnValue(query({}));
    jest.spyOn(ReactionModel, 'findOne').mockReturnValue(query(null));
    jest.spyOn(ReactionModel, 'updateOne').mockReturnValue(query({}));
  });

  it('should leave a marker with no type, then take off the counted type once', async () => {
    jest
      .spyOn(ReactionModel, 'findOneAndUpdate')
      .mockReturnValueOnce(query({ _id: REACTION_ID, type: '' }))
      .mockReturnValueOnce(query({ _id: REACTION_ID, countedType: 'like' }));

    await reactionService.removeReactionDataFromDB(removal);

    expect(ReactionModel.findOneAndUpdate).toHaveBeenNthCalledWith(
      1,
      notNewer(9),
      { $set: { type: '', version: 9 }, $setOnInsert: { countedType: '' } },
      { upsert: true, returnDocument: 'after' }
    );
    expect(ReactionModel.findOneAndUpdate).toHaveBeenNthCalledWith(
      2,
      { _id: REACTION_ID, version: 9, countedType: { $ne: '' } },
      { $set: { countedType: '' } },
      expect.objectContaining({ returnDocument: 'before' })
    );
    expect(PostModel.updateOne).toHaveBeenCalledWith({ _id: POST_ID }, { $inc: { 'reactions.like': -1 } });
  });

  it.each([
    ['a reaction never counted', { _id: REACTION_ID, countedType: '' }],
    ['a retry after the counters were changed', null]
  ])('should take off nothing for %s', async (_label, claimed) => {
    jest
      .spyOn(ReactionModel, 'findOneAndUpdate')
      .mockReturnValueOnce(query({ _id: REACTION_ID, type: '' }))
      .mockReturnValueOnce(query(claimed));

    await reactionService.removeReactionDataFromDB(removal);

    expect(PostModel.updateOne).not.toHaveBeenCalled();
  });

  it('should take off the type of a reaction saved before countedType existed', async () => {
    jest.spyOn(ReactionModel, 'findOne').mockReturnValue(query({ _id: REACTION_ID, type: 'love' }));
    jest
      .spyOn(ReactionModel, 'findOneAndUpdate')
      .mockReturnValueOnce(query({ _id: REACTION_ID, type: '' }))
      .mockReturnValueOnce(query({ _id: REACTION_ID, countedType: 'love' }));

    await reactionService.removeReactionDataFromDB(removal);

    expect(ReactionModel.updateOne).toHaveBeenCalledWith(
      { _id: REACTION_ID, countedType: { $exists: false } },
      { $set: { countedType: 'love' } }
    );
    expect(PostModel.updateOne).toHaveBeenCalledWith({ _id: POST_ID }, { $inc: { 'reactions.love': -1 } });
  });

  it('should skip a removal older than the stored change', async () => {
    jest.spyOn(ReactionModel, 'findOneAndUpdate').mockImplementation(() => {
      throw duplicateKey();
    });

    await reactionService.removeReactionDataFromDB(removal);

    expect(PostModel.updateOne).not.toHaveBeenCalled();
  });
});
