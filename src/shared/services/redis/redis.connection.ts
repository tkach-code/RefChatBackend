import Logger from 'bunyan';
import { config } from '@root/config';
import { redisClient } from '@service/redis/base.cache';

const log: Logger = config.createLogger('redisConnection');

class RedisConnection {
  /**
   * Connects the shared cache client. Resolves once Redis answers; while Redis is unreachable
   * node-redis keeps retrying (errors are logged by the client's error handler).
   */
  async connect(): Promise<void> {
    if (!redisClient.isOpen) {
      await redisClient.connect();
    }
    log.info(`Redis connection: ${await redisClient.ping()}`);
  }

  /** Waits for pending commands, then closes the shared cache client. */
  async close(): Promise<void> {
    if (redisClient.isOpen) {
      await redisClient.close();
    }
  }
}

export const redisConnection: RedisConnection = new RedisConnection();
