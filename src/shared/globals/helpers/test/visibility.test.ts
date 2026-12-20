/* eslint-disable @typescript-eslint/no-explicit-any */
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { redisClient } from '@service/redis/base.cache';
import { followerService } from '@service/db/follower.service';
import { UserModel } from '@user/models/user.schema';
import { PostModel } from '@post/models/post.schema';
import {
  audienceWithout,
  canSeePost,
  emitOutsideAudience,
  emitToAudience,
  getPostAccess,
  getPostsAccess,
  getViewer,
  hiddenUserIds,
  IViewer,
  onlineViewersInBlocks,
  postAudience,
  withoutHiddenUsernames,
  withVisibleCounts
} from '@global/helpers/visibility';
import { CommentsModel } from '@comment/models/comment.schema';
import { ReactionModel } from '@reaction/models/reaction.schema';
import { IPostDocument } from '@post/interfaces/post.interface';
import { PresenceCache } from '@service/redis/presence.cache';
import { FollowerCache } from '@service/redis/follower.cache';

jest.mock('@service/queues/base.queue');
jest.mock('@service/redis/base.cache', () => ({
  redisClient: { HMGET: jest.fn(), LRANGE: jest.fn(), HGET: jest.fn(), multi: jest.fn() },
  BaseCache: class {}
}));

const ME = '6064861bc25eaa5a5d2f9b01';
const AUTHOR = '6064861bc25eaa5a5d2f9b02';
const BLOCKED = '6064861bc25eaa5a5d2f9b03';
const FOLLOWER = '6064861bc25eaa5a5d2f9b04';

const redis = redisClient as unknown as { HMGET: jest.Mock; LRANGE: jest.Mock; HGET: jest.Mock; multi: jest.Mock };
// A Mongoose query stand-in: .lean().exec() resolves to value.
const query = (value: unknown): any => ({ lean: () => ({ exec: async () => value }) });

const viewer = (fields: Partial<IViewer> = {}): IViewer => ({
  userId: ME,
  following: new Set(),
  hidden: new Set(),
  hiddenUsernames: new Set(),
  ...fields
});

// Redis answers per key, for HMGET users:<id> / posts:<id>, LRANGE following|followers:<id>, HGET username.
function redisData(data: {
  users?: Record<string, { blocked?: string[]; blockedBy?: string[]; username?: string }>;
  lists?: Record<string, string[]>;
}): void {
  redis.HMGET.mockImplementation(async (key: string) => {
    const user = data.users?.[key.replace('users:', '')];
    return user ? [JSON.stringify(user.blocked ?? []), JSON.stringify(user.blockedBy ?? [])] : [null, null];
  });
  redis.LRANGE.mockImplementation(async (key: string) => data.lists?.[key] ?? []);
  redis.HGET.mockImplementation(async (key: string) => data.users?.[key.replace('users:', '')]?.username ?? null);
}

describe('visibility', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  describe('canSeePost', () => {
    it.each([
      ['Public', {}, true],
      ['Followers', { following: new Set([AUTHOR]) }, true],
      ['Followers', {}, false],
      ['Private', { following: new Set([AUTHOR]) }, false],
      ['', {}, false],
      ['Friends', {}, false],
      ['Public', { hidden: new Set([AUTHOR]) }, false]
    ])('privacy %p with %p → %p', (privacy, fields, expected) => {
      expect(canSeePost(viewer(fields as Partial<IViewer>), { userId: AUTHOR, privacy: `${privacy}` })).toBe(expected);
    });

    it('should always show the author their own post', () => {
      expect(canSeePost(viewer(), { userId: ME, privacy: 'Private' })).toBe(true);
    });
  });

  it('withoutHiddenUsernames should drop items by hidden users', () => {
    const items = [{ username: 'Ann' }, { username: 'Bob' }];
    expect(withoutHiddenUsernames(viewer({ hiddenUsernames: new Set(['Bob']) }), items)).toEqual([{ username: 'Ann' }]);
    expect(withoutHiddenUsernames(viewer(), items)).toBe(items);
  });

  describe('hiddenUserIds', () => {
    it('should join both block lists of the cached user', async () => {
      redisData({ users: { [ME]: { blocked: [BLOCKED], blockedBy: [AUTHOR] } } });
      expect(await hiddenUserIds(ME)).toEqual(new Set([BLOCKED, AUTHOR]));
    });

    it('should read Mongo when the user is not cached', async () => {
      redisData({});
      jest.spyOn(UserModel, 'findById').mockReturnValue(query({ blocked: [BLOCKED], blockedBy: [] }));
      expect(await hiddenUserIds(ME)).toEqual(new Set([BLOCKED]));
    });
  });

  describe('getViewer', () => {
    it('should collect follows, blocks and the blocked usernames', async () => {
      redisData({ users: { [ME]: { blocked: [BLOCKED] }, [BLOCKED]: { username: 'Blocked' } }, lists: { [`following:${ME}`]: [AUTHOR] } });
      expect(await getViewer(ME)).toEqual(
        viewer({ following: new Set([AUTHOR]), hidden: new Set([BLOCKED]), hiddenUsernames: new Set(['Blocked']) })
      );
    });

    it('should read the follows from Mongo when the list is not cached', async () => {
      redisData({ users: { [ME]: {} } });
      jest.spyOn(followerService, 'getFolloweesIds').mockResolvedValue([AUTHOR]);
      expect((await getViewer(ME)).following).toEqual(new Set([AUTHOR]));
    });
  });

  describe('getPostAccess', () => {
    it('should read the cached post, then Mongo', async () => {
      redis.HMGET.mockResolvedValueOnce([AUTHOR, 'Followers']);
      expect(await getPostAccess('6064861bc25eaa5a5d2f9b10')).toEqual({ userId: AUTHOR, privacy: 'Followers' });

      redis.HMGET.mockResolvedValueOnce([null, null]);
      jest.spyOn(PostModel, 'findById').mockReturnValue(query({ userId: AUTHOR, privacy: 'Private' }));
      expect(await getPostAccess('6064861bc25eaa5a5d2f9b10')).toEqual({ userId: AUTHOR, privacy: 'Private' });
    });

    it('should return null for an invalid id or a missing post', async () => {
      expect(await getPostAccess('nope')).toBeNull();
      redis.HMGET.mockResolvedValueOnce([null, null]);
      jest.spyOn(PostModel, 'findById').mockReturnValue(query(null));
      expect(await getPostAccess('6064861bc25eaa5a5d2f9b10')).toBeNull();
    });
  });

  describe('getPostsAccess', () => {
    it('should read the cached posts, then Mongo for the others only', async () => {
      const CACHED = '6064861bc25eaa5a5d2f9b10';
      const STORED = '6064861bc25eaa5a5d2f9b11';
      const GONE = '6064861bc25eaa5a5d2f9b12';
      const chain = {
        HMGET: jest.fn(),
        exec: jest.fn().mockResolvedValue([
          [AUTHOR, 'Private'],
          [null, null],
          [null, null]
        ])
      };
      chain.HMGET.mockReturnValue(chain);
      redis.multi.mockReturnValue(chain);
      const find = jest.spyOn(PostModel, 'find').mockReturnValue(query([{ _id: STORED, userId: AUTHOR, privacy: 'Public' }]));

      const access = await getPostsAccess([CACHED, STORED, GONE, 'nope']);

      expect(find).toHaveBeenCalledWith({ _id: { $in: [STORED, GONE] } }, { userId: 1, privacy: 1 });
      expect(access).toEqual(
        new Map([
          [CACHED, { userId: AUTHOR, privacy: 'Private' }],
          [STORED, { userId: AUTHOR, privacy: 'Public' }]
        ])
      );
    });
  });

  describe('postAudience', () => {
    beforeEach(() => {
      redisData({ users: { [AUTHOR]: { blockedBy: [BLOCKED] } }, lists: { [`followers:${AUTHOR}`]: [FOLLOWER, BLOCKED] } });
    });

    it('Public: everyone but the users in a block with the author', async () => {
      expect(await postAudience({ userId: AUTHOR, privacy: 'Public' })).toEqual({ allExcept: [BLOCKED] });
    });

    it('Followers: the author and the followers not in a block with them', async () => {
      expect(await postAudience({ userId: AUTHOR, privacy: 'Followers' })).toEqual({ only: [AUTHOR, FOLLOWER] });
    });

    it('Private: the author', async () => {
      expect(await postAudience({ userId: AUTHOR, privacy: 'Private' })).toEqual({ only: [AUTHOR] });
    });
  });

  describe('narrowing an audience', () => {
    it('should take users out of either kind of audience', () => {
      expect(audienceWithout({ only: [ME, AUTHOR] }, [AUTHOR])).toEqual({ only: [ME] });
      expect(audienceWithout({ allExcept: [BLOCKED] }, [ME, BLOCKED])).toEqual({ allExcept: [BLOCKED, ME] });
    });

    it('should find the online audience members who are or were in a block', async () => {
      jest.spyOn(PresenceCache.prototype, 'getOnlineUsers').mockResolvedValue([ME, AUTHOR, BLOCKED]);
      const inBlocks = jest.spyOn(FollowerCache.prototype, 'usersInBlocks').mockResolvedValue([ME]);

      expect(await onlineViewersInBlocks({ allExcept: [BLOCKED] })).toEqual([ME]);
      expect(inBlocks).toHaveBeenCalledWith([ME, AUTHOR]);
      await onlineViewersInBlocks({ only: [AUTHOR, FOLLOWER] });
      expect(inBlocks).toHaveBeenLastCalledWith([AUTHOR]);
    });
  });

  describe('emitting to an audience', () => {
    const fakeIo = () => {
      const emit = jest.fn();
      const io = { emit, to: jest.fn(() => ({ emit })), except: jest.fn(() => ({ emit })) };
      return { io: io as unknown as Server, raw: io, emit };
    };

    it('should send to the listed users rooms only', () => {
      const { io, raw, emit } = fakeIo();
      emitToAudience(io, { only: [AUTHOR, FOLLOWER] }, 'add post', 'data');
      expect(raw.to).toHaveBeenCalledWith([`user:${AUTHOR}`, `user:${FOLLOWER}`]);
      expect(emit).toHaveBeenCalledWith('add post', 'data');
    });

    it('should never broadcast for an empty list', () => {
      const { io, emit } = fakeIo();
      emitToAudience(io, { only: [] }, 'add post', 'data');
      expect(emit).not.toHaveBeenCalled();
    });

    it('should send to everyone except the excluded rooms', () => {
      const { io, raw, emit } = fakeIo();
      emitToAudience(io, { allExcept: [BLOCKED] }, 'add post', 'data');
      expect(raw.except).toHaveBeenCalledWith([`user:${BLOCKED}`]);
      emitToAudience(io, { allExcept: [] }, 'add post', 'data');
      expect(raw.emit).toHaveBeenCalledWith('add post', 'data');
      expect(emit).toHaveBeenCalledTimes(2);
    });

    it('should send the complement with emitOutsideAudience', () => {
      const { io, raw, emit } = fakeIo();
      emitOutsideAudience(io, { only: [AUTHOR] }, 'delete post', 'id');
      expect(raw.except).toHaveBeenCalledWith([`user:${AUTHOR}`]);
      emitOutsideAudience(io, { allExcept: [BLOCKED] }, 'delete post', 'id');
      expect(raw.to).toHaveBeenCalledWith([`user:${BLOCKED}`]);
      emitOutsideAudience(io, { allExcept: [] }, 'delete post', 'id');
      expect(emit).toHaveBeenCalledTimes(2);
    });
  });

  describe('withVisibleCounts', () => {
    const POST_A = '6064861bc25eaa5a5d2f9ba1';
    const POST_B = '6064861bc25eaa5a5d2f9ba2';
    const reactions = { like: 2, love: 1, happy: 0, wow: 0, sad: 0, angry: 0 };
    const post = (id: string): IPostDocument => ({ _id: id, commentsCount: 3, reactions: { ...reactions } }) as unknown as IPostDocument;
    const oid = (id: string) => new mongoose.Types.ObjectId(id);

    it('should not query when the viewer hides nobody', async () => {
      const comments = jest.spyOn(CommentsModel, 'aggregate');
      const posts = [post(POST_A)];
      expect(await withVisibleCounts(viewer(), posts)).toBe(posts);
      expect(comments).not.toHaveBeenCalled();
    });

    it('should leave out the comments and counted reactions of hidden users', async () => {
      const comments = jest.spyOn(CommentsModel, 'aggregate').mockResolvedValue([{ _id: oid(POST_A), count: 2 }] as any);
      const reactionRows = [
        { _id: { postId: oid(POST_A), type: 'like' }, count: 1 },
        { _id: { postId: oid(POST_A), type: 'love' }, count: 3 },
        // Saved but not yet counted by its job: the counters do not include it.
        { _id: { postId: oid(POST_B), type: '' }, count: 1 }
      ];
      jest.spyOn(ReactionModel, 'aggregate').mockResolvedValue(reactionRows as any);
      const original = [post(POST_A), post(POST_B)];

      const [a, b] = await withVisibleCounts(viewer({ hiddenUsernames: new Set(['Blocked']) }), original);
      expect(a.commentsCount).toBe(1);
      // Never below zero, whatever the order the cache and Mongo saw the changes in.
      expect(a.reactions).toEqual({ ...reactions, like: 1, love: 0 });
      expect(b).toBe(original[1]);
      // The cached objects are not changed.
      expect(original[0].commentsCount).toBe(3);
      expect(original[0].reactions).toEqual(reactions);
      const match = (comments.mock.calls[0][0] as any[])[0].$match;
      expect(match.username).toEqual({ $in: ['Blocked'] });
      expect(match.postId.$in.map(String)).toEqual([POST_A, POST_B]);
    });

    it('should count a reaction saved before countedType existed under its type', async () => {
      jest.spyOn(CommentsModel, 'aggregate').mockResolvedValue([] as any);
      const aggregate = jest.spyOn(ReactionModel, 'aggregate').mockResolvedValue([] as any);
      await withVisibleCounts(viewer({ hiddenUsernames: new Set(['Blocked']) }), [post(POST_A)]);
      const group = (aggregate.mock.calls[0][0] as any[])[1].$group;
      expect(group._id.type).toEqual({ $ifNull: ['$countedType', '$type'] });
    });
  });
});
