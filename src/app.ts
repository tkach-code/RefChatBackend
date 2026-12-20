import express, { Express } from 'express';
import { ChatServer } from '@root/setupServer';
import databaseConnection from '@root/setupDatabase';
import { config } from '@root/config';
import Logger from 'bunyan';
import { closeQueues } from '@service/queues/base.queue';
import { redisConnection } from '@service/redis/redis.connection';
import { stopPresence } from '@socket/user';

const SHUTDOWN_TIMEOUT_MS = 10000;

const log: Logger = config.createLogger('app');

class Application {
  public async initialize(): Promise<void> {
    this.loadConfig();
    Application.handleExit();
    await databaseConnection();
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

  private static handleExit(): void {
    process.on('uncaughtException', (error: Error) => {
      log.error(`There was an uncaught error: ${error}`);
      Application.shutDownProperly(1);
    });

    process.on('unhandledRejection', (reason: unknown) => {
      log.error(`Unhandled rejection at promise: ${reason}`);
      Application.shutDownProperly(2);
    });

    process.on('SIGTERM', () => {
      log.error('Caught SIGTERM');
      Application.shutDownProperly(2);
    });

    process.on('SIGINT', () => {
      log.error('Caught SIGINT');
      Application.shutDownProperly(2);
    });

    process.on('exit', () => {
      log.error('Exiting');
    });
  }

  private static shutDownProperly(exitCode: number): void {
    // Take this process's sockets out of the online list, let running queue jobs finish, then close
    // the shared cache connection, but don't let a stuck job block the exit.
    const timeout = new Promise<void>((resolve) => setTimeout(resolve, SHUTDOWN_TIMEOUT_MS).unref());
    const close = async (): Promise<void> => {
      await stopPresence().catch((error: unknown) => log.error(error, 'Could not remove this process from presence'));
      await closeQueues();
      await redisConnection.close();
    };
    Promise.race([close(), timeout])
      .then(() => {
        log.info('Shutdown complete');
        process.exit(exitCode);
      })
      .catch((error) => {
        log.error(`Error during shutdown: ${error}`);
        process.exit(1);
      });
  }
}

const application: Application = new Application();
application.initialize().catch((error: unknown) => {
  log.error(error, 'Startup failed');
  process.exit(1);
});
