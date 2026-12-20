import express, { Express } from 'express';
import { ChatServer } from '@root/setupServer';
import databaseConnection from '@root/setupDatabase';
import { config } from '@root/config';
import Logger from 'bunyan';
import { closeQueues, startWorkers } from '@service/queues/base.queue';
import { redisConnection } from '@service/redis/redis.connection';
import { stopPresence } from '@socket/user';
import { handleShutdown } from '@global/helpers/shutdown';

const log: Logger = config.createLogger('app');

class Application {
  public async initialize(): Promise<void> {
    this.loadConfig();
    // Take this process's sockets out of the online list, let running queue jobs finish, then close
    // the shared cache connection.
    handleShutdown(log, async () => {
      await stopPresence().catch((error: unknown) => log.error(error, 'Could not remove this process from presence'));
      await closeQueues();
      await redisConnection.close();
    });
    await databaseConnection();
    this.startWorkers();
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
