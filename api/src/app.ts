import express, { Express } from 'express';
import { ChatServer } from '@root/setupServer';
import databaseConnection from '@root/setupDatabase';
import { config } from '@root/config';
import Logger from 'bunyan';
import { closeQueues, pendingJobCount, startWorkers } from '@service/queues/base.queue';
import { ensureCacheComplete, watchForCacheLoss } from '@service/redis/cache-rebuild';
import { PostCache } from '@service/redis/post.cache';
import { redisConnection } from '@service/redis/redis.connection';
import { stopPresence } from '@socket/user';
import { handleShutdown } from '@global/helpers/shutdown';

const log: Logger = config.createLogger('app');

class Application {
  private shutDown: (exitCode: number) => void = (exitCode: number) => process.exit(exitCode);

  public async initialize(): Promise<void> {
    this.loadConfig();
    // Take this process's sockets out of the online list, let running queue jobs finish, then close
    // the shared cache connection.
    this.shutDown = handleShutdown(log, async () => {
      await stopPresence().catch((error: unknown) => log.error(error, 'Could not remove this process from presence'));
      await closeQueues();
      await redisConnection.close();
    });
    await databaseConnection('api');
    this.startWorkers();
    // Workers run first, so queued writes can reach Mongo before a rebuild reads it.
    await ensureCacheComplete({ pendingJobs: pendingJobCount });
    this.reindexPostFeed();
    watchForCacheLoss(() => this.onCacheLost());
    const app: Express = express();
    const server: ChatServer = new ChatServer(app);
    server.start();
  }

  private loadConfig(): void {
    config.validateConfig();
    if (!config.OPENINARY_API_KEY) {
      log.warn('OPENINARY_API_KEY is not set: image and video uploads will fail.');
    }
  }

  private reindexPostFeed(): void {
    new PostCache()
      .reindexPostFeed()
      .then((count: number) => count && log.info(`Re-indexed ${count} cached posts by createdAt.`))
      .catch((error: unknown) => log.error(error, 'Error re-indexing the cached post feed'));
  }

  // Redis lost the cache while this process ran: it would serve only what was written since. Outside
  // development stop gracefully, so the process manager restarts it and the start rebuilds the cache.
  private onCacheLost(): void {
    if (config.NODE_ENV === 'development') {
      log.error('Redis lost the cache (cache:complete is gone): restart the server to rebuild it from MongoDB.');
      return;
    }
    log.fatal('Redis lost the cache (cache:complete is gone): stopping so the restart rebuilds it from MongoDB.');
    this.shutDown(1);
  }

  // Every queue was constructed when the controllers were imported (through setupServer).
  private startWorkers(): void {
    if (config.RUN_WORKERS) {
      log.info(`Running queue workers: ${startWorkers().join(', ')}`);
    } else {
      log.info('RUN_WORKERS=false: this process only enqueues jobs; run the workers with `npm run start:worker`.');
    }
  }
}

const application: Application = new Application();
application.initialize().catch((error: unknown) => {
  log.error(error, 'Startup failed');
  process.exit(1);
});
