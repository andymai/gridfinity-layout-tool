import { describe, expect, it, vi } from 'vitest';
import type { Redis } from 'ioredis';
import { acquireLock } from './redisLock.js';

function fakeRedis() {
  const held = new Map<string, string>();
  const redis = {
    set: vi.fn(async (key: string, token: string, ..._mode: unknown[]) => {
      if (held.has(key)) return null;
      held.set(key, token);
      return 'OK';
    }),
    eval: vi.fn(async (_script: string, _keys: number, key: string, token: string) =>
      held.get(key) === token && held.delete(key) ? 1 : 0
    ),
  };
  return { held, redis: redis as unknown as Redis, calls: redis };
}

describe('acquireLock', () => {
  it('gives the lock to one caller until it is released', async () => {
    const { redis, calls } = fakeRedis();
    const release = await acquireLock(redis, 'k', 10_000);
    expect(release).not.toBeNull();
    expect(calls.set).toHaveBeenCalledWith('k', expect.any(String), 'PX', 10_000, 'NX');
    expect(await acquireLock(redis, 'k', 10_000)).toBeNull();

    await release?.();
    expect(await acquireLock(redis, 'k', 10_000)).not.toBeNull();
  });

  it('leaves the lock of the next holder alone when it releases late', async () => {
    const { held, redis } = fakeRedis();
    const release = await acquireLock(redis, 'k', 10_000);
    held.set('k', 'next holder');
    await release?.();
    expect(held.get('k')).toBe('next holder');
  });

  it('does not fail the work that is done when the release fails', async () => {
    const { redis, calls } = fakeRedis();
    const release = await acquireLock(redis, 'k', 10_000);
    calls.eval.mockRejectedValueOnce(new Error('redis down'));
    await expect(release?.()).resolves.toBeUndefined();
  });
});
