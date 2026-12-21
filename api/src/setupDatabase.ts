import mongoose from 'mongoose';
import Logger from 'bunyan';
import { config } from '@root/config';
import { redisConnection } from '@service/redis/redis.connection';
import { redisClient } from '@service/redis/base.cache';
import { checkRedisPersistence } from '@service/redis/redis-persistence';
import { writeRedisReadme } from '@service/redis/redis-readme';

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
// persist its data and REDIS_PERSISTENCE_CHECK is 'require' (redis-persistence.ts). Then rewrites the
// README hash in Redis database 0, which says which database holds what (redis-readme.ts).
export default async (processName: 'api' | 'worker'): Promise<void> => {
  await Promise.all([connectMongo(), redisConnection.connect()]);
  mongoose.connection.on('disconnected', connectMongo);
  await checkRedisPersistence(redisClient);
  await writeRedisReadme(processName);
};
