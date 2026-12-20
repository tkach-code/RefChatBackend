import mongoose from 'mongoose';
import Logger from 'bunyan';
import { config } from '@root/config';
import { redisConnection } from '@service/redis/redis.connection';
import { PostCache } from '@service/redis/post.cache';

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
// cache classes share one Redis client and no longer connect it on demand.
export default async (): Promise<void> => {
  await Promise.all([connectMongo(), redisConnection.connect()]);
  mongoose.connection.on('disconnected', connectMongo);

  new PostCache()
    .reindexPostFeed()
    .then((count: number) => count && log.info(`Re-indexed ${count} cached posts by createdAt.`))
    .catch((error) => log.error('Error re-indexing the cached post feed', error));
};
