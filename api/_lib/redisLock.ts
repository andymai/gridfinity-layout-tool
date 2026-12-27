import { randomUUID } from 'node:crypto';
import type { Redis } from 'ioredis';

const RELEASE_OWN =
  "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

/**
 * Takes the lock and returns its release, or null while someone else holds it.
 * The value is a token of this call: a holder that runs past `ttlMs` must not
 * release the lock of the next one.
 */
export async function acquireLock(
  redis: Redis,
  key: string,
  ttlMs: number
): Promise<(() => Promise<void>) | null> {
  const token = randomUUID();
  if ((await redis.set(key, token, 'PX', ttlMs, 'NX')) !== 'OK') return null;
  return async () => {
    // A lock that cannot be released ends by itself after `ttlMs`.
    await redis.eval(RELEASE_OWN, 1, key, token).catch(() => undefined);
  };
}
