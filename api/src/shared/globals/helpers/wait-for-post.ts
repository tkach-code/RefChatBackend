import { DelayedError, Job, UnrecoverableError } from 'bullmq';

// Jobs in different queues are not ordered, so a comment or reaction job can run before the job
// that saves its post (addPostToDB). Such a job checks for the post before writing anything and
// throws PostNotSavedError; its worker then calls waitForPost, which puts the job back for
// RETRY_DELAY_MS without using one of its 3 attempts, for at most MAX_WAIT_MS after it was queued.
export const RETRY_DELAY_MS = 5000;
export const MAX_WAIT_MS = 10 * 60 * 1000;

export class PostNotSavedError extends Error {
  constructor(postId: string) {
    super(`Post ${postId} is not saved in MongoDB yet`);
    this.name = 'PostNotSavedError';
  }
}

/**
 * Delays the job until its post is saved. Always throws: DelayedError (BullMQ moves the job to the
 * delayed set; `token` is the worker's lock token), or UnrecoverableError once the job has waited
 * MAX_WAIT_MS, so that it fails for good (the post's own job failed, or the post was deleted).
 */
export async function waitForPost(job: Job, token: string | undefined, error: PostNotSavedError): Promise<never> {
  if (Date.now() - job.timestamp > MAX_WAIT_MS) {
    throw new UnrecoverableError(`${error.message} after ${MAX_WAIT_MS / 60000} minutes`);
  }
  await job.moveToDelayed(Date.now() + RETRY_DELAY_MS, token);
  throw new DelayedError();
}
