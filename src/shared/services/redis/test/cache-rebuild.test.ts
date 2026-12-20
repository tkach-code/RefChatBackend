/* eslint-disable @typescript-eslint/no-explicit-any */
import mongoose from 'mongoose';
import { redisClient } from '@service/redis/base.cache';
import { CACHE_COMPLETE_KEY, ensureCacheComplete, rebuildCacheFromMongo } from '@service/redis/cache-rebuild';
import { UserModel } from '@user/models/user.schema';
import { PostModel } from '@post/models/post.schema';
import { CommentsModel } from '@comment/models/comment.schema';
import { ReactionModel } from '@reaction/models/reaction.schema';
import { FollowerModel } from '@follower/models/follower.schema';
import { MessageModel } from '@chat/models/chat.schema';

// Commands sent in MULTI batches, as [command, ...args].
const sent: unknown[][] = [];
jest.mock('@service/redis/base.cache', () => {
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      sent.push([name, ...args]);
      return chain;
    };
  const chain: any = {
    ZADD: record('ZADD'),
    HSET: record('HSET'),
    SADD: record('SADD'),
    SET: record('SET'),
    LPUSH: record('LPUSH'),
    RPUSH: record('RPUSH'),
    exec: jest.fn(async () => [])
  };
  return {
    redisClient: {
      multi: () => chain,
      EXISTS: jest.fn(),
      SET: jest.fn(),
      EVAL: jest.fn(),
      UNLINK: jest.fn(async (keys: string[]) => keys.length),
      scanIterator: jest.fn(async function* () {
        yield [];
      })
    },
    BaseCache: class {}
  };
});

const redis = redisClient as any;
const cursorOf = (items: unknown[]) => ({
  async *[Symbol.asyncIterator]() {
    yield* items;
  }
});
// find().sort().lean().cursor() and aggregate().cursor()
const query = (items: unknown[]): any => ({ sort: () => query(items), lean: () => query(items), cursor: () => cursorOf(items) });

const USER = new mongoose.Types.ObjectId('6064861bc25eaa5a5d2f9b01');
const OTHER = new mongoose.Types.ObjectId('6064861bc25eaa5a5d2f9b02');
const POST = new mongoose.Types.ObjectId('6064861bc25eaa5a5d2f9c01');
const CONVERSATION = new mongoose.Types.ObjectId('6064861bc25eaa5a5d2f9d01');

function mongoHolds(data: {
  users?: unknown[];
  posts?: unknown[];
  comments?: unknown[];
  reactions?: unknown[];
  follows?: unknown[];
  messages?: unknown[];
}) {
  jest.spyOn(UserModel, 'aggregate').mockReturnValue(query(data.users ?? []));
  jest.spyOn(PostModel, 'find').mockReturnValue(query(data.posts ?? []));
  jest.spyOn(CommentsModel, 'find').mockReturnValue(query(data.comments ?? []));
  jest.spyOn(ReactionModel, 'find').mockReturnValue(query(data.reactions ?? []));
  jest.spyOn(FollowerModel, 'find').mockReturnValue(query(data.follows ?? []));
  jest.spyOn(MessageModel, 'find').mockReturnValue(query(data.messages ?? []));
}

describe('cache rebuild', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    sent.length = 0;
    redis.EXISTS.mockReset();
    redis.SET.mockReset();
    redis.EVAL.mockReset();
    mongoHolds({});
  });

  describe('ensureCacheComplete', () => {
    it('should do nothing when the cache is marked complete', async () => {
      redis.EXISTS.mockResolvedValue(1);
      await ensureCacheComplete();
      expect(redis.SET).not.toHaveBeenCalled();
    });

    it('should wait for queued jobs, clear the cache, rebuild it and mark it complete, holding the lock', async () => {
      redis.EXISTS.mockResolvedValue(0);
      redis.SET.mockResolvedValueOnce('OK').mockResolvedValue('OK');
      const pendingJobs = jest.fn().mockResolvedValue(0);

      await ensureCacheComplete({ pendingJobs });

      expect(redis.SET).toHaveBeenNthCalledWith(1, 'cache:rebuild:lock', expect.any(String), { NX: true, PX: expect.any(Number) });
      expect(pendingJobs).toHaveBeenCalled();
      expect(redis.scanIterator).toHaveBeenCalledWith({ MATCH: 'users:*', COUNT: 1000 });
      expect(redis.scanIterator).not.toHaveBeenCalledWith(expect.objectContaining({ MATCH: expect.stringMatching(/bullmq|presence/) }));
      expect(redis.SET).toHaveBeenLastCalledWith(CACHE_COMPLETE_KEY, expect.any(String));
      expect(redis.EVAL).toHaveBeenCalledWith(expect.any(String), {
        keys: ['cache:rebuild:lock'],
        arguments: [redis.SET.mock.calls[0][1]]
      });
    });

    it('should wait for another process that holds the lock, without rebuilding', async () => {
      // Not complete, lock taken; then the lock is held once more; then complete.
      redis.EXISTS.mockResolvedValueOnce(0).mockResolvedValueOnce(0).mockResolvedValueOnce(1).mockResolvedValue(1);
      redis.SET.mockResolvedValueOnce(null);

      await ensureCacheComplete();

      expect(UserModel.aggregate).not.toHaveBeenCalled();
      expect(redis.SET).toHaveBeenCalledTimes(1);
    });
  });

  describe('rebuildCacheFromMongo', () => {
    it('should write each kind of data in the format the cache classes use', async () => {
      const createdAt = new Date('2026-12-20T10:00:00Z');
      mongoHolds({
        users: [{ _id: USER, uId: '123', username: 'Ann', email: 'a@b.c', avatarColor: 'red', blocked: [OTHER], blockedBy: [], createdAt }],
        posts: [{ _id: POST, userId: USER, post: 'hi', privacy: 'Public', commentsCount: 1, reactions: { like: 1 }, createdAt }],
        comments: [{ _id: 'c1', postId: POST, username: 'Bob', avatarColor: 'blue', profilePicture: '', comment: 'yo', createdAt, __v: 0 }],
        reactions: [
          {
            _id: 'r1',
            postId: POST,
            type: 'like',
            avataColor: 'blue',
            username: 'Bob',
            profilePicture: '',
            countedType: 'like',
            version: 5
          }
        ],
        follows: [{ followerId: OTHER, followeeId: USER }],
        messages: [{ _id: 'm1', conversationId: CONVERSATION, senderId: USER, receiverId: OTHER, body: 'hey', reaction: [], createdAt }]
      });

      const counts = await rebuildCacheFromMongo();

      expect(counts).toEqual({ users: 1, posts: 1, comments: 1, reactions: 1, follows: 1, messages: 1 });
      expect(sent).toContainEqual(['ZADD', 'user', { score: 123, value: `${USER}` }]);
      expect(sent).toContainEqual([
        'HSET',
        `users:${USER}`,
        expect.objectContaining({ username: 'Ann', blocked: JSON.stringify([OTHER]), createdAt: `${createdAt}` })
      ]);
      expect(sent).toContainEqual(['SADD', 'users:inBlocks', `${USER}`]);
      expect(sent).toContainEqual(['ZADD', 'post', { score: createdAt.getTime(), value: `${POST}` }]);
      expect(sent).toContainEqual(['ZADD', 'userPosts:123', { score: createdAt.getTime(), value: `${POST}` }]);
      expect(sent).toContainEqual([
        'HSET',
        `posts:${POST}`,
        expect.objectContaining({ uId: '123', commentsCount: '1', reactions: '{"like":1}' })
      ]);
      expect(sent).toContainEqual(['SET', 'post:feed:createdAt', expect.any(String)]);
      // Only the fields the controllers cache: no __v, countedType or version.
      const comment = sent.find(([name, key]) => name === 'LPUSH' && key === `comments:${POST}`)!;
      expect(Object.keys(JSON.parse(comment[2] as string))).toEqual([
        '_id',
        'postId',
        'username',
        'avatarColor',
        'profilePicture',
        'comment',
        'createdAt'
      ]);
      const reaction = sent.find(([name, key]) => name === 'LPUSH' && key === `reactions:${POST}`)!;
      expect(JSON.parse(reaction[2] as string)).toEqual({
        _id: 'r1',
        postId: `${POST}`,
        type: 'like',
        avataColor: 'blue',
        username: 'Bob',
        profilePicture: ''
      });
      expect(sent).toContainEqual(['LPUSH', `followers:${USER}`, `${OTHER}`]);
      expect(sent).toContainEqual(['LPUSH', `following:${OTHER}`, `${USER}`]);
      expect(sent).toContainEqual([
        'RPUSH',
        `chatList:${USER}`,
        JSON.stringify({ receiverId: `${OTHER}`, conversationId: `${CONVERSATION}` })
      ]);
      expect(sent).toContainEqual([
        'RPUSH',
        `chatList:${OTHER}`,
        JSON.stringify({ receiverId: `${USER}`, conversationId: `${CONVERSATION}` })
      ]);
      expect(sent.filter(([name, key]) => name === 'RPUSH' && key === `messages:${CONVERSATION}`)).toHaveLength(1);
    });

    it('should leave out removed reactions and posts whose author is gone', async () => {
      mongoHolds({ posts: [{ _id: POST, userId: OTHER, createdAt: new Date() }] });

      expect((await rebuildCacheFromMongo()).posts).toBe(0);
      expect(ReactionModel.find).toHaveBeenCalledWith({ type: { $ne: '' } });
    });
  });
});
