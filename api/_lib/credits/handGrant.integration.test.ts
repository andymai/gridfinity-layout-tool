/**
 * A hand grant goes through the ledger's Lua scripts, which a fake cannot run.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import { creditPaymentKey, userCreditsKey, userProfileKey } from '../redisKeys.js';
import { handGrant, handGrantLines, type HandGrant } from './handGrant.js';
import { supporterOf } from './ledger.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const USER = 'hand-grant-test-user';
const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

describe.skipIf(!REDIS_TEST_URL)('a grant by hand (real Redis)', () => {
  let redis: Redis;
  const request = (over: Partial<HandGrant> = {}): HandGrant => ({
    userId: USER,
    key: 'receipt-1',
    days: 30,
    allowanceMicroUsd: 0,
    monthly: false,
    dryRun: false,
    ...over,
  });
  const account = (): Promise<Record<string, string>> => redis.hgetall(userCreditsKey(USER));

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
  });

  afterAll(async () => {
    await redis.quit();
  });

  beforeEach(async () => {
    const payments = await redis.keys(creditPaymentKey('*'));
    await redis.del(userCreditsKey(USER), ...payments);
    await redis.set(userProfileKey(USER), '{}');
  });

  it('adds days as a payment for them does, after the ones that run', async () => {
    const first = await handGrant(redis, request(), NOW);
    expect(first.steps).toEqual([{ what: 'days', id: 'manual-receipt-1-days', outcome: 'added' }]);
    expect(first.before).toBeNull();
    expect(first.after?.until).toBe(NOW + 30 * DAY);
    const second = await handGrant(redis, request({ key: 'receipt-2', days: 7 }), NOW);
    expect(second.before?.until).toBe(NOW + 30 * DAY);
    expect(second.after?.until).toBe(NOW + 37 * DAY);
  });

  it('adds an allowance as a gift does, with no days, or with the time of a member', async () => {
    const gift = await handGrant(redis, request({ days: 0, allowanceMicroUsd: 2_000_000 }), NOW);
    expect(gift.steps).toEqual([
      { what: 'allowance', id: 'manual-receipt-1-allowance', outcome: 'added' },
    ]);
    expect(gift.after).toMatchObject({ noEnd: true, allowanceMicroUsd: 2_000_000 });
    const member = await handGrant(
      redis,
      request({ key: 'receipt-2', days: 0, allowanceMicroUsd: 500_000, monthly: true }),
      NOW
    );
    expect(member.after).toMatchObject({ member: true, allowanceMicroUsd: 2_500_000 });
  });

  it('gives days and an allowance under one key, each one time', async () => {
    const both = request({ allowanceMicroUsd: 1_000_000 });
    expect((await handGrant(redis, both, NOW)).steps.map((step) => step.outcome)).toEqual([
      'added',
      'added',
    ]);
    const held = await account();
    const again = await handGrant(redis, both, NOW + DAY);
    expect(again.steps.map((step) => step.outcome)).toEqual(['known', 'known']);
    expect(await account()).toEqual(held);
  });

  it('writes nothing in a dry run, and says what a run would do', async () => {
    const dry = await handGrant(redis, request({ dryRun: true }), NOW);
    expect(dry.steps).toEqual([
      { what: 'days', id: 'manual-receipt-1-days', outcome: 'would-add' },
    ]);
    expect(dry.after).toBeNull();
    expect(await account()).toEqual({});
    expect(await redis.exists(creditPaymentKey('manual-receipt-1-days'))).toBe(0);

    await handGrant(redis, request(), NOW);
    const known = await handGrant(redis, request({ dryRun: true }), NOW);
    expect(known.steps[0]?.outcome).toBe('known');
  });

  it('gives nothing to an account that does not exist, and leaves the key free', async () => {
    await redis.del(userProfileKey(USER));
    const none = await handGrant(redis, request(), NOW);
    expect(none).toMatchObject({ account: false, steps: [] });
    expect(await redis.exists(creditPaymentKey('manual-receipt-1-days'))).toBe(0);

    await redis.set(userProfileKey(USER), '{}');
    expect((await handGrant(redis, request(), NOW)).steps[0]?.outcome).toBe('added');
  });

  it('is no payment in the count of payments', async () => {
    await handGrant(redis, request({ allowanceMicroUsd: 1_000_000 }), NOW);
    expect(await redis.hget(userCreditsKey(USER), 'supporterPayments')).toBeNull();
  });

  it('prints the account, each step and the state, with no more of the account', async () => {
    const lines = handGrantLines(request(), await handGrant(redis, request(), NOW));
    expect(lines).toEqual([
      `Account ${USER}`,
      'Before: no Supporter',
      'days (manual-receipt-1-days): added',
      `After: Supporter until ${new Date(NOW + 30 * DAY).toISOString()}, allowance $1.50`,
    ]);
    const dry = request({ key: 'receipt-2', days: 0, allowanceMicroUsd: 250_000, dryRun: true });
    expect(handGrantLines(dry, await handGrant(redis, dry, NOW))).toEqual([
      `Account ${USER}`,
      `Before: Supporter until ${new Date(NOW + 30 * DAY).toISOString()}, allowance $1.50`,
      'allowance (manual-receipt-2-allowance): would add',
      'Dry run: nothing was written.',
    ]);
    await redis.del(userProfileKey(USER));
    expect(handGrantLines(request(), await handGrant(redis, request(), NOW))).toEqual([
      `Account ${USER}`,
      'No such account: nothing was written.',
    ]);
    await redis.set(userProfileKey(USER), '{}');
    const open = request({ key: 'receipt-3', days: 0, allowanceMicroUsd: 250_000 });
    await redis.del(userCreditsKey(USER));
    expect(handGrantLines(open, await handGrant(redis, open, NOW)).at(-1)).toBe(
      'After: Supporter with no end, allowance $0.25'
    );
    expect(await supporterOf(redis, USER, NOW)).toMatchObject({ noEnd: true });
  });
});
