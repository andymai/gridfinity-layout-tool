/**
 * The print count sync against a real Redis. The endpoint suites emulate the
 * script in JS, which cannot show that the script itself does the same.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Redis } from 'ioredis';
import { syncCommunityPrintCount } from './communityPrintStore.js';
import { communityDesignKey, communityPrintsIndexKey, communityPrintsKey } from './redisKeys.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

// A bare `describe` that never runs reads as a pass; fail loudly in CI instead.
if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

describe.skipIf(!REDIS_TEST_URL)('syncCommunityPrintCount (real Redis)', () => {
  let redis: Redis;
  const ID = 'abc123def456';

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
  });

  afterAll(async () => {
    await redis.quit();
  });

  beforeEach(async () => {
    await redis.flushdb();
    await redis.zadd(communityPrintsKey(ID), 1, 'printer-1', 2, 'printer-2');
  });

  it('puts the number of prints on the card and in the sort index', async () => {
    await redis.hset(communityDesignKey(ID), { status: 'live', prints: '9' });
    await redis.zadd(communityPrintsIndexKey(), 9, ID);

    expect(await syncCommunityPrintCount(redis, ID)).toBe(2);
    expect(await redis.hgetall(communityDesignKey(ID))).toEqual({ status: 'live', prints: '2' });
    expect(await redis.zscore(communityPrintsIndexKey(), ID)).toBe('2');
  });

  it('does not put a hidden design back in the index', async () => {
    await redis.hset(communityDesignKey(ID), { status: 'hidden', prints: '0' });
    await syncCommunityPrintCount(redis, ID);
    expect(await redis.zscore(communityPrintsIndexKey(), ID)).toBeNull();
  });

  it('writes nothing for a design that is gone', async () => {
    expect(await syncCommunityPrintCount(redis, ID)).toBe(2);
    expect(await redis.exists(communityDesignKey(ID))).toBe(0);
  });

  it.each([1, 2])('leaves no card when the design goes after round trip %i', async (last) => {
    await redis.hset(communityDesignKey(ID), { status: 'live', prints: '0' });
    let trips = 0;
    const client = new Proxy(redis, {
      get(target, prop, receiver) {
        const member: unknown = Reflect.get(target, prop, receiver);
        if (typeof member !== 'function') return member;
        return (...args: unknown[]): unknown => {
          const answer: unknown = Reflect.apply(member, target, args);
          if (!(answer instanceof Promise)) return answer;
          return answer.then(async (value: unknown) => {
            if (++trips === last) await target.del(communityDesignKey(ID));
            return value;
          });
        };
      },
    });
    await syncCommunityPrintCount(client, ID);
    if (trips < last) await redis.del(communityDesignKey(ID));
    expect(await redis.exists(communityDesignKey(ID))).toBe(0);
  });
});
