import { Job, Queue, Worker } from 'bullmq';
import Logger from 'bunyan';
import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { ExpressAdapter } from '@bull-board/express';
import { config } from '@root/config';
import { IEmailJob, IUserJob } from '@user/interfaces/user.interface';
import { IPostJobData } from '@post/interfaces/post.interface';
import { IReactionJob } from '@reaction/interfaces/reaction.interface';
import { ICommentJob } from '@comment/interfaces/comment.interface';
import { IFollowerJobData } from '@follower/interfaces/follower.interface';
import { INotificationJobData } from '@notification/interfaces/notification.interface';
import { IFileImageJobData } from '@image/interfaces/image.interface';
import { IChatJobData, IMessageData } from '@chat/interfaces/chat.interface';

type IBaseJobData =
  | IEmailJob
  | IPostJobData
  | IReactionJob
  | ICommentJob
  | IFollowerJobData
  | INotificationJobData
  | IFileImageJobData
  | IChatJobData
  | IMessageData
  | IUserJob;

// `token` is the worker's lock on the job, needed to move it to the delayed set (see wait-for-post.ts).
export type JobProcessor = (job: Job, token?: string) => Promise<void>;

// BullMQ can't read the Redis data Bull wrote, so its queues live under their own key prefix
// (bullmq:<queue>:*) instead of Bull's default `bull`.
const QUEUE_PREFIX = 'bullmq';

// BullMQ passes `url` to ioredis, which reads the username, password and database from it. The queues
// live in database REDIS_QUEUE_DB (2 by default).
const connection = { url: config.redisUrl(config.REDIS_QUEUE_DB) };

const bullAdapters: BullMQAdapter[] = [];
const workers: Worker[] = [];
const queues: Queue[] = [];
const baseQueues: BaseQueue[] = [];
export let serverAdapter: ExpressAdapter;

export abstract class BaseQueue {
  queue: Queue;
  log: Logger;
  private worker?: Worker;
  private concurrency = 0;
  private readonly processors = new Map<string, JobProcessor>();

  constructor(private readonly queueName: string) {
    this.queue = new Queue(queueName, {
      connection,
      prefix: QUEUE_PREFIX,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'fixed', delay: 5000 },
        removeOnComplete: true
      }
    });
    queues.push(this.queue);
    bullAdapters.push(new BullMQAdapter(this.queue));
    serverAdapter = new ExpressAdapter();
    serverAdapter.setBasePath('/queues');

    createBullBoard({
      queues: bullAdapters,
      serverAdapter
    });

    this.log = config.createLogger(`${queueName}Queue`);
    this.queue.on('error', (error: Error) => this.log.error(error));
    baseQueues.push(this);
  }

  protected addJob(name: string, data: IBaseJobData): void {
    this.queue.add(name, data).catch((error: Error) => this.log.error(error, `Could not add job ${name}`));
  }

  // BullMQ has one processor per worker, not one per job name as Bull had: every queue gets a
  // single worker that dispatches on job.name, with the concurrency of all its job names combined.
  // Registering a processor starts nothing: startWorkers() does, in the process that runs jobs.
  protected processJob(name: string, concurrency: number, processor: JobProcessor): void {
    this.processors.set(name, processor);
    this.concurrency += concurrency;
  }

  /** Starts this queue's worker, once. Returns whether the queue has a worker. */
  startWorker(): boolean {
    if (!this.worker && this.processors.size) {
      this.worker = this.createWorker(this.concurrency);
    }
    return !!this.worker;
  }

  private createWorker(concurrency: number): Worker {
    const worker = new Worker(
      this.queueName,
      async (job: Job, token?: string) => {
        const processor = this.processors.get(job.name);
        if (!processor) {
          throw new Error(`No processor registered for job ${job.name} in queue ${this.queueName}`);
        }
        await processor(job, token);
      },
      { connection, prefix: QUEUE_PREFIX, concurrency }
    );
    worker.on('completed', (job: Job) => this.log.info(`Job ${job.id} completed`));
    worker.on('failed', (job: Job | undefined, error: Error) =>
      this.log.error(error, `Job ${job?.id} (${job?.name}) failed, attempt ${job?.attemptsMade}`)
    );
    worker.on('stalled', (jobId: string) => this.log.info(`Job ${jobId} is stalled`));
    worker.on('error', (error: Error) => this.log.error(error));
    workers.push(worker);
    return worker;
  }
}

/**
 * Starts a worker for every queue constructed so far. Called once MongoDB and Redis are connected:
 * by the API (app.ts) when config.RUN_WORKERS is true, and by the worker process (worker.ts).
 * Returns the queue names that got a worker.
 */
export function startWorkers(): string[] {
  return baseQueues.filter((baseQueue: BaseQueue) => baseQueue.startWorker()).map((baseQueue: BaseQueue) => baseQueue.queue.name);
}

// Lets running jobs finish, then closes every worker and queue connection.
export async function closeQueues(): Promise<void> {
  await Promise.all(workers.map((worker: Worker) => worker.close()));
  await Promise.all(queues.map((queue: Queue) => queue.close()));
}

/** Jobs not yet finished in any queue: waiting (paused ones included), running or delayed. */
export async function pendingJobCount(): Promise<number> {
  const counts = await Promise.all(
    queues.map((queue: Queue) => queue.getJobCounts('waiting', 'active', 'delayed', 'prioritized', 'waiting-children'))
  );
  return counts.reduce(
    (total: number, byState) => total + Object.values(byState).reduce((sum: number, count: number) => sum + count, 0),
    0
  );
}
