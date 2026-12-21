import mongoose from 'mongoose';
import Logger from 'bunyan';
import { config } from '@root/config';
import { redisConnection } from '@service/redis/redis.connection';
import { redisClient } from '@service/redis/base.cache';
import { checkRedisPersistence } from '@service/redis/redis-persistence';

const log: Logger = config.createLogger('setupDatabase');

const connectMongo = async (): Promise<void> => {
  try {
    await mongoose.connect(`${config.DATABASE_URL}`);
    log.info('Successfully connected to database.');
  } catch (error) {
    log.error('Error connecting to database', error);
    process.exit(1);
  }
};

// Resolves once MongoDB and Redis are both connected, so the server starts only after that: the
// cache classes share one Redis client and no longer connect it on demand. Rejects when Redis does not
// persist its data and REDIS_PERSISTENCE_CHECK is 'require' (redis-persistence.ts).
export default async (): Promise<void> => {
  await Promise.all([connectMongo(), redisConnection.connect()]);
  mongoose.connection.on('disconnected', connectMongo);
  await checkRedisPersistence(redisClient);
};
