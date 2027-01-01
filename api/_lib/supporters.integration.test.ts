/**
 * A repeat Ko-fi payment against a real Redis.
 *
 * The webhook unit suite emulates the compare-and-set in JS, which proves the
 * intended semantics only. These run the script.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Redis } from 'ioredis';
import { recordPayment, type SupporterRecord } from './supporters.js';
import {
  supportersDonorsKey,
  supportersMessageKey,
  supportersPaymentsKey,
  supportersTotalsKey,
} from './redisKeys.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

// A bare `describe` that never runs reads as a pass; fail loudly in CI instead.
if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

describe.skipIf(!REDIS_TEST_URL)('recordPayment (real Redis)', () => {
  let redis: Redis;
  const FIELD = 'donor-1';
  const MESSAGE = supportersMessageKey('m-1');
  const totals = (): Promise<Record<string, string>> => redis.hgetall(supportersTotalsKey());
  let payments = 0;
  /** A payment of its own from the one donor. */
  const pay = (client: Redis, record: SupporterRecord): Promise<boolean> =>
    recordPayment(client, supportersMessageKey(`pay-${++payments}`), {
      donor: { field: FIELD, record },
      paid: null,
    });
  const stored = async (): Promise<unknown> =>
    JSON.parse((await redis.hget(supportersDonorsKey(), FIELD)) ?? 'null');

  /** Runs `edit` right after each read, as a self-service save racing the webhook would. */
  function racing(edit: (reads: number) => string): Redis {
    let reads = 0;
    return new Proxy(redis, {
      get(target, prop, receiver) {
        if (prop !== 'hget') return Reflect.get(target, prop, receiver) as unknown;
        return async (key: string, field: string) => {
          const seen = await target.hget(key, field);
          reads += 1;
          await target.hset(key, field, edit(reads));
          return seen;
        };
      },
    });
  }

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
  });

  afterAll(async () => {
    await redis.quit();
  });

  beforeEach(async () => {
    await redis.flushdb();
  });

  it('creates the record on a first payment', async () => {
    await pay(redis, { name: 'Jo', joinedAt: '2026-07-01T00:00:00.000Z' });
    expect(await stored()).toEqual({ n: 'Jo', t: '2026-07-01T00:00:00.000Z' });
  });

  it('merges a repeat payment into the stored record', async () => {
    await pay(redis, {
      name: 'Jo',
      joinedAt: '2026-07-01T00:00:00.000Z',
      message: 'first words',
    });
    await pay(redis, { name: 'Jo', joinedAt: '2026-09-01T00:00:00.000Z' });
    expect(await stored()).toEqual({ n: 'Jo', t: '2026-07-01T00:00:00.000Z', m: 'first words' });
  });

  it('re-reads instead of overwriting an edit that lands mid-merge', async () => {
    await redis.hset(supportersDonorsKey(), FIELD, JSON.stringify({ n: 'Jo', t: '2026-07-01' }));
    const client = racing(() => JSON.stringify({ n: 'Jo E.', t: '2026-07-01' }));
    await pay(client, { name: 'Jo', joinedAt: '2026-09-01', message: 'more' });
    expect(await stored()).toEqual({ n: 'Jo E.', t: '2026-07-01', m: 'more' });
  });

  it('still records the payment when every attempt loses the race', async () => {
    await redis.hset(supportersDonorsKey(), FIELD, JSON.stringify({ n: 'Jo', t: '2026-07-01' }));
    const client = racing((reads) => JSON.stringify({ n: `Edit ${reads}`, t: '2026-07-01' }));
    await pay(client, { name: 'Jo', joinedAt: '2026-09-01', message: 'more' });
    expect(await stored()).toMatchObject({ m: 'more' });
  });

  it('records a payment once, however often it is delivered', async () => {
    const payment = {
      donor: { field: FIELD, record: { name: 'Jo', joinedAt: '2026-07-01' } },
      paid: { currency: 'USD', amountMinor: 500 },
    };
    const results = await Promise.all([1, 2, 3].map(() => recordPayment(redis, MESSAGE, payment)));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(await totals()).toEqual({ USD: '500' });
    expect(await redis.ttl(MESSAGE)).toBeGreaterThan(0);
  });

  it('writes nothing when the total cannot take the amount, so a retry records it', async () => {
    const payment = {
      donor: { field: FIELD, record: { name: 'Jo' } },
      paid: { currency: 'USD', amountMinor: 500 },
    };
    await redis.hset(supportersTotalsKey(), 'USD', 'broken');
    await expect(recordPayment(redis, MESSAGE, payment)).rejects.toThrow('not an integer');
    expect(await stored()).toBeNull();

    await redis.del(supportersTotalsKey());
    expect(await recordPayment(redis, MESSAGE, payment)).toBe(true);
    expect(await totals()).toEqual({ USD: '500' });
  });

  it('leaves a cleared message cleared when the payment comes again', async () => {
    const payment = { donor: { field: FIELD, record: { name: 'Jo', message: 'hi' } }, paid: null };
    await recordPayment(redis, MESSAGE, payment);
    await redis.hset(supportersDonorsKey(), FIELD, JSON.stringify({ n: 'Jo' }));
    expect(await recordPayment(redis, MESSAGE, payment)).toBe(false);
    expect(await stored()).toEqual({ n: 'Jo' });
  });

  it('counts the payment of a giver in the same step, one time for all its deliveries', async () => {
    const payment = { donor: null, paid: null, counted: FIELD };
    const all = await Promise.all([1, 2, 3].map(() => recordPayment(redis, MESSAGE, payment)));
    expect(all.filter(Boolean)).toHaveLength(1);
    await recordPayment(redis, supportersMessageKey('another'), payment);
    expect(await redis.hgetall(supportersPaymentsKey())).toEqual({ [FIELD]: '2' });
  });

  it('counts nothing for a payment that names no giver', async () => {
    await recordPayment(redis, MESSAGE, { donor: null, paid: null });
    expect(await redis.exists(supportersPaymentsKey())).toBe(0);
  });

  it('marks a payment with no donor and no known amount, and writes nothing else', async () => {
    expect(await recordPayment(redis, MESSAGE, { donor: null, paid: null })).toBe(true);
    expect(await recordPayment(redis, MESSAGE, { donor: null, paid: null })).toBe(false);
    expect(await totals()).toEqual({});
    expect(await stored()).toBeNull();
  });
});
