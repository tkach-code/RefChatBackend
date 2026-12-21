import { createClient } from 'redis';
import Logger from 'bunyan';
import { config } from '@root/config';

export type RedisClient = ReturnType<typeof createClient>;

const log: Logger = config.createLogger('redisClient');

// One Redis connection per process, shared by every cache class. It is connected once at startup
// (redisConnection.connect in setupDatabase.ts) before the server accepts requests; while it
// reconnects, node-redis queues commands in memory. BullMQ (ioredis) and the Socket.IO adapter's
// pub/sub pair keep their own connections. The cache lives in database REDIS_CACHE_DB (1 by default).
export const redisClient: RedisClient = createClient({ url: config.redisUrl(config.REDIS_CACHE_DB) });
redisClient.on('error', (error: unknown) => log.error(error));

export abstract class BaseCache {
  client: RedisClient;
  log: Logger;

  constructor(cacheName: string) {
    this.client = redisClient;
    this.log = config.createLogger(cacheName);
  }
}
