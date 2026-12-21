/* eslint-disable @typescript-eslint/no-explicit-any */
import { README_KEY, redisReadme, writeRedisReadme } from '@service/redis/redis-readme';

const WRITTEN_AT = new Date('2026-12-21T10:00:00.000Z');

const fakeClient = (exec: () => Promise<unknown> = async () => []): any => {
  const calls: unknown[][] = [];
  const multi: any = {
    del: (...args: unknown[]) => (calls.push(['del', ...args]), multi),
    hSet: (...args: unknown[]) => (calls.push(['hSet', ...args]), multi),
    exec
  };
  return { calls, isOpen: true, multi: () => multi, close: jest.fn(async () => undefined) };
};

describe('Redis README', () => {
  it('should describe databases 0, 1 and 2 and the pub/sub channels', () => {
    const fields = redisReadme(1, 2, 'api on host, pid 1', WRITTEN_AT);
    expect(Object.keys(fields)).toEqual(['db0', 'db1', 'db2', 'pubsub', 'writtenBy', 'writtenAt']);
    expect(fields.db0).toMatch(/^the README hash/);
    expect(fields.db1).toMatch(/^application cache/);
    expect(fields.db2).toMatch(/^BullMQ queues/);
    expect(fields.pubsub).toMatch(/held in no database/);
    expect(fields.writtenAt).toEqual('2026-12-21T10:00:00.000Z');
  });

  it('should list every role of a database that holds several', () => {
    const fields = redisReadme(0, 0, 'worker', WRITTEN_AT);
    expect(Object.keys(fields)).toEqual(['db0', 'pubsub', 'writtenBy', 'writtenAt']);
    expect(fields.db0.split(' | ')).toHaveLength(3);
  });

  it('should replace the hash and close its connection', async () => {
    const client = fakeClient();
    await writeRedisReadme('worker', async () => client);
    expect(client.calls[0]).toEqual(['del', README_KEY]);
    expect(client.calls[1][0]).toEqual('hSet');
    expect(client.calls[1][2].writtenBy).toMatch(/^worker on /);
    expect(client.close).toHaveBeenCalled();
  });

  it('should not throw when Redis refuses the write', async () => {
    const client = fakeClient(async () => {
      throw new Error('NOPERM');
    });
    await expect(writeRedisReadme('api', async () => client)).resolves.toBeUndefined();
    expect(client.close).toHaveBeenCalled();
  });

  it('should not throw when database 0 cannot be reached', async () => {
    await expect(
      writeRedisReadme('api', async () => {
        throw new Error('ECONNREFUSED');
      })
    ).resolves.toBeUndefined();
  });
});
