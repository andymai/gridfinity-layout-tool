/**
 * A hand grant goes through the ledger's Lua scripts, which a fake cannot run.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Redis } from 'ioredis';
import { creditPaymentKey, kofiRewardsKey, userCreditsKey, userProfileKey } from '../redisKeys.js';
import { deriveDonorCandidates } from '../supporterLink.js';
import type { KofiPayload } from '../supporters.js';
import { claimKofiRewards, kofiPaymentId, rewardKofiPayment } from './kofiRewards.js';
import { handGrant, handGrantLines, type HandGrant } from './handGrant.js';
import { supporterOf } from './ledger.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const USER = 'hand-grant-test-user';
const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

vi.mock('../serverEvents.js', () => ({ captureServerEvent: vi.fn() }));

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

  describe('for a Ko-fi payment', () => {
    const OTHER = 'hand-grant-other-user';
    const kofi = 'tx-hand-1';
    const payment: KofiPayload = {
      verification_token: 'token',
      message_id: 'm-1',
      kofi_transaction_id: kofi,
      type: 'Donation',
      email: 'jo@example.com',
      amount: '21.00',
      currency: 'USD',
    };
    const donors = (): string[] => deriveDonorCandidates(['jo@example.com']);
    const signIn = (userId: string): Promise<unknown> =>
      redis.set(
        userProfileKey(userId),
        JSON.stringify({ userId, donorCandidates: donors(), donorCandidatesVerified: true })
      );

    beforeEach(async () => {
      vi.stubEnv('TOKEN_SALT', 'salt');
      await redis.del(userCreditsKey(OTHER), userProfileKey(OTHER), kofiRewardsKey(donors()[0]));
    });
    afterEach(() => vi.unstubAllEnvs());

    it('uses the id that the reward of the payment has in the ledger', async () => {
      const { steps } = await handGrant(redis, request({ key: undefined, kofi }), NOW);
      expect(steps).toEqual([{ what: 'days', id: kofiPaymentId(payment), outcome: 'added' }]);
    });

    it('leaves nothing for the reward that comes after it', async () => {
      await handGrant(redis, request({ key: undefined, kofi }), NOW);
      const held = await account();
      await signIn(USER);
      await rewardKofiPayment(redis, payment, NOW);
      expect(await claimKofiRewards(redis, USER, NOW)).toBe(0);
      expect(await redis.hlen(kofiRewardsKey(donors()[0]))).toBe(0);
      expect(await account()).toMatchObject(held);
      expect((await supporterOf(redis, USER, NOW))?.until).toBe(NOW + 30 * DAY);
    });

    it('gives one time when the reward waits, also for the account that signs in later', async () => {
      await rewardKofiPayment(redis, payment, NOW);
      const first = await handGrant(redis, request({ key: undefined, kofi }), NOW);
      expect(first.steps[0]?.outcome).toBe('added');
      await signIn(OTHER);
      expect(await claimKofiRewards(redis, OTHER, NOW)).toBe(0);
      expect(await supporterOf(redis, OTHER, NOW)).toBeNull();
      await signIn(USER);
      expect(await claimKofiRewards(redis, USER, NOW)).toBe(0);
      expect((await supporterOf(redis, USER, NOW))?.until).toBe(NOW + 30 * DAY);
    });

    it('is known when the reward landed first', async () => {
      await signIn(USER);
      await rewardKofiPayment(redis, payment, NOW);
      await claimKofiRewards(redis, USER, NOW);
      const held = await account();
      const { steps } = await handGrant(redis, request({ key: undefined, kofi, days: 90 }), NOW);
      expect(steps[0]?.outcome).toBe('known');
      expect(await account()).toEqual(held);
    });

    it('refuses days and an allowance for one payment, and a grant with no name', async () => {
      const both = request({ key: undefined, kofi, allowanceMicroUsd: 1_000_000 });
      await expect(handGrant(redis, both, NOW)).rejects.toThrow('one of days and allowance');
      await expect(handGrant(redis, request({ key: undefined }), NOW)).rejects.toThrow('key');
    });
  });

  it('says that another account has what a key gave', async () => {
    const OTHER = 'hand-grant-other-user';
    await redis.set(userProfileKey(OTHER), '{}');
    await redis.del(userCreditsKey(OTHER));
    await handGrant(redis, request({ userId: OTHER }), NOW);
    for (const dryRun of [true, false]) {
      const again = request({ dryRun });
      const report = await handGrant(redis, again, NOW);
      expect(report.steps[0]?.outcome).toBe('known-other');
      expect(handGrantLines(again, report)[2]).toBe(
        'days (manual-receipt-1-days): known, this key gave it to another account before: nothing changed for this one'
      );
    }
    expect(await account()).toEqual({});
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
