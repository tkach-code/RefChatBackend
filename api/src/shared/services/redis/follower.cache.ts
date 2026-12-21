import { BaseCache } from '@service/redis/base.cache';
import Logger from 'bunyan';
import mongoose from 'mongoose';
import { config } from '@root/config';
import { ServerError } from '@global/helpers/error-handler';
import { IFollowerData } from '@follower/interfaces/follower.interface';
import { UserCache } from '@service/redis/user.cache';
import { IUserDocument } from '@user/interfaces/user.interface';
import { publicUser } from '@global/helpers/user-view';

const log: Logger = config.createLogger('followersCache');
const userCache: UserCache = new UserCache();

// KEYS: following:<follower>, followers:<followee>, users:<follower>, users:<followee>
// ARGV: followee id, follower id
const REMOVE_FOLLOW_SCRIPT = `
local removed = redis.call('LREM', KEYS[1], 0, ARGV[1])
local removedBack = redis.call('LREM', KEYS[2], 0, ARGV[2])
if removed > 0 or removedBack > 0 then
  if redis.call('EXISTS', KEYS[3]) == 1 then redis.call('HINCRBY', KEYS[3], 'followingCount', -1) end
  if redis.call('EXISTS', KEYS[4]) == 1 then redis.call('HINCRBY', KEYS[4], 'followersCount', -1) end
  return 1
end
return 0
`;

// KEYS: users:<id>. ARGV: field (blocked or blockedBy), user id, 'block' or 'unblock'.
// Skips a user who is not cached: HSET would create a hash with only this field, which reads as a
// cached user; the Mongo job records the block, and readers fall back to Mongo.
/**
 * Users who are, or were, in a block (a SET of user ids). The online list is filtered only for
 * them: everyone else shares one list. Ids are added on block and never removed, so the set can hold
 * users whose blocks were all lifted; their filtered list is then simply the whole list.
 */
export const USERS_IN_BLOCKS_KEY = 'users:inBlocks';

// KEYS[1] users:{id}, KEYS[2] USERS_IN_BLOCKS_KEY; ARGV: prop, other user id, 'block'|'unblock', id.
const UPDATE_BLOCKED_SCRIPT = `
if ARGV[3] == 'block' then redis.call('SADD', KEYS[2], ARGV[4]) end
if redis.call('EXISTS', KEYS[1]) == 0 then return 0 end
local raw = redis.call('HGET', KEYS[1], ARGV[1])
local ok, list = pcall(cjson.decode, raw or '[]')
if not ok or type(list) ~= 'table' then list = {} end
local ids = {}
for _, id in ipairs(list) do
  if tostring(id) ~= ARGV[2] then table.insert(ids, tostring(id)) end
end
if ARGV[3] == 'block' then table.insert(ids, ARGV[2]) end
local encoded = '[]'
if #ids > 0 then encoded = cjson.encode(ids) end
redis.call('HSET', KEYS[1], ARGV[1], encoded)
return 1
`;

export class FollowerCache extends BaseCache {
  constructor() {
    super('followersCache');
  }

  public async saveFollowerToCache(key: string, value: string): Promise<void> {
    try {
      await this.client.LPUSH(key, value);
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  // Whether the list holds the value, or null when the list is not in the cache.
  public async isInListInCache(key: string, value: string): Promise<boolean | null> {
    try {
      if (!(await this.client.EXISTS(key))) {
        return null;
      }
      return (await this.client.LPOS(key, value)) !== null;
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  public async removeFollowerFromCache(key: string, value: string): Promise<void> {
    try {
      await this.client.LREM(key, 1, value);
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  public async updateFollowersCountInCache(userId: string, prop: string, value: number): Promise<void> {
    try {
      await this.client.HINCRBY(`users:${userId}`, prop, value);
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  public async getFollowersFromCache(key: string): Promise<IFollowerData[]> {
    try {
      const response: string[] = await this.client.LRANGE(key, 0, -1);
      const list: IFollowerData[] = [];
      for (const item of response) {
        const user: IUserDocument | null = await userCache.getUserFromCache(item);
        // Skip ids whose user hash is gone instead of returning a half-filled entry.
        if (!user) {
          continue;
        }
        const data: IFollowerData = {
          _id: new mongoose.Types.ObjectId(user._id),
          username: user.username!,
          avatarColor: user.avatarColor!,
          postCount: user.postsCount,
          followersCount: user.followersCount,
          followingCount: user.followingCount,
          profilePicture: user.profilePicture,
          uId: user.uId!,
          userProfile: publicUser(user)
        };
        list.push(data);
      }
      return list;
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  /**
   * Removes the follow follower → followee from both cached lists, and lowers both counts if it was
   * there. Atomic and safe to repeat. Returns whether the cached lists held the follow.
   */
  public async removeFollowInCache(followerId: string, followeeId: string): Promise<boolean> {
    try {
      const removed: unknown = await this.client.EVAL(REMOVE_FOLLOW_SCRIPT, {
        keys: [`following:${followerId}`, `followers:${followeeId}`, `users:${followerId}`, `users:${followeeId}`],
        arguments: [`${followeeId}`, `${followerId}`]
      });
      return Number(removed) > 0;
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  /** Adds value to (block) or removes it from (unblock) the JSON id list `prop` of user `key`. Atomic, no duplicates. */
  public async updateBlockedUserPropInCache(key: string, prop: string, value: string, type: 'block' | 'unblock'): Promise<void> {
    try {
      await this.client.EVAL(UPDATE_BLOCKED_SCRIPT, {
        keys: [`users:${key}`, USERS_IN_BLOCKS_KEY],
        arguments: [prop, `${value}`, type, `${key}`]
      });
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  /** The ids, of those given, that are or were in a block (USERS_IN_BLOCKS_KEY). */
  public async usersInBlocks(userIds: string[]): Promise<string[]> {
    if (!userIds.length) {
      return [];
    }
    const flags: number[] = await this.client.SMISMEMBER(USERS_IN_BLOCKS_KEY, userIds);
    return userIds.filter((_, index) => flags[index] === 1);
  }
}
