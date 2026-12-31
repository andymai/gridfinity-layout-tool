/**
 * The races of a Ko-fi reward with the deletion of its account, and the life
 * of a reward that waits, against a real Redis.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Redis } from 'ioredis';
import {
  creditPaymentKey,
  kofiRewardsKey,
  supportersLinkKey,
  userCreditsKey,
  userProfileKey,
} from '../redisKeys.js';
import { deriveDonorCandidates } from '../supporterLink.js';
import type { KofiPayload } from '../supporters.js';
import { KOFI } from './economy.js';
import { claimKofiRewards, kofiPaymentId, rewardKofiPayment } from './kofiRewards.js';
import { forgetCredits, supporterOf } from './ledger.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

vi.mock('../serverEvents.js', () => ({ captureServerEvent: vi.fn() }));

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2027-01-10T12:00:00.000Z');
const USER = 'kofi-race-user';
const EMAIL = 'jo@example.com';

let payments = 0;
const payment = (over: Partial<KofiPayload> = {}): KofiPayload => {
  payments += 1;
  return {
    verification_token: 'token',
    message_id: `m-${payments}`,
    kofi_transaction_id: `tx-${payments}`,
    type: 'Donation',
    email: EMAIL,
    amount: '21.00',
    currency: 'USD',
    ...over,
  };
};

type Call = (...args: unknown[]) => unknown;

/** The client, with `around` in the place of the calls of one command. */
function hooked(
  redis: Redis,
  command: string,
  around: (run: () => Promise<unknown>, nth: number) => Promise<unknown>
): Redis {
  let calls = 0;
  return new Proxy(redis, {
    get(target, name, receiver) {
      const real = Reflect.get(target, name, receiver) as unknown;
      if (name !== command || typeof real !== 'function') return real;
      return (...args: unknown[]) => {
        calls += 1;
        return around(async () => (real as Call).apply(target, args), calls);
      };
    },
  });
}

describe.skipIf(!REDIS_TEST_URL)('a Ko-fi reward beside other requests (real Redis)', () => {
  let redis: Redis;
  const waitKey = (): string => kofiRewardsKey(deriveDonorCandidates([EMAIL])[0]);
  const signIn = (userId: string): Promise<unknown> =>
    redis.set(
      userProfileKey(userId),
      JSON.stringify({
        userId,
        donorCandidates: deriveDonorCandidates([EMAIL]),
        donorCandidatesVerified: true,
      })
    );
  /** A profile of a sign-in before the list held verified addresses only. */
  const signedInBefore = (userId: string): Promise<unknown> =>
    redis.set(
      userProfileKey(userId),
      JSON.stringify({ userId, donorCandidates: deriveDonorCandidates([EMAIL]) })
    );
  /** The steps of `api/sync/account.ts` that touch the ledger. */
  const deleteAccount = async (userId: string): Promise<void> => {
    await redis.del(userProfileKey(userId));
    await forgetCredits(redis, userId);
  };
  const waiting = (): Promise<number> => redis.hlen(waitKey());

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
  });
  afterAll(async () => {
    await redis.quit();
  });
  beforeEach(async () => {
    await redis.flushdb();
    vi.stubEnv('TOKEN_SALT', 'salt');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('leaves nothing of an account that is deleted while its reward lands', async () => {
    await rewardKofiPayment(redis, payment(), NOW);
    await signIn(USER);
    // The deletion comes after the ledger took the reward, before the mark of it.
    const racing = hooked(redis, 'hdel', async (run) => {
      await deleteAccount(USER);
      return run();
    });
    await claimKofiRewards(racing, USER, NOW);
    expect(await redis.exists(userCreditsKey(USER))).toBe(0);
  });

  it('keeps a reward that waits when two requests of an account meet its deletion', async () => {
    const gift = payment();
    await rewardKofiPayment(redis, gift, NOW);
    await signIn(USER);
    // The second request read the profile before it went.
    const profile = await redis.get(userProfileKey(USER));
    const stale = hooked(
      hooked(redis, 'exists', () => Promise.resolve(1)),
      'get',
      () => Promise.resolve(profile)
    );
    const first = hooked(redis, 'eval', async (run, nth) => {
      if (nth !== 1) return run();
      await redis.del(userProfileKey(USER));
      const granted = await run();
      await claimKofiRewards(stale, USER, NOW);
      return granted;
    });
    expect(await claimKofiRewards(first, USER, NOW)).toBe(0);
    expect(await waiting()).toBe(1);
    expect(await redis.exists(creditPaymentKey(kofiPaymentId(gift)))).toBe(0);

    await signIn('next-account');
    expect(await claimKofiRewards(redis, 'next-account', NOW)).toBe(1);
    expect((await supporterOf(redis, 'next-account', NOW))?.until).toBe(NOW + 30 * DAY);
  });

  describe('for a list of addresses that no sign-in verified', () => {
    it('gives nothing, and the reward waits on', async () => {
      await rewardKofiPayment(redis, payment(), NOW);
      await signedInBefore(USER);
      expect(await claimKofiRewards(redis, USER, NOW)).toBe(0);
      expect(await supporterOf(redis, USER, NOW)).toBeNull();
      expect(await waiting()).toBe(1);
    });

    it('gives nothing through the name on the wall either', async () => {
      await signedInBefore(USER);
      await redis.set(supportersLinkKey(deriveDonorCandidates([EMAIL])[0]), USER);
      await rewardKofiPayment(redis, payment(), NOW);
      expect(await supporterOf(redis, USER, NOW)).toBeNull();
      expect(await waiting()).toBe(1);
    });

    it('gives the reward at the next sign-in, which verifies the list', async () => {
      await signedInBefore(USER);
      await rewardKofiPayment(redis, payment(), NOW);
      await signIn(USER);
      expect(await claimKofiRewards(redis, USER, NOW)).toBe(1);
      expect((await supporterOf(redis, USER, NOW))?.until).toBe(NOW + 30 * DAY);
    });

    it('gives nothing to the account on the wall for an address that is not in its list', async () => {
      await redis.set(
        userProfileKey(USER),
        JSON.stringify({
          userId: USER,
          donorCandidates: deriveDonorCandidates(['other@example.com']),
          donorCandidatesVerified: true,
        })
      );
      await redis.set(supportersLinkKey(deriveDonorCandidates([EMAIL])[0]), USER);
      await rewardKofiPayment(redis, payment(), NOW);
      expect(await supporterOf(redis, USER, NOW)).toBeNull();
      expect(await waiting()).toBe(1);
    });
  });

  it('adds the half of each payment that waited', async () => {
    const member = { type: 'Subscription', is_subscription_payment: true, amount: '5.00' } as const;
    await rewardKofiPayment(redis, payment(member), NOW);
    await rewardKofiPayment(redis, payment(member), NOW + 30 * DAY);
    await signIn(USER);
    expect(await claimKofiRewards(redis, USER, NOW + 31 * DAY)).toBe(2);
    expect((await supporterOf(redis, USER, NOW + 31 * DAY))?.allowanceMicroUsd).toBe(4_555_000);
  });

  it('drops a reward that waited too long when a new payment of its giver comes', async () => {
    const member = { type: 'Subscription', is_subscription_payment: true, amount: '5.00' } as const;
    const last = NOW + 35 * 30 * DAY;
    for (let month = 0; month < 36; month++) {
      await rewardKofiPayment(redis, payment(member), NOW + month * 30 * DAY);
    }
    const entries = Object.values(await redis.hgetall(waitKey()));
    const ages = entries.map((raw) => last - (JSON.parse(raw) as { at: number }).at);
    expect(Math.max(...ages)).toBeLessThanOrEqual(KOFI.waitDays * DAY);
    expect(entries).toHaveLength(13);
  });
});
