/* eslint-disable @typescript-eslint/no-explicit-any */
import { checkRedisPersistence, persistenceProblems, readRedisPersistence } from '@service/redis/redis-persistence';

const fakeClient = (fields: { aof?: string; save?: string | null; policy?: string }): any => ({
  INFO: async (section: string) =>
    section === 'persistence'
      ? `# Persistence\r\naof_enabled:${fields.aof ?? '0'}\r\n`
      : `# Memory\r\nmaxmemory_policy:${fields.policy ?? 'noeviction'}\r\n`,
  CONFIG_GET: async () => {
    if (fields.save === null) {
      throw new Error('ERR unknown command CONFIG');
    }
    return { save: fields.save ?? '' };
  }
});

describe('Redis persistence check', () => {
  it('should read AOF, RDB and the eviction policy', async () => {
    expect(await readRedisPersistence(fakeClient({ aof: '1', save: '3600 1', policy: 'allkeys-lru' }))).toEqual({
      aof: true,
      rdb: true,
      evictionPolicy: 'allkeys-lru'
    });
    expect((await readRedisPersistence(fakeClient({ save: null }))).rdb).toBeNull();
  });

  it.each([
    ['AOF on', { aof: true, rdb: false, evictionPolicy: 'noeviction' }, 0],
    ['RDB snapshots on', { aof: false, rdb: true, evictionPolicy: 'noeviction' }, 0],
    ['neither', { aof: false, rdb: false, evictionPolicy: 'noeviction' }, 1],
    ['no AOF and CONFIG not allowed', { aof: false, rdb: null, evictionPolicy: 'noeviction' }, 1],
    ['an evicting Redis', { aof: true, rdb: true, evictionPolicy: 'allkeys-lru' }, 1]
  ])('should find %s problems as expected', (_label, persistence, problems) => {
    expect(persistenceProblems(persistence)).toHaveLength(problems);
  });

  it('should refuse to start without persistence in require mode, and only warn in warn mode', async () => {
    await expect(checkRedisPersistence(fakeClient({}), 'require')).rejects.toThrow('neither AOF');
    await expect(checkRedisPersistence(fakeClient({}), 'warn')).resolves.toBeUndefined();
    await expect(checkRedisPersistence(fakeClient({ aof: '1' }), 'require')).resolves.toBeUndefined();
  });
});
