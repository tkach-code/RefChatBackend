import { Worker } from 'bullmq';
import { BaseQueue, startWorkers } from '@service/queues/base.queue';

jest.mock('bullmq');
jest.mock('@bull-board/api');
jest.mock('@bull-board/api/bullMQAdapter');
jest.mock('@bull-board/express');

class TwoJobQueue extends BaseQueue {
  constructor(name: string) {
    super(name);
    this.processJob('first', 5, jest.fn());
    this.processJob('second', 3, jest.fn());
  }
}

class EmptyQueue extends BaseQueue {}

describe('BaseQueue workers', () => {
  it('should not start a worker when processors are registered', () => {
    new TwoJobQueue('registerOnly');
    expect(Worker).not.toHaveBeenCalled();
  });

  it('should start one worker per queue with processors, with their concurrency combined, once', () => {
    const queue = new TwoJobQueue('started');
    jest.mocked(queue.queue).name = 'started';
    new EmptyQueue('empty');

    const names: string[] = startWorkers();
    startWorkers();

    const startedCalls = jest.mocked(Worker).mock.calls.filter(([name]) => name === 'started');
    expect(startedCalls).toHaveLength(1);
    expect(startedCalls[0][2]).toEqual(expect.objectContaining({ concurrency: 8 }));
    expect(jest.mocked(Worker).mock.calls.some(([name]) => name === 'empty')).toBe(false);
    expect(names).toContain('started');
  });
});
