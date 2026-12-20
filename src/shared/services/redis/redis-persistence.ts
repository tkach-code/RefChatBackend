import Logger from 'bunyan';
import { config } from '@root/config';
import { RedisClient } from '@service/redis/base.cache';

const log: Logger = config.createLogger('redisPersistence');

export interface IRedisPersistence {
  aof: boolean;
  // Whether RDB snapshots are configured (CONFIG GET save); null when CONFIG is not allowed.
  rdb: boolean | null;
  evictionPolicy: string | null;
}

const infoField = (info: string, field: string): string | null => {
  const match: RegExpMatchArray | null = info.match(new RegExp(`^${field}:(.*)$`, 'm'));
  return match ? match[1].trim() : null;
};

export async function readRedisPersistence(client: RedisClient): Promise<IRedisPersistence> {
  const [persistence, memory] = await Promise.all([client.INFO('persistence'), client.INFO('memory')]);
  // null when CONFIG is not allowed, as on many managed Redis services.
  const rdb: boolean | null = await client
    .CONFIG_GET('save')
    .then((save) => !!(save as Record<string, string>).save?.trim())
    .catch(() => null);
  return { aof: infoField(persistence, 'aof_enabled') === '1', rdb, evictionPolicy: infoField(memory, 'maxmemory_policy') };
}

/** What is wrong with a Redis that holds this app's data, or [] when nothing is. */
export function persistenceProblems({ aof, rdb, evictionPolicy }: IRedisPersistence): string[] {
  const problems: string[] = [];
  if (!aof && rdb === false) {
    problems.push('Redis has neither AOF (appendonly yes) nor RDB snapshots (save) on');
  } else if (!aof && rdb === null) {
    problems.push('Redis has no AOF (appendonly yes), and CONFIG is not allowed, so RDB snapshots could not be checked');
  }
  if (evictionPolicy && evictionPolicy !== 'noeviction') {
    problems.push(`Redis evicts keys (maxmemory-policy ${evictionPolicy}); it must be noeviction`);
  }
  return problems;
}

/**
 * Redis holds the cache and the queued jobs that have not reached Mongo yet: without persistence a
 * Redis restart loses those writes for good, and an evicting Redis drops cache keys and jobs. In
 * 'require' mode (REDIS_PERSISTENCE_CHECK, the default outside development) the process refuses to
 * start; in 'warn' mode it logs. A lost cache itself is rebuilt from Mongo (cache-rebuild.ts).
 */
export async function checkRedisPersistence(client: RedisClient, mode: 'require' | 'warn' = config.REDIS_PERSISTENCE_CHECK): Promise<void> {
  const problems: string[] = persistenceProblems(await readRedisPersistence(client));
  if (!problems.length) {
    return;
  }
  const message = `${problems.join('; ')}. Queued writes can be lost. See doc/10-configuration-and-deployment.md.`;
  if (mode === 'require') {
    throw new Error(`${message} Set REDIS_PERSISTENCE_CHECK=warn only if the host persists Redis in a way this check can't see.`);
  }
  log.warn(message);
}
