import { randomUUID } from 'crypto';
import Logger from 'bunyan';
import { config } from '@root/config';
import { redisClient } from '@service/redis/base.cache';
import { userCacheFields } from '@service/redis/user.cache';
import { FEED_KEY, FEED_REINDEXED_KEY, postCacheFields, postScore, userPostsKey } from '@service/redis/post.cache';
import { USERS_IN_BLOCKS_KEY } from '@service/redis/follower.cache';
import { UserModel } from '@user/models/user.schema';
import { PostModel } from '@post/models/post.schema';
import { CommentsModel } from '@comment/models/comment.schema';
import { ReactionModel } from '@reaction/models/reaction.schema';
import { FollowerModel } from '@follower/models/follower.schema';
import { MessageModel } from '@chat/models/chat.schema';
import type { IUserDocument } from '@user/interfaces/user.interface';
import type { IPostDocument } from '@post/interfaces/post.interface';

// The cache is written first and Mongo later by queued jobs, and reads trust a non-empty cache list.
// A Redis that lost its data (a flush, a new instance, a restart without persistence) would then
// serve only what was written after the loss. CACHE_COMPLETE_KEY marks a cache that holds everything:
// without it the API rebuilds the cache from Mongo before it serves (ensureCacheComplete), and a
// running API that sees it disappear stops (watchForCacheLoss) so its restart rebuilds.
export const CACHE_COMPLETE_KEY = 'cache:complete';
const REBUILD_LOCK_KEY = 'cache:rebuild:lock';
const LOCK_MS = 30 * 60 * 1000;
const RELEASE_LOCK_SCRIPT = 'if redis.call("GET", KEYS[1]) == ARGV[1] then return redis.call("DEL", KEYS[1]) end return 0';
const POLL_MS = 1000;
// How long a rebuild waits for queued jobs to reach Mongo before it reads Mongo anyway.
const DRAIN_TIMEOUT_MS = 2 * 60 * 1000;
const BATCH_COMMANDS = 1000;

// Every key the cache classes write. Queues (bullmq:*), presence ({presence}:*) and these markers stay.
export const CACHE_KEY_PATTERNS: string[] = [
  'user',
  'users:*',
  FEED_KEY,
  'posts:*',
  'userPosts:*',
  FEED_REINDEXED_KEY,
  'comments:*',
  'reactions:*',
  'reactionVersions:*',
  'followers:*',
  'following:*',
  'chatList:*',
  'messages:*',
  'chatUsers',
  'feedPages:*'
];

const log: Logger = config.createLogger('cacheRebuild');
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

type Multi = ReturnType<typeof redisClient.multi>;

// Queues commands and sends them in MULTI batches.
class Batch {
  private multi: Multi = redisClient.multi();
  private size = 0;

  async add(write: (multi: Multi) => void): Promise<void> {
    write(this.multi);
    if (++this.size >= BATCH_COMMANDS) {
      await this.flush();
    }
  }

  async flush(): Promise<void> {
    if (this.size) {
      await this.multi.exec();
    }
    this.multi = redisClient.multi();
    this.size = 0;
  }
}

export interface IEnsureCacheOptions {
  // Jobs not yet finished; the rebuild waits for them so it reads every write from Mongo.
  pendingJobs?: () => Promise<number>;
}

/**
 * Resolves once the cache is complete: at once when CACHE_COMPLETE_KEY is set, otherwise after this
 * process (holding the lock) or another one rebuilt it from Mongo. Run by the API before it serves.
 */
export async function ensureCacheComplete(options: IEnsureCacheOptions = {}): Promise<void> {
  for (;;) {
    if (await redisClient.EXISTS(CACHE_COMPLETE_KEY)) {
      return;
    }
    const token: string = randomUUID();
    if (await redisClient.SET(REBUILD_LOCK_KEY, token, { NX: true, PX: LOCK_MS })) {
      try {
        if (!(await redisClient.EXISTS(CACHE_COMPLETE_KEY))) {
          await rebuildCache(options);
        }
      } finally {
        // Release the lock only if it is still ours.
        await redisClient.EVAL(RELEASE_LOCK_SCRIPT, {
          keys: [REBUILD_LOCK_KEY],
          arguments: [token]
        });
      }
      return;
    }
    log.info('Another process is rebuilding the cache: waiting for it.');
    // Wait while the other process holds the lock; if it stops without finishing, try again.
    while (!(await redisClient.EXISTS(CACHE_COMPLETE_KEY)) && (await redisClient.EXISTS(REBUILD_LOCK_KEY))) {
      await sleep(POLL_MS);
    }
  }
}

async function rebuildCache({ pendingJobs }: IEnsureCacheOptions): Promise<void> {
  const started: number = Date.now();
  log.warn('The cache is not marked complete (new or emptied Redis): rebuilding it from MongoDB.');
  if (pendingJobs) {
    await waitForQueues(pendingJobs);
  }
  const removed: number = await clearCache();
  const counts = await rebuildCacheFromMongo();
  await redisClient.SET(CACHE_COMPLETE_KEY, new Date().toISOString());
  log.info({ removed, ...counts, ms: Date.now() - started }, 'Cache rebuilt from MongoDB.');
}

async function waitForQueues(pendingJobs: () => Promise<number>): Promise<void> {
  const deadline: number = Date.now() + DRAIN_TIMEOUT_MS;
  let pending: number = await pendingJobs();
  while (pending > 0 && Date.now() < deadline) {
    log.info(`Waiting for ${pending} queued jobs to reach MongoDB before rebuilding the cache.`);
    await sleep(POLL_MS);
    pending = await pendingJobs();
  }
  if (pending > 0) {
    log.warn(`${pending} queued jobs have not run: the cache is rebuilt without their writes. Are the workers running?`);
  }
}

/** Deletes every cache key (CACHE_KEY_PATTERNS); returns how many. */
export async function clearCache(): Promise<number> {
  let removed = 0;
  for (const pattern of CACHE_KEY_PATTERNS) {
    for await (const keys of redisClient.scanIterator({ MATCH: pattern, COUNT: 1000 })) {
      if (keys.length) {
        removed += await redisClient.UNLINK(keys);
      }
    }
  }
  return removed;
}

/**
 * Writes the cache from Mongo in the format the cache classes use: users, the feed and posts,
 * comments, reactions, follows, chat lists and messages, and users:inBlocks. Not rebuilt: open chat
 * windows (chatUsers, only in Redis) and reactionVersions (a new version is the current time, so the
 * next change still wins over what Mongo holds).
 */
export async function rebuildCacheFromMongo(): Promise<Record<string, number>> {
  const batch = new Batch();
  const counts: Record<string, number> = { users: 0, posts: 0, comments: 0, reactions: 0, follows: 0, messages: 0 };
  const uIds = new Map<string, string>();

  const users = UserModel.aggregate([
    { $lookup: { from: 'Auth', localField: 'authId', foreignField: '_id', as: 'auth' } },
    { $unwind: '$auth' },
    {
      $set: {
        uId: '$auth.uId',
        username: '$auth.username',
        email: '$auth.email',
        avatarColor: '$auth.avatarColor',
        createdAt: '$auth.createdAt'
      }
    },
    { $project: { auth: 0, authId: 0, passwordResetToken: 0, passwordResetExpires: 0 } }
  ]).cursor({ batchSize: 500 });
  for await (const user of users as AsyncIterable<IUserDocument>) {
    const userId = `${user._id}`;
    uIds.set(userId, `${user.uId}`);
    await batch.add((multi) => {
      multi.ZADD('user', { score: parseInt(`${user.uId}`, 10), value: userId });
      multi.HSET(`users:${userId}`, userCacheFields(user, new Date(user.createdAt ?? Date.now())));
      if (user.blocked?.length || user.blockedBy?.length) {
        multi.SADD(USERS_IN_BLOCKS_KEY, userId);
      }
    });
    counts.users++;
  }

  for await (const post of PostModel.find().lean<IPostDocument>().cursor({ batchSize: 500 })) {
    const uId: string | undefined = uIds.get(`${post.userId}`);
    if (!uId) {
      continue; // its author is gone
    }
    const score: number = postScore(post.createdAt);
    await batch.add((multi) => {
      multi.ZADD(FEED_KEY, { score, value: `${post._id}` });
      multi.ZADD(userPostsKey(uId), { score, value: `${post._id}` });
      multi.HSET(`posts:${post._id}`, postCacheFields(post, uId));
    });
    counts.posts++;
  }
  await batch.add((multi) => multi.SET(FEED_REINDEXED_KEY, new Date().toISOString()));

  // Lists are LPUSHed newest first, as the controllers do: push oldest first.
  for await (const comment of CommentsModel.find().sort({ createdAt: 1, _id: 1 }).lean().cursor({ batchSize: 500 })) {
    const { _id, postId, username, avatarColor, profilePicture } = comment;
    const value = JSON.stringify({
      _id,
      postId,
      username,
      avatarColor,
      profilePicture,
      comment: comment.comment,
      createdAt: comment.createdAt
    });
    await batch.add((multi) => multi.LPUSH(`comments:${postId}`, value));
    counts.comments++;
  }

  // type '' marks a removed reaction (reaction.service.ts).
  for await (const reaction of ReactionModel.find({ type: { $ne: '' } })
    .sort({ _id: 1 })
    .lean()
    .cursor({ batchSize: 500 })) {
    const { _id, postId, type, avataColor, username, profilePicture } = reaction;
    const value = JSON.stringify({ _id, postId, type, avataColor, username, profilePicture });
    await batch.add((multi) => multi.LPUSH(`reactions:${postId}`, value));
    counts.reactions++;
  }

  for await (const follow of FollowerModel.find().sort({ _id: 1 }).lean().cursor({ batchSize: 500 })) {
    await batch.add((multi) => {
      multi.LPUSH(`followers:${follow.followeeId}`, `${follow.followerId}`);
      multi.LPUSH(`following:${follow.followerId}`, `${follow.followeeId}`);
    });
    counts.follows++;
  }

  // Messages oldest first; each user's chat list gets a conversation at its first message, both
  // ways, as add-chat-message does.
  const listed = new Set<string>();
  for await (const message of MessageModel.find().sort({ createdAt: 1, _id: 1 }).lean().cursor({ batchSize: 500 })) {
    const conversationId = `${message.conversationId}`;
    const value = JSON.stringify({
      _id: `${message._id}`,
      conversationId: message.conversationId,
      receiverId: `${message.receiverId}`,
      receiverAvatarColor: message.receiverAvatarColor,
      receiverProfilePicture: message.receiverProfilePicture,
      receiverUsername: message.receiverUsername,
      senderUsername: message.senderUsername,
      senderId: `${message.senderId}`,
      senderAvatarColor: message.senderAvatarColor,
      senderProfilePicture: message.senderProfilePicture,
      body: message.body,
      isRead: message.isRead,
      gifUrl: message.gifUrl,
      selectedImage: message.selectedImage,
      reaction: message.reaction ?? [],
      createdAt: message.createdAt,
      deleteForEveryone: message.deleteForEveryone,
      deleteForMe: message.deleteForMe
    });
    await batch.add((multi) => {
      multi.RPUSH(`messages:${conversationId}`, value);
      for (const [owner, other] of [
        [`${message.senderId}`, `${message.receiverId}`],
        [`${message.receiverId}`, `${message.senderId}`]
      ]) {
        if (!listed.has(`${owner}:${other}`)) {
          listed.add(`${owner}:${other}`);
          multi.RPUSH(`chatList:${owner}`, JSON.stringify({ receiverId: other, conversationId }));
        }
      }
    });
    counts.messages++;
  }

  await batch.flush();
  return counts;
}

/**
 * Checks every 15 s that CACHE_COMPLETE_KEY is still there. If Redis lost it (a flush, or a restart
 * without persistence), the cache now misses data; onLoss runs once.
 */
export function watchForCacheLoss(onLoss: () => void, intervalMs = 15000): NodeJS.Timeout {
  let lost = false;
  const timer: NodeJS.Timeout = setInterval(() => {
    if (lost) {
      return;
    }
    redisClient
      .EXISTS(CACHE_COMPLETE_KEY)
      .then((exists: number) => {
        if (!exists && !lost) {
          lost = true;
          onLoss();
        }
      })
      .catch(() => undefined); // Redis unreachable: the next tick checks again
  }, intervalMs);
  timer.unref();
  return timer;
}
