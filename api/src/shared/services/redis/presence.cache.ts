import { BaseCache } from '@service/redis/base.cache';

// Online presence shared by every API process (see doc/06-realtime-sockets.md#65-presence).
//
// - ONLINE_KEY: ZSET userId -> number of connected sockets, across all processes. Online = score >= 1.
// - INSTANCES_KEY: SET of process (instance) ids that track sockets.
// - socketsKey(instance): HASH socketId -> userId, the sockets one process counted in ONLINE_KEY.
// - aliveKey(instance): heartbeat with a TTL. When it expires, the process is presumed dead and
//   another process removes its sockets from ONLINE_KEY.
//
// Every change is a Lua script, so it is atomic: a socket's +1 and -1 and a sweep of its process
// never interleave, and a count never goes below zero. The {presence} hash tag keeps every key in
// one slot, as scripts need on Redis Cluster.
const ONLINE_KEY = '{presence}:online';
const INSTANCES_KEY = '{presence}:instances';
const socketsKey = (instanceId: string): string => `{presence}:sockets:${instanceId}`;
const aliveKey = (instanceId: string): string => `{presence}:alive:${instanceId}`;

// KEYS: sockets hash, online zset · ARGV: socketId, userId · returns 1 if the socket was added.
const ADD_SCRIPT = `
if redis.call('HSETNX', KEYS[1], ARGV[1], ARGV[2]) == 1 then
  redis.call('ZINCRBY', KEYS[2], 1, ARGV[2])
  return 1
end
return 0`;

// KEYS: sockets hash, online zset · ARGV: socketId · returns 1 if the socket was removed.
const REMOVE_SCRIPT = `
local userId = redis.call('HGET', KEYS[1], ARGV[1])
if not userId then
  return 0
end
redis.call('HDEL', KEYS[1], ARGV[1])
if tonumber(redis.call('ZINCRBY', KEYS[2], -1, userId)) <= 0 then
  redis.call('ZREM', KEYS[2], userId)
end
return 1`;

// KEYS: sockets hash, online zset, alive key, instances set · ARGV: instanceId, force ('1' or '0')
// Removes every socket of one process, unless its heartbeat is alive and force is '0'.
// Returns the number of sockets removed, or -1 if the process is alive.
const REMOVE_INSTANCE_SCRIPT = `
if ARGV[2] ~= '1' and redis.call('EXISTS', KEYS[3]) == 1 then
  return -1
end
local userIds = redis.call('HVALS', KEYS[1])
for _, userId in ipairs(userIds) do
  if tonumber(redis.call('ZINCRBY', KEYS[2], -1, userId)) <= 0 then
    redis.call('ZREM', KEYS[2], userId)
  end
end
redis.call('DEL', KEYS[1], KEYS[3])
redis.call('SREM', KEYS[4], ARGV[1])
return #userIds`;

export class PresenceCache extends BaseCache {
  constructor() {
    super('presenceCache');
  }

  /** Counts a socket of this process. Idempotent: a socket already counted is not counted again. */
  public async addConnection(instanceId: string, socketId: string, userId: string): Promise<boolean> {
    const added = await this.client.EVAL(ADD_SCRIPT, { keys: [socketsKey(instanceId), ONLINE_KEY], arguments: [socketId, userId] });
    return added === 1;
  }

  /** Stops counting a socket. Returns false if it was not counted (or its process was swept). */
  public async removeConnection(instanceId: string, socketId: string): Promise<boolean> {
    const removed = await this.client.EVAL(REMOVE_SCRIPT, { keys: [socketsKey(instanceId), ONLINE_KEY], arguments: [socketId] });
    return removed === 1;
  }

  /** User ids with at least one connected socket in any process. */
  public async getOnlineUsers(): Promise<string[]> {
    return this.client.ZRANGE(ONLINE_KEY, 1, '+inf', { BY: 'SCORE' });
  }

  /**
   * Refreshes this process's heartbeat. Returns true when the process was not registered, which
   * happens on the first beat, after another process swept it (its heartbeat had lapsed) or after
   * Redis lost its data: the caller must then add its sockets again.
   */
  public async heartbeat(instanceId: string, ttlSeconds: number): Promise<boolean> {
    const [, added] = await this.client
      .multi()
      .SET(aliveKey(instanceId), '1', { expiration: { type: 'EX', value: ttlSeconds } })
      .SADD(INSTANCES_KEY, instanceId)
      .exec();
    return Number(added) === 1;
  }

  /** Removes the sockets of every other process whose heartbeat expired. Returns how many were removed. */
  public async sweepDeadInstances(instanceId: string): Promise<number> {
    const instanceIds: string[] = await this.client.SMEMBERS(INSTANCES_KEY);
    let removed = 0;
    for (const otherId of instanceIds) {
      if (otherId !== instanceId) {
        removed += Math.max(0, await this.removeInstance(otherId, false));
      }
    }
    return removed;
  }

  /** Removes every socket of a process: its own on shutdown (force), or a dead one. */
  public async removeInstance(instanceId: string, force: boolean): Promise<number> {
    const removed = await this.client.EVAL(REMOVE_INSTANCE_SCRIPT, {
      keys: [socketsKey(instanceId), ONLINE_KEY, aliveKey(instanceId), INSTANCES_KEY],
      arguments: [instanceId, force ? '1' : '0']
    });
    return Number(removed);
  }
}
