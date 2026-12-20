/* eslint-disable @typescript-eslint/no-explicit-any */
import { UserCache } from '@service/redis/user.cache';

jest.mock('@service/redis/base.cache', () => ({ BaseCache: class {} }));

// An in-memory stand-in for the 'user' sorted set and the user hashes.
function fakeClient(ids: string[]) {
  const newestFirst = [...ids].reverse();
  const multi = () => {
    const queued: (() => unknown)[] = [];
    const chain: any = {
      ZREVRANK: (_key: string, id: string) => {
        queued.push(() => (newestFirst.includes(id) ? newestFirst.indexOf(id) : null));
        return chain;
      },
      HGETALL: (key: string) => {
        queued.push(() => ({ _id: key.replace('users:', ''), createdAt: '0' }));
        return chain;
      },
      exec: async () => queued.map((run) => run())
    };
    return chain;
  };
  return {
    multi,
    ZCARD: async () => ids.length,
    ZRANGE: async (_key: string, start: number, end: number) => newestFirst.slice(start, end + 1)
  };
}

// u0 is the oldest user, u19 the newest.
const IDS = Array.from({ length: 20 }, (_, i) => `u${i}`);

describe('UserCache users pages', () => {
  const cache = new UserCache();
  beforeEach(() => {
    (cache as any).client = fakeClient(IDS);
  });
  const page = async (skip: number, limit: number, excluded: string[]) =>
    (await cache.getUsersFromCache(skip, limit, excluded)).map((user) => `${user._id}`);

  it('should fill every page around excluded users, in order, without repeats or gaps', async () => {
    const excluded = ['u19', 'u15', 'u14', 'u3', 'nope'];
    const expected = [...IDS].reverse().filter((id) => !excluded.includes(id));
    const seen: string[] = [];
    for (let skip = 0; skip < 20; skip += 4) {
      const users = await page(skip, 4, excluded);
      expect(users.length).toBe(Math.min(4, Math.max(expected.length - skip, 0)));
      seen.push(...users);
    }
    expect(seen).toEqual(expected);
  });

  it('should count the users without the excluded ones that are in the list', async () => {
    expect(await cache.getTotalUsersInCache(['u19', 'u3', 'nope'])).toBe(18);
    expect(await cache.getTotalUsersInCache()).toBe(20);
  });

  it('should page the whole list when nobody is excluded', async () => {
    expect(await page(0, 3, [])).toEqual(['u19', 'u18', 'u17']);
  });
});
