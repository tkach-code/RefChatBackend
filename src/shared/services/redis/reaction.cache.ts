import { BaseCache } from '@service/redis/base.cache';
import Logger from 'bunyan';
import { find } from 'lodash';
import { config } from '@root/config';
import { ServerError } from '@global/helpers/error-handler';
import { IReactionDocument, IReactions } from '@reaction/interfaces/reaction.interface';
import { Helpers } from '@global/helpers/helpers';

const log: Logger = config.createLogger('reactionsCache');

/**
 * One user's reaction change on a post, in one step: otherwise two users reacting at once each read
 * the post's counters and write them back, and one change is lost.
 * KEYS: reactions:{postId}, posts:{postId}, reactionVersions:{postId}.
 * ARGV: the username, the new reaction as JSON and its type (both '' to remove).
 * Swaps the user's reaction in the list, moves the counters (never below zero; the post hash is not
 * created if it is not cached) and takes the change's version. The version is the Redis time in ms,
 * or one more than the user's last version when that is not later: it never goes back, even if Redis
 * loses the hash. The Mongo jobs apply a change only over an older one (reaction.service.ts), since
 * jobs for one reaction can run in any order. Returns { counters as JSON, version }.
 */
const CHANGE_REACTION_SCRIPT = `
local TYPES = { like = true, love = true, happy = true, wow = true, sad = true, angry = true }
local previous, previousType
for _, item in ipairs(redis.call('LRANGE', KEYS[1], 0, -1)) do
  local ok, reaction = pcall(cjson.decode, item)
  if ok and type(reaction) == 'table' and reaction.username == ARGV[1] then
    previous = item
    previousType = reaction.type
    break
  end
end
if previous then redis.call('LREM', KEYS[1], 1, previous) end
if ARGV[2] ~= '' then redis.call('LPUSH', KEYS[1], ARGV[2]) end

local ok, stored = pcall(cjson.decode, redis.call('HGET', KEYS[2], 'reactions') or '')
if not ok or type(stored) ~= 'table' then stored = {} end
local counts = {}
for name in pairs(TYPES) do counts[name] = tonumber(stored[name]) or 0 end
if previousType and TYPES[previousType] then counts[previousType] = math.max(counts[previousType] - 1, 0) end
if TYPES[ARGV[3]] then counts[ARGV[3]] = counts[ARGV[3]] + 1 end
local encoded = cjson.encode(counts)
if redis.call('EXISTS', KEYS[2]) == 1 then redis.call('HSET', KEYS[2], 'reactions', encoded) end

local time = redis.call('TIME')
local now = tonumber(time[1]) * 1000 + math.floor(tonumber(time[2]) / 1000)
local last = tonumber(redis.call('HGET', KEYS[3], ARGV[1]) or '0') or 0
local version = math.max(now, last + 1)
redis.call('HSET', KEYS[3], ARGV[1], tostring(version))
return { encoded, version }
`;

/** The post's reaction counters after a change, and the change's version for the Mongo job. */
export interface IReactionChange {
  reactions: IReactions;
  version: number;
}

export class ReactionCache extends BaseCache {
  constructor() {
    super('reactionsCache');
  }

  // Adds or replaces the user's reaction. The counters are recomputed from the reaction the cache holds
  // for the user, not trusted from the client.
  public async savePostReactionToCache(key: string, reaction: IReactionDocument, type: string): Promise<IReactionChange> {
    return this.changeReaction(key, `${reaction.username}`, JSON.stringify(reaction), type);
  }

  // Removes the user's reaction, if any, and decrements its counter.
  public async removePostReactionFromCache(key: string, username: string): Promise<IReactionChange> {
    return this.changeReaction(key, username, '', '');
  }

  private async changeReaction(key: string, username: string, reaction: string, type: string): Promise<IReactionChange> {
    try {
      const [counts, version] = (await this.client.EVAL(CHANGE_REACTION_SCRIPT, {
        keys: [`reactions:${key}`, `posts:${key}`, `reactionVersions:${key}`],
        arguments: [username, reaction, type]
      })) as [string, number];
      return { reactions: JSON.parse(counts) as IReactions, version: Number(version) };
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  public async getReactionsFromCache(postId: string): Promise<[IReactionDocument[], number]> {
    try {
      const reactionsCount: number = await this.client.LLEN(`reactions:${postId}`);
      const response: string[] = await this.client.LRANGE(`reactions:${postId}`, 0, -1);
      const list: IReactionDocument[] = [];
      for (const item of response) {
        list.push(Helpers.parseJson(item));
      }
      return response.length ? [list, reactionsCount] : [[], 0];
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }

  public async getSingleReactionByUsernameFromCache(postId: string, username: string): Promise<[IReactionDocument, number] | []> {
    try {
      const response: string[] = await this.client.LRANGE(`reactions:${postId}`, 0, -1);
      const list: IReactionDocument[] = [];
      for (const item of response) {
        list.push(Helpers.parseJson(item));
      }
      const result: IReactionDocument = find(list, (listItem: IReactionDocument) => {
        return listItem?.postId === postId && listItem?.username === username;
      }) as IReactionDocument;

      return result ? [result, 1] : [];
    } catch (error) {
      log.error(error);
      throw new ServerError('Server error. Try again.');
    }
  }
}
