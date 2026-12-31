/**
 * The free count is a Lua script, which a fake cannot run.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import type { VercelRequest } from '@vercel/node';
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { userCreditsKey } from '../redisKeys.js';
import { freeTracesLeft, takeTrace } from './freeTraces.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const mocks = vi.hoisted(() => ({
  redis: null as unknown,
  userId: null as string | null,
}));

vi.mock('../rateLimit.js', () => ({
  getRedis: () => mocks.redis,
  getClientIP: (req: { ip: string }) => req.ip,
}));
vi.mock('../session.js', () => ({
  readOptionalSession: () => Promise.resolve(mocks.userId && { userId: mocks.userId }),
}));

const MIDNIGHT = '2026-12-09T00:00:00.000Z';

describe.skipIf(!REDIS_TEST_URL)('the free traces (real Redis)', () => {
  let redis: Redis;

  /** As the account, or signed out. */
  const at = (ip: string, userId: string | null = null): VercelRequest => {
    mocks.userId = userId && `traces-test-${userId}`;
    return { ip } as unknown as VercelRequest;
  };
  const take = (ip: string, userId?: string) => takeTrace(at(ip, userId));
  const left = async (ip: string, userId?: string): Promise<number | undefined> =>
    (await freeTracesLeft(at(ip, userId)))?.left;
  const use = async (times: number, ip: string, userId?: string): Promise<number> => {
    let taken = 0;
    for (let i = 0; i < times; i++) taken += (await take(ip, userId)) === null ? 0 : 1;
    return taken;
  };
  const nextDay = () => vi.setSystemTime(Date.now() + 24 * 60 * 60 * 1000);
  const clear = async () => {
    const keys = await redis.keys('photoTrace:free:*');
    keys.push(...['a', 'b', 'c', 'd', 'e'].map((id) => userCreditsKey(`traces-test-${id}`)));
    await redis.del(...keys);
  };

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
    mocks.redis = redis;
  });
  afterAll(async () => {
    await clear();
    await redis.quit();
  });
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T19:30:00Z'));
    mocks.redis = redis;
    await clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('are three to start, and then one a day from the next day', async () => {
    expect(await freeTracesLeft(at('1.1.1.1'))).toEqual({ left: 3, backAt: null });
    expect(await use(5, '1.1.1.1')).toBe(3);
    expect(await freeTracesLeft(at('1.1.1.1'))).toEqual({ left: 0, backAt: MIDNIGHT });
    nextDay();
    expect(await left('1.1.1.1')).toBe(1);
    expect(await use(3, '1.1.1.1')).toBe(1);
    nextDay();
    nextDay();
    expect(await use(3, '1.1.1.1')).toBe(1);
  });

  it('are not taken twice by traces at the same time', async () => {
    const all = await Promise.all(Array.from({ length: 8 }, () => take('1.1.1.1')));
    expect(all.filter((giveBack) => giveBack !== null)).toHaveLength(3);
  });

  it('count one IPv6 home as one address, name none in a key, and forget it in time', async () => {
    expect(await use(3, '2001:db8:12:3400::1')).toBe(3);
    expect(await take('2001:db8:12:3400:ffff::9')).toBeNull();
    expect(await left('2001:db8:12:3401::1')).toBe(3);
    const keys = await redis.keys('photoTrace:free:*');
    expect(keys).toHaveLength(1);
    expect(keys[0]).not.toContain('2001');
    expect(await redis.ttl(keys[0] ?? '')).toBeGreaterThan(80 * 24 * 60 * 60);
  });

  it('are no second three for a maker who signs in, but one a day of the account', async () => {
    expect(await use(3, '1.1.1.1')).toBe(3);
    expect(await use(3, '1.1.1.1', 'a')).toBe(1);
    expect(await left('1.1.1.1')).toBe(0);
  });

  it('go on with the starting ones that the address still has', async () => {
    expect(await use(2, '1.1.1.1')).toBe(2);
    expect(await left('1.1.1.1', 'a')).toBe(1);
  });

  it('count for the account on any address, with no end', async () => {
    expect(await use(3, '1.1.1.1', 'a')).toBe(3);
    expect(await left('2.2.2.2', 'a')).toBe(0);
    expect(await left('2.2.2.2')).toBe(3);
    expect(await redis.ttl(userCreditsKey('traces-test-a'))).toBe(-1);
    nextDay();
    expect(await left('2.2.2.2', 'a')).toBe(1);
  });

  it('are at most four a day for the accounts of one address', async () => {
    await use(3, '1.1.1.1');
    nextDay();
    let taken = 0;
    for (const id of ['a', 'b', 'c', 'd', 'e']) taken += await use(2, '1.1.1.1', id);
    expect(taken).toBe(4);
    expect(await left('1.1.1.1')).toBe(0);
  });

  it('come back, a starting one and the one of the day, to the day that took them', async () => {
    const start = await take('1.1.1.1', 'a');
    await start?.();
    expect(await left('1.1.1.1', 'a')).toBe(3);
    await use(3, '1.1.1.1', 'a');
    nextDay();
    const day = await take('1.1.1.1', 'a');
    expect(await left('1.1.1.1', 'a')).toBe(0);
    await day?.();
    expect(await left('1.1.1.1', 'a')).toBe(1);
    const late = await take('1.1.1.1', 'a');
    nextDay();
    await use(1, '1.1.1.1', 'a');
    await late?.();
    expect(await left('1.1.1.1', 'a')).toBe(0);
  });

  it('make no record for an account that was deleted while its trace ran', async () => {
    const giveBack = await take('1.1.1.1', 'a');
    await redis.del(userCreditsKey('traces-test-a'));
    await giveBack?.();
    expect(await redis.exists(userCreditsKey('traces-test-a'))).toBe(0);
  });

  it('do not fail the reply when the one of a trace cannot come back', async () => {
    const giveBack = await take('1.1.1.1');
    vi.spyOn(redis, 'eval').mockRejectedValueOnce(new Error('redis down'));
    await expect(giveBack?.()).resolves.toBeUndefined();
    expect(await left('1.1.1.1')).toBe(2);
  });

  it('have no limit for staff, and need the count in production', async () => {
    vi.stubEnv('APP_ASSISTANT_STAFF', 'traces-test-a');
    expect(await use(6, '1.1.1.1', 'a')).toBe(6);
    expect(await freeTracesLeft(at('1.1.1.1', 'a'))).toBeNull();
    mocks.redis = null;
    expect(await take('1.1.1.1')).not.toBeNull();
    vi.stubEnv('VERCEL_ENV', 'production');
    await expect(take('1.1.1.1')).rejects.toThrow('count failed');
  });
});
