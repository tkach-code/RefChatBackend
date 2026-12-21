import os from 'node:os';
import { createClient } from 'redis';
import Logger from 'bunyan';
import { config, REDIS_INFO_DB } from '@root/config';
import { RedisClient } from '@service/redis/base.cache';

const log: Logger = config.createLogger('redisReadme');

// The hash in database 0 that says which database holds what (HGETALL README).
export const README_KEY = 'README';

const ROLES = {
  info: `the ${README_KEY} hash, which says what each database holds; rewritten by every API and worker process at startup from its config`,
  cache:
    'application cache (REDIS_CACHE_DB): users, posts, comments, reactions, followers, chat, presence ({presence}:*) and the cache:complete marker (see doc/04-redis-cache.md)',
  queues: 'BullMQ queues (REDIS_QUEUE_DB): bullmq:<queue>:* keys (see doc/05-queues-and-workers.md)'
};

/** The README fields: one `db<n>` field per database in use, plus where the Socket.IO pub/sub goes. */
export function redisReadme(cacheDb: number, queueDb: number, writtenBy: string, writtenAt: Date): Record<string, string> {
  const roles = new Map<number, string[]>([[REDIS_INFO_DB, [ROLES.info]]]);
  for (const [db, role] of [
    [cacheDb, ROLES.cache],
    [queueDb, ROLES.queues]
  ] as const) {
    roles.set(db, [...(roles.get(db) ?? []), role]);
  }
  const fields: Record<string, string> = {};
  for (const db of [...roles.keys()].sort((a, b) => a - b)) {
    fields[`db${db}`] = roles.get(db)!.join(' | ');
  }
  fields.pubsub =
    'Socket.IO adapter and emitter: server-wide pub/sub channels socket.io#*, held in no database (see doc/06-realtime-sockets.md)';
  fields.writtenBy = writtenBy;
  fields.writtenAt = writtenAt.toISOString();
  return fields;
}

// A short-lived connection to database 0 that fails instead of retrying: the README is only a guide.
async function connectInfoDb(): Promise<RedisClient> {
  const client: RedisClient = createClient({ url: config.redisUrl(REDIS_INFO_DB), socket: { reconnectStrategy: false } });
  client.on('error', () => undefined); // the failed connect() or command reports it
  await client.connect();
  return client;
}

/**
 * Replaces the README hash in database 0 with this process's Redis layout. Never throws: a failure
 * is logged as a warning and startup goes on.
 */
export async function writeRedisReadme(processName: 'api' | 'worker', connect: () => Promise<RedisClient> = connectInfoDb): Promise<void> {
  let client: RedisClient | undefined;
  try {
    client = await connect();
    const fields: Record<string, string> = redisReadme(
      config.REDIS_CACHE_DB,
      config.REDIS_QUEUE_DB,
      `${processName} on ${os.hostname()}, pid ${process.pid}`,
      new Date()
    );
    await client.multi().del(README_KEY).hSet(README_KEY, fields).exec();
    log.info(
      `Redis layout written to ${README_KEY} in database ${REDIS_INFO_DB}: cache in ${config.REDIS_CACHE_DB}, queues in ${config.REDIS_QUEUE_DB}.`
    );
  } catch (error) {
    log.warn(error, `Could not write the ${README_KEY} hash to Redis database ${REDIS_INFO_DB}`);
  } finally {
    if (client?.isOpen) {
      await client.close().catch(() => undefined);
    }
  }
}
