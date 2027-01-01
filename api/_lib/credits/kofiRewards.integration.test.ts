/**
 * The races of a Ko-fi reward with the deletion of its account, and the life
 * of a reward that waits, against a real Redis.
 *
 * Requires REDIS_TEST_URL.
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
import { GIFT_SUPPORTER_DAYS, KOFI } from './economy.js';
import {
  claimKofiRewards,
  kofiPaymentId,
  kofiRewardWaits,
  rewardKofiPayment,
} from './kofiRewards.js';
import { forgetLedger, grantDays, supporterOf } from './ledger.js';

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
    await forgetLedger(redis, userId);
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

  describe('for a list of a sign-in before the mark', () => {
    /** A profile as a sign-in wrote it before the mark: the provider, and the addresses in their order. */
    const signedInWith = (provider: 'google' | 'github', ...emails: string[]): Promise<unknown> =>
      redis.set(
        userProfileKey(USER),
        JSON.stringify({
          userId: USER,
          provider,
          email: emails[0],
          donorCandidates: deriveDonorCandidates(emails),
        })
      );
    const mustSignInAgain = async (userId = USER): Promise<boolean> =>
      kofiRewardWaits(redis, await redis.get(userProfileKey(userId)), NOW);

    it('gives a Google account its reward with no new sign-in', async () => {
      await rewardKofiPayment(redis, payment(), NOW);
      await signedInWith('google', EMAIL);
      expect(await claimKofiRewards(redis, USER, NOW)).toBe(1);
      expect((await supporterOf(redis, USER, NOW))?.until).toBe(NOW + 30 * DAY);
      expect(await waiting()).toBe(0);
      expect(await mustSignInAgain()).toBe(false);
    });

    it('gives a Google account that the wall knows its reward at once', async () => {
      await signedInWith('google', EMAIL);
      await redis.set(supportersLinkKey(deriveDonorCandidates([EMAIL])[0]), USER);
      await rewardKofiPayment(redis, payment(), NOW);
      expect((await supporterOf(redis, USER, NOW))?.until).toBe(NOW + 30 * DAY);
      expect(await waiting()).toBe(0);
    });

    it('gives nothing for the first address of a GitHub account, and says to sign in again', async () => {
      await rewardKofiPayment(redis, payment(), NOW);
      await signedInWith('github', EMAIL, 'second@example.com');
      expect(await claimKofiRewards(redis, USER, NOW)).toBe(0);
      expect(await supporterOf(redis, USER, NOW)).toBeNull();
      expect(await waiting()).toBe(1);
      expect(await mustSignInAgain()).toBe(true);

      await signIn(USER);
      expect(await mustSignInAgain()).toBe(false);
      expect(await claimKofiRewards(redis, USER, NOW)).toBe(1);
      expect(await claimKofiRewards(redis, USER, NOW)).toBe(0);
      expect((await supporterOf(redis, USER, NOW))?.until).toBe(NOW + 30 * DAY);
      expect(await mustSignInAgain()).toBe(false);
    });

    it('does not say to sign in again after a sign-in that could not ask which addresses are verified', async () => {
      await rewardKofiPayment(redis, payment(), NOW);
      await signedInWith('github', EMAIL);
      expect(await mustSignInAgain()).toBe(true);
      const stored = JSON.parse((await redis.get(userProfileKey(USER))) ?? '{}') as object;
      await redis.set(userProfileKey(USER), JSON.stringify({ ...stored, emailsUnknown: true }));
      expect(await mustSignInAgain()).toBe(false);
      expect(await claimKofiRewards(redis, USER, NOW)).toBe(0);
      expect(await waiting()).toBe(1);
    });

    it('gives a GitHub account the reward of an address after the first', async () => {
      await rewardKofiPayment(redis, payment(), NOW);
      await signedInWith('github', 'public@example.com', EMAIL);
      expect(await mustSignInAgain()).toBe(false);
      expect(await claimKofiRewards(redis, USER, NOW)).toBe(1);
      expect((await supporterOf(redis, USER, NOW))?.until).toBe(NOW + 30 * DAY);
    });

    it('gives nothing for a list with no provider, and says to sign in again', async () => {
      await rewardKofiPayment(redis, payment(), NOW);
      await signedInBefore(USER);
      expect(await claimKofiRewards(redis, USER, NOW)).toBe(0);
      expect(await mustSignInAgain()).toBe(true);
    });

    it('tells no account of a reward for an address that is not in its list', async () => {
      await rewardKofiPayment(redis, payment(), NOW);
      await signedInWith('github', 'other@example.com');
      expect(await mustSignInAgain()).toBe(false);
      await redis.set(supportersLinkKey(deriveDonorCandidates([EMAIL])[0]), USER);
      expect(await mustSignInAgain()).toBe(false);
      expect(await kofiRewardWaits(redis, null, NOW)).toBe(false);
      expect(await kofiRewardWaits(redis, 'no json', NOW)).toBe(false);
    });

    it('says nothing of a reward that waited too long, or that nothing can read', async () => {
      await rewardKofiPayment(redis, payment(), NOW);
      await signedInWith('github', EMAIL);
      expect(await kofiRewardWaits(redis, await redis.get(userProfileKey(USER)), NOW)).toBe(true);
      const late = NOW + (KOFI.waitDays + 1) * DAY;
      expect(await kofiRewardWaits(redis, await redis.get(userProfileKey(USER)), late)).toBe(false);
      await redis.del(waitKey());
      await redis.hset(waitKey(), 'kofi-x', 'no json');
      expect(await mustSignInAgain()).toBe(false);
    });

    it('says nothing of a reward that a grant by hand gave already', async () => {
      const gift = payment();
      await rewardKofiPayment(redis, gift, NOW);
      await signedInWith('github', EMAIL);
      await grantDays(redis, { id: kofiPaymentId(gift), userId: USER, days: 30 }, NOW);
      expect(await mustSignInAgain()).toBe(false);
    });
  });

  describe('for a reward that lands after its payment', () => {
    const member = { type: 'Subscription', is_subscription_payment: true, amount: '5.00' } as const;

    it('counts the time of a member from the payment', async () => {
      await rewardKofiPayment(redis, payment(member), NOW);
      await signIn(USER);
      const later = NOW + 10 * DAY;
      expect(await claimKofiRewards(redis, USER, later)).toBe(1);
      expect(await supporterOf(redis, USER, later)).toMatchObject({
        until: NOW + GIFT_SUPPORTER_DAYS * DAY,
        member: true,
        allowanceMicroUsd: 2_277_500,
      });
    });

    it('gives a member whose time is over the money, and no time', async () => {
      await rewardKofiPayment(redis, payment(member), NOW);
      await signIn(USER);
      const later = NOW + 200 * DAY;
      expect(await claimKofiRewards(redis, USER, later)).toBe(1);
      expect(await supporterOf(redis, USER, later)).toBeNull();
      expect(await redis.hmget(userCreditsKey(USER), 'givenLeft', 'giftLeft')).toEqual([
        '2277500',
        '0',
      ]);
      // The money is there for the time that the next payment gives.
      await rewardKofiPayment(redis, payment(member), later);
      expect(await claimKofiRewards(redis, USER, later)).toBe(1);
      expect(await supporterOf(redis, USER, later)).toMatchObject({
        until: later + GIFT_SUPPORTER_DAYS * DAY,
        allowanceMicroUsd: 4_555_000,
      });
    });

    it('gives the days of a gift from when it lands, for as long as it waits', async () => {
      await rewardKofiPayment(redis, payment(), NOW);
      await signIn(USER);
      const later = NOW + KOFI.waitDays * DAY;
      expect(await claimKofiRewards(redis, USER, later)).toBe(1);
      expect((await supporterOf(redis, USER, later))?.until).toBe(later + 30 * DAY);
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
