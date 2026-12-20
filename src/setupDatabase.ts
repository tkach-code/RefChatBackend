import mongoose from 'mongoose';
import Logger from 'bunyan';
import { config } from '@root/config';
import { redisConnection } from '@service/redis/redis.connection';
import { PostCache } from '@service/redis/post.cache';

const log: Logger = config.createLogger('setupDatabase');

export default () => {
  const connect = () => {
    mongoose
      .connect(`${config.DATABASE_URL}`)
      .then(() => {
        log.info('Successfully connected to database.');
        redisConnection
          .connect()
          .then(() => new PostCache().reindexPostFeed())
          .then((count: number) => count && log.info(`Re-indexed ${count} cached posts by createdAt.`))
          .catch((error) => log.error('Error re-indexing the cached post feed', error));
      })
      .catch((error) => {
        log.error('Error connecting to database', error);
        return process.exit(1);
      });
  };
  connect();

  mongoose.connection.on('disconnected', connect);
};
