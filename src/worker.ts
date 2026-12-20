// Worker process: runs the BullMQ workers without the HTTP and Socket.IO server, so heavy jobs
// don't compete with request handling. Start the API with RUN_WORKERS=false so that it only
// enqueues jobs. Several worker processes can run side by side; BullMQ hands each job to one.
import Logger from 'bunyan';
import { config } from '@root/config';
import databaseConnection from '@root/setupDatabase';
import { closeQueues, startWorkers } from '@service/queues/base.queue';
import { redisClient } from '@service/redis/base.cache';
import { redisConnection } from '@service/redis/redis.connection';
import { useRedisEmitter } from '@socket/notification';
import { handleShutdown } from '@global/helpers/shutdown';

// Every queue module: importing one constructs the queue and registers its job processors.
// A new queue must be added here (worker.test.ts checks that none is missing).
import '@service/queues/blocked.queue';
import '@service/queues/chat.queue';
import '@service/queues/comment.queue';
import '@service/queues/email.queue';
import '@service/queues/follower.queue';
import '@service/queues/image.queue';
import '@service/queues/notification.queue';
import '@service/queues/post.queue';
import '@service/queues/reaction.queue';
import '@service/queues/user.queue';

const log: Logger = config.createLogger('worker');

async function start(): Promise<void> {
  config.validateConfig();
  handleShutdown(log, async () => {
    await closeQueues();
    await redisConnection.close();
  });
  await databaseConnection();
  // Jobs that notify users emit through Redis to the API processes, which hold the sockets.
  useRedisEmitter(redisClient);
  log.info(`Worker process ${process.pid} running queues: ${startWorkers().join(', ')}`);
}

start().catch((error: unknown) => {
  log.error(error, 'Worker startup failed');
  process.exit(1);
});
