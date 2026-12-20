import { DelayedError, Job, UnrecoverableError } from 'bullmq';
import { MAX_WAIT_MS, PostNotSavedError, RETRY_DELAY_MS, waitForPost } from '@global/helpers/wait-for-post';

const fakeJob = (ageMs: number) =>
  ({ timestamp: Date.now() - ageMs, moveToDelayed: jest.fn().mockResolvedValue(undefined) }) as unknown as Job;

describe('waitForPost', () => {
  it('should put the job back in the delayed set with the worker token', async () => {
    const job = fakeJob(1000);
    const before = Date.now();

    await expect(waitForPost(job, 'token-1', new PostNotSavedError('p1'))).rejects.toBeInstanceOf(DelayedError);

    const [timestamp, token] = jest.mocked(job.moveToDelayed).mock.calls[0];
    expect(token).toEqual('token-1');
    expect(timestamp).toBeGreaterThanOrEqual(before + RETRY_DELAY_MS);
  });

  it('should fail for good once the job has waited too long', async () => {
    const job = fakeJob(MAX_WAIT_MS + 1000);

    await expect(waitForPost(job, 'token-1', new PostNotSavedError('p1'))).rejects.toBeInstanceOf(UnrecoverableError);
    expect(job.moveToDelayed).not.toHaveBeenCalled();
  });
});
