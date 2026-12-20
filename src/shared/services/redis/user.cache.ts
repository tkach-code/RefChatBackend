import { BaseCache } from '@service/redis/base.cache';
import { INotificationSettings, ISocialLinks, IUserDocument } from '@user/interfaces/user.interface';
import Logger from 'bunyan';
import { indexOf, findIndex } from 'lodash';
import { config } from '@root/config';
import { ServerError } from '@global/helpers/error-handler';
import { Helpers } from '@global/helpers/helpers';

const log: Logger = config.createLogger('userCache');
type UserItem = string | ISocialLinks | INotificationSettings;
type UserCacheMultiType = string | number | Buffer | unknown[] | IUserDocument | IUserDocument[];

/**
 * The users:{userId} hash fields of a user: the same at signup and when the cache is rebuilt from
 * Mongo (cache-rebuild.ts). createdAt is stored as Date#toString().
 */
export function userCacheFields(user: Partial<IUserDocument>, createdAt: Date | string): Record<string, string> {
  const {
    _id,
    uId,
    username,
    email,
    avatarColor,
    blocked,
    blockedBy,
    postsCount,
    profilePicture,
    followersCount,
    followingCount,
    notifications,
    work,
    location,
    school,
    quote,
    bgImageId,
    bgImageVersion,
    social
  } = user;
  return {
    _id: `${_id}`,
    uId: `${uId}`,
    username: `${username}`,
    email: `${email}`,
    avatarColor: `${avatarColor}`,
    createdAt: `${createdAt}`,
    postsCount: `${postsCount}`,
    blocked: JSON.stringify(blocked),
    blockedBy: JSON.stringify(blockedBy),
    profilePicture: `${profilePicture}`,
    followersCount: `${followersCount}`,
    followingCount: `${followingCount}`,
    notifications: JSON.stringify(notifications),
    social: JSON.stringify(social),
    work: `${work}`,
    location: `${location}`,
    school: `${school}`,
    quote: `${quote}`,
    bgImageVersion: `${bgImageVersion}`,
    bgImageId: `${bgImageId}`
  };
}

export class UserCache extends BaseCache {
  constructor() {
    super('userCache');
  }

  public async saveUserToCache(key: string, userUId: string, createdUser: IUserDocument): Promise<void> {
    const dataToSave: Record<string, string> = userCacheFields(createdUser, new Date());

    try {
      await this.client.ZADD('user', { score: parseInt(userUId, 10), value: `${key}` });
      for (const [itemKey, itemValue] of Object.entries(dataToSave)) {
        await this.client.HSET(`users:${key}`, `${itemKey}`, `${itemValue}`);
      }
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  public async getUserFromCache(userId: string): Promise<IUserDocument | null> {
    try {
      const response: IUserDocument = (await this.client.HGETALL(`users:${userId}`)) as unknown as IUserDocument;
      // HGETALL returns {} for a missing key: report a cache miss so callers fall back to Mongo.
      if (!response || Object.keys(response).length === 0) {
        return null;
      }
      response.createdAt = new Date(Helpers.parseJson(`${response.createdAt}`));
      response.postsCount = Helpers.parseJson(`${response.postsCount}`);
      response.blocked = Helpers.parseJson(`${response.blocked}`);
      response.blockedBy = Helpers.parseJson(`${response.blockedBy}`);
      response.notifications = Helpers.parseJson(`${response.notifications}`);
      response.social = Helpers.parseJson(`${response.social}`);
      response.followersCount = Helpers.parseJson(`${response.followersCount}`);
      response.followingCount = Helpers.parseJson(`${response.followingCount}`);
      response.bgImageId = Helpers.parseJson(`${response.bgImageId}`);
      response.bgImageVersion = Helpers.parseJson(`${response.bgImageVersion}`);
      response.profilePicture = Helpers.parseJson(`${response.profilePicture}`);
      response.work = Helpers.parseJson(`${response.work}`);
      response.school = Helpers.parseJson(`${response.school}`);
      response.location = Helpers.parseJson(`${response.location}`);
      response.quote = Helpers.parseJson(`${response.quote}`);

      return response;
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  /**
   * A page of the 'user' list (highest score first; the score is the random uId, so the order is fixed but
   * not by age), leaving out excludedIds (the viewer and the users in a block
   * with them), so every page but the last is full. The page start skips the excluded users ranked
   * before it, and the range is longer by their number, then they are dropped.
   */
  public async getUsersFromCache(skip: number, limit: number, excludedIds: string[]): Promise<IUserDocument[]> {
    try {
      const ranks: number[] = await this.excludedRanks(excludedIds);
      let start = skip;
      for (const rank of ranks) {
        if (rank <= start) {
          start++;
        }
      }
      const excluded = new Set(excludedIds.map(String));
      const response: string[] = (await this.client.ZRANGE('user', start, start + limit - 1 + ranks.length, { REV: true }))
        .filter((key) => !excluded.has(key))
        .slice(0, limit);
      if (!response.length) {
        return [];
      }
      const multi: ReturnType<typeof this.client.multi> = this.client.multi();
      for (const key of response) {
        multi.HGETALL(`users:${key}`);
      }
      const replies: UserCacheMultiType = (await multi.exec()) as UserCacheMultiType;
      const userReplies: IUserDocument[] = [];
      for (const reply of replies as IUserDocument[]) {
        reply.createdAt = new Date(Helpers.parseJson(`${reply.createdAt}`));
        reply.postsCount = Helpers.parseJson(`${reply.postsCount}`);
        reply.blocked = Helpers.parseJson(`${reply.blocked}`);
        reply.blockedBy = Helpers.parseJson(`${reply.blockedBy}`);
        reply.notifications = Helpers.parseJson(`${reply.notifications}`);
        reply.social = Helpers.parseJson(`${reply.social}`);
        reply.followersCount = Helpers.parseJson(`${reply.followersCount}`);
        reply.followingCount = Helpers.parseJson(`${reply.followingCount}`);
        reply.bgImageId = Helpers.parseJson(`${reply.bgImageId}`);
        reply.bgImageVersion = Helpers.parseJson(`${reply.bgImageVersion}`);
        reply.profilePicture = Helpers.parseJson(`${reply.profilePicture}`);
        reply.work = Helpers.parseJson(`${reply.work}`);
        reply.school = Helpers.parseJson(`${reply.school}`);
        reply.location = Helpers.parseJson(`${reply.location}`);
        reply.quote = Helpers.parseJson(`${reply.quote}`);

        userReplies.push(reply);
      }
      return userReplies;
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  public async getRandomUsersFromCache(userId: string, excludedUsername: string): Promise<IUserDocument[]> {
    try {
      const replies: IUserDocument[] = [];
      const followers: string[] = await this.client.LRANGE(`followers:${userId}`, 0, -1);
      const users: string[] = await this.client.ZRANGE('user', 0, -1);
      const randomUsers: string[] = Helpers.shuffle(users).slice(0, 10);
      for (const key of randomUsers) {
        const followerIndex = indexOf(followers, key);
        if (followerIndex < 0) {
          const userHash: IUserDocument = (await this.client.HGETALL(`users:${key}`)) as unknown as IUserDocument;
          replies.push(userHash);
        }
      }
      const excludedUsernameIndex: number = findIndex(replies, ['username', excludedUsername]);
      replies.splice(excludedUsernameIndex, 1);
      for (const reply of replies) {
        reply.createdAt = new Date(Helpers.parseJson(`${reply.createdAt}`));
        reply.postsCount = Helpers.parseJson(`${reply.postsCount}`);
        reply.blocked = Helpers.parseJson(`${reply.blocked}`);
        reply.blockedBy = Helpers.parseJson(`${reply.blockedBy}`);
        reply.notifications = Helpers.parseJson(`${reply.notifications}`);
        reply.social = Helpers.parseJson(`${reply.social}`);
        reply.followersCount = Helpers.parseJson(`${reply.followersCount}`);
        reply.followingCount = Helpers.parseJson(`${reply.followingCount}`);
        reply.bgImageId = Helpers.parseJson(`${reply.bgImageId}`);
        reply.bgImageVersion = Helpers.parseJson(`${reply.bgImageVersion}`);
        reply.profilePicture = Helpers.parseJson(`${reply.profilePicture}`);
        reply.work = Helpers.parseJson(`${reply.work}`);
        reply.school = Helpers.parseJson(`${reply.school}`);
        reply.location = Helpers.parseJson(`${reply.location}`);
        reply.quote = Helpers.parseJson(`${reply.quote}`);
      }
      return replies;
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  public async updateSingleUserItemInCache(userId: string, prop: string, value: UserItem): Promise<IUserDocument | null> {
    try {
      await this.client.HSET(`users:${userId}`, `${prop}`, JSON.stringify(value));
      const response: IUserDocument = (await this.getUserFromCache(userId)) as IUserDocument;
      return response;
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  /** The number of users in the list without excludedIds (see getUsersFromCache). */
  public async getTotalUsersInCache(excludedIds: string[] = []): Promise<number> {
    try {
      const [count, ranks] = await Promise.all([this.client.ZCARD('user'), this.excludedRanks(excludedIds)]);
      return count - ranks.length;
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  // The ranks (highest score first), ascending, of the excluded ids that are in the 'user' list.
  private async excludedRanks(excludedIds: string[]): Promise<number[]> {
    const ids: string[] = [...new Set(excludedIds.map(String))];
    if (!ids.length) {
      return [];
    }
    const multi: ReturnType<typeof this.client.multi> = this.client.multi();
    for (const id of ids) {
      multi.ZREVRANK('user', id);
    }
    const replies = (await multi.exec()) as unknown as (number | null)[];
    return replies
      .filter((rank): rank is number => rank !== null && rank !== undefined)
      .map(Number)
      .sort((a, b) => a - b);
  }
}
