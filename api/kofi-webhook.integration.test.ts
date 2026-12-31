/**
 * What a Ko-fi payment gives an account, against a real Redis: the ledger and
 * the wait for an account are Lua scripts.
 *
 * Requires REDIS_TEST_URL.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { Redis } from 'ioredis';
import { ALLOWANCE, GIFT_SUPPORTER_DAYS, KOFI, USE_MICRO_USD } from './_lib/credits/economy.js';
import { claimKofiRewards } from './_lib/credits/kofiRewards.js';
import { forgetLedger, supporterOf, takeAllowance } from './_lib/credits/ledger.js';
import {
  kofiRewardsKey,
  supportersDonorsKey,
  supportersLinkKey,
  supportersPaymentsKey,
  supportersTotalsKey,
  userProfileKey,
} from './_lib/redisKeys.js';
import { deriveDonorCandidates } from './_lib/supporterLink.js';
import handler from './kofi-webhook.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const mocks = vi.hoisted(() => ({ redis: null as Redis | null, captureServerEvent: vi.fn() }));

vi.mock('./_lib/serverEvents.js', () => ({ captureServerEvent: mocks.captureServerEvent }));
vi.mock('./_lib/rateLimit.js', () => ({
  checkRateLimit: () => Promise.resolve({ allowed: true, remaining: 59, resetAt: 0 }),
  getRedis: () => mocks.redis,
  getClientIP: () => '203.0.113.1',
}));

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2027-01-10T12:00:00.000Z');
const USER = 'kofi-test-user';
const EMAIL = 'jo@example.com';
const donorOf = (email: string): string => deriveDonorCandidates([email])[0];

let deliveries = 0;
const payment = (over: Record<string, unknown> = {}): Record<string, unknown> => {
  deliveries += 1;
  return {
    verification_token: 'right-token',
    message_id: `m-${deliveries}`,
    kofi_transaction_id: `tx-${deliveries}`,
    type: 'Donation',
    from_name: 'Jo Example',
    email: EMAIL,
    is_public: true,
    amount: '21.00',
    currency: 'USD',
    is_subscription_payment: false,
    ...over,
  };
};
const monthly = (amount: string, over: Record<string, unknown> = {}): Record<string, unknown> =>
  payment({ type: 'Subscription', is_subscription_payment: true, amount, ...over });

async function deliver(data: Record<string, unknown>): Promise<number> {
  let status = 0;
  const res = {
    status(code: number) {
      status = code;
      return res;
    },
    json: () => res,
    setHeader: () => res,
    end: () => res,
  };
  const req = {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: { data: JSON.stringify(data) },
  };
  await handler(req as unknown as VercelRequest, res as unknown as VercelResponse);
  return status;
}

describe.skipIf(!REDIS_TEST_URL)('the reward of a Ko-fi payment (real Redis)', () => {
  let redis: Redis;
  /** An account that signed in with these verified addresses. */
  const signIn = (userId: string, ...emails: string[]): Promise<unknown> =>
    redis.set(
      userProfileKey(userId),
      JSON.stringify({
        userId,
        donorCandidates: deriveDonorCandidates(emails),
        donorCandidatesVerified: true,
      })
    );
  /** The account that the wall knows as this giver. */
  const link = (userId: string, email = EMAIL): Promise<unknown> =>
    redis.set(supportersLinkKey(donorOf(email)), userId);
  const supporter = (userId = USER) => supporterOf(redis, userId, Date.now());
  const waiting = (email = EMAIL): Promise<number> => redis.hlen(kofiRewardsKey(donorOf(email)));
  const claim = (userId = USER) => claimKofiRewards(redis, userId);

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
    mocks.redis = redis;
  });

  afterAll(async () => {
    await redis.quit();
  });

  beforeEach(async () => {
    await redis.flushdb();
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    vi.stubEnv('KOFI_VERIFICATION_TOKEN', 'right-token');
    vi.stubEnv('TOKEN_SALT', 'salt');
    vi.stubEnv('AI_ECONOMY', 'v2');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  describe('for an account that the wall knows', () => {
    beforeEach(async () => {
      await signIn(USER, EMAIL);
      await link(USER);
    });

    it.each([
      ['7.00', 7],
      ['21.00', 30],
      ['42.00', 90],
    ])('gives the days of a gift of %s at once', async (amount, days) => {
      expect(await deliver(payment({ amount }))).toBe(200);
      expect(await supporter()).toEqual({
        until: NOW + days * DAY,
        allowanceMicroUsd: ALLOWANCE.startMicroUsd,
        capMicroUsd: ALLOWANCE.capMicroUsd,
        boughtUntil: NOW + days * DAY,
        refillRoomMicroUsd: 0,
        kofiAt: NOW,
      });
      expect(await waiting()).toBe(0);
    });

    it('adds the days of a second gift after the first', async () => {
      await deliver(payment({ amount: '7' }));
      await deliver(payment({ amount: '21' }));
      expect((await supporter())?.until).toBe(NOW + 37 * DAY);
    });

    it('gives a member the time and half of the payment, and no days', async () => {
      await deliver(monthly('10.00'));
      expect(await supporter()).toEqual({
        until: NOW + GIFT_SUPPORTER_DAYS * DAY,
        allowanceMicroUsd: 4_705_000,
        capMicroUsd: 4_705_000,
        member: true,
        kofiAt: NOW,
      });
    });

    it('gives a small gift half of it and no days', async () => {
      await deliver(payment({ amount: '3' }));
      expect(await supporter()).toEqual({
        until: Infinity,
        noEnd: true,
        allowanceMicroUsd: 1_306_500,
        capMicroUsd: ALLOWANCE.capMicroUsd,
        kofiAt: NOW,
      });
      expect((await takeAllowance(redis, USER, USE_MICRO_USD.deep)) !== null).toBe(true);
    });

    it('marks the first payment of a membership as news, and not the next ones', async () => {
      await deliver(monthly('5'));
      vi.setSystemTime(NOW + 30 * DAY);
      await deliver(monthly('5'));
      expect(await supporter()).toMatchObject({ member: true, kofiAt: NOW });
      // A member who pays again after the time ended is thanked no second time.
      vi.setSystemTime(NOW + 120 * DAY);
      await deliver(monthly('5'));
      expect(await supporter()).toMatchObject({
        until: NOW + (120 + GIFT_SUPPORTER_DAYS) * DAY,
        member: true,
        kofiAt: NOW,
      });
    });

    it('marks each gift of one time as news, also beside a membership', async () => {
      await deliver(monthly('5'));
      vi.setSystemTime(NOW + DAY);
      await deliver(payment({ amount: '3' }));
      expect((await supporter())?.kofiAt).toBe(NOW + DAY);
      vi.setSystemTime(NOW + 2 * DAY);
      await deliver(payment({ amount: '21' }));
      expect((await supporter())?.kofiAt).toBe(NOW + 2 * DAY);
    });

    describe('a gift in another currency', () => {
      const skipped = (): unknown[][] =>
        mocks.captureServerEvent.mock.calls.filter(([event]) => event === 'kofi_reward_skipped');

      it.each([
        ['6.99', 'under_7'],
        ['7', '7_to_21'],
        ['21.00', '21_to_42'],
        ['42', '42_or_more'],
        ['a lot', 'unknown'],
      ])('tells that %s of it gave no reward, as the band %s', async (amount, band) => {
        await deliver(payment({ amount, currency: 'eur' }));
        expect(skipped()).toEqual([
          [
            'kofi_reward_skipped',
            'kofi-webhook',
            { reason: 'currency', currency: 'EUR', amount_band: band, monthly: false },
          ],
        ]);
      });

      it('tells it one time for a delivery that comes again, and names a membership', async () => {
        const member = monthly('5', { currency: 'GBP' });
        await deliver(member);
        await deliver(member);
        expect(skipped()).toEqual([
          [
            'kofi_reward_skipped',
            'kofi-webhook',
            { reason: 'currency', currency: 'GBP', amount_band: 'under_7', monthly: true },
          ],
        ]);
      });

      it.each([
        ['a gift in dollars', {}],
        ['a shop order', { type: 'Shop Order', currency: 'EUR' }],
        ['a currency that is no code', { currency: 'euros' }],
      ])('tells nothing for %s', async (_name, over) => {
        await deliver(payment(over));
        expect(skipped()).toEqual([]);
      });

      it('tells nothing while the server still sells credits', async () => {
        vi.stubEnv('AI_ECONOMY', '');
        await deliver(payment({ currency: 'EUR' }));
        expect(skipped()).toEqual([]);
      });
    });

    describe('the count of payments of a giver', () => {
      const counts = (): Promise<Record<string, string>> => redis.hgetall(supportersPaymentsKey());

      it('goes up for each payment, a renewal too, and one time for a delivery that comes again', async () => {
        const first = monthly('5', { is_first_subscription_payment: true });
        await deliver(first);
        await deliver(first);
        await deliver(monthly('5', { is_first_subscription_payment: false }));
        await deliver(payment({ amount: '3', currency: 'EUR' }));
        expect(await counts()).toEqual({ [donorOf(EMAIL)]: '3' });
      });

      it('goes up while the server still sells credits too', async () => {
        vi.stubEnv('AI_ECONOMY', '');
        await deliver(payment());
        expect(await counts()).toEqual({ [donorOf(EMAIL)]: '1' });
      });

      it('counts no payment that names no giver', async () => {
        await deliver(payment({ email: undefined }));
        await deliver(payment({ email: 7 }));
        expect(await counts()).toEqual({});
      });
    });

    it('gives once for a delivery that comes again', async () => {
      const gift = payment();
      expect(await deliver(gift)).toBe(200);
      expect(await deliver(gift)).toBe(200);
      const member = monthly('5');
      await Promise.all([deliver(member), deliver(member), deliver(member)]);
      // The days of the gift end before the time of the member does.
      expect(await supporter()).toMatchObject({
        until: NOW + GIFT_SUPPORTER_DAYS * DAY,
        boughtUntil: NOW + 30 * DAY,
        allowanceMicroUsd: ALLOWANCE.startMicroUsd + 2_277_500,
      });
    });

    it('gives once for a transaction that comes in another message', async () => {
      const gift = payment();
      await deliver(gift);
      await deliver({ ...gift, message_id: 'another-message' });
      await deliver({ ...gift, message_id: 'a-third', amount: '42.00' });
      expect((await supporter())?.until).toBe(NOW + 30 * DAY);
    });

    it('gives a forged delivery nothing', async () => {
      expect(await deliver(payment({ verification_token: 'wrong-token' }))).toBe(401);
      expect(await deliver(payment({ verification_token: '' }))).toBe(401);
      expect(await supporter()).toBeNull();
      expect(await waiting()).toBe(0);
      expect(await redis.hlen(supportersDonorsKey())).toBe(0);
    });

    it('gives the top days for a huge gift, and a bounded allowance for a huge member', async () => {
      await deliver(payment({ amount: '999999.99' }));
      expect((await supporter())?.until).toBe(NOW + 90 * DAY);
      await deliver(monthly('999999.99'));
      expect(await supporter()).toMatchObject({
        until: NOW + 90 * DAY,
        allowanceMicroUsd: ALLOWANCE.startMicroUsd + KOFI.maxGiftMicroUsd,
        capMicroUsd: ALLOWANCE.startMicroUsd + KOFI.maxGiftMicroUsd,
      });
    });

    it.each([
      ['a negative amount', { amount: '-21.00' }],
      ['an amount that is no number', { amount: 'twenty-one' }],
      ['an amount with text after it', { amount: '21.00 USD' }],
      ['an amount with an exponent', { amount: '2e9' }],
      ['an amount that is no text', { amount: 21 }],
      ['another currency', { currency: 'EUR' }],
      ['a currency that is no code', { currency: '$' }],
      ['no currency', { currency: null }],
      ['a shop order', { type: 'Shop Order' }],
    ])('keeps the name on the wall and gives nothing for %s', async (_name, over) => {
      expect(await deliver(payment(over))).toBe(200);
      expect(await supporter()).toBeNull();
      expect(await waiting()).toBe(0);
      expect(await redis.hlen(supportersDonorsKey())).toBe(1);
    });

    it('matches the address in any case, with spaces around it', async () => {
      await deliver(payment({ email: '  Jo@Example.COM ' }));
      expect((await supporter())?.until).toBe(NOW + 30 * DAY);
    });

    it('takes a tagged address for another one', async () => {
      await deliver(payment({ email: 'jo+kofi@example.com' }));
      expect(await supporter()).toBeNull();
      expect(await waiting('jo+kofi@example.com')).toBe(1);
    });

    it.each([
      ['no address', { email: undefined }],
      ['an empty address', { email: '' }],
      ['an address too long to be one', { email: `${'a'.repeat(400)}@example.com` }],
    ])('records a payment with %s, and gives nothing', async (_name, over) => {
      expect(await deliver(payment(over))).toBe(200);
      expect(await supporter()).toBeNull();
      expect(await redis.keys('supporters:rewards:*')).toEqual([]);
    });

    it.each([
      ['an object', { $gt: '' }],
      ['a number', 7],
      ['a list', ['jo@example.com']],
      ['true', true],
    ])('records a payment with %s for an address as one with none', async (_name, email) => {
      const gift = payment({ email });
      expect(await deliver(gift)).toBe(200);
      expect(await supporter()).toBeNull();
      expect(await redis.keys('supporters:rewards:*')).toEqual([]);
      const bins = Object.keys(await redis.hgetall(supportersDonorsKey()));
      expect(bins).toEqual([expect.stringMatching(/^anon-/)]);
    });

    it.each(['21abc', '1e9', '0x15', '21.00 USD', '+21', 'Infinity'])(
      'does not count the amount %s in the total of the wall',
      async (amount) => {
        expect(await deliver(payment({ amount }))).toBe(200);
        expect(await redis.exists(supportersTotalsKey())).toBe(0);
        expect(await redis.hlen(supportersDonorsKey())).toBe(1);
      }
    );

    it.each([
      ['21', 2100],
      ['21.00', 2100],
      [' 3.5 ', 350],
      ['0.07', 7],
      ['1234567.891', 123456789],
    ])('counts the amount %s in the total as before', async (amount, minor) => {
      expect(await deliver(payment({ amount }))).toBe(200);
      expect(await redis.hgetall(supportersTotalsKey())).toEqual({ USD: String(minor) });
    });

    it('lets the reward wait when the account is gone', async () => {
      await redis.del(userProfileKey(USER));
      expect(await deliver(payment())).toBe(200);
      expect(await waiting()).toBe(1);
      await signIn(USER, EMAIL);
      expect(await claim()).toBe(1);
      expect((await supporter())?.until).toBe(NOW + 30 * DAY);
    });

    it('gives nothing again to an account that was deleted and came back', async () => {
      const gift = payment();
      await deliver(gift);
      await forgetLedger(redis, USER);
      await deliver({ ...gift, message_id: 'again' });
      expect(await claim()).toBe(0);
      expect(await supporter()).toBeNull();
    });
  });

  describe('for a giver with no account yet', () => {
    it('keeps a reward that waits when the account goes away as it lands', async () => {
      await deliver(payment());
      await signIn(USER, EMAIL);
      // The deletion comes between the look at the profile and the ledger.
      const racing = new Proxy(redis, {
        get(target, name, receiver) {
          if (name !== 'exists') return Reflect.get(target, name, receiver) as unknown;
          return async (key: string) => {
            const there = await target.exists(key);
            await target.del(key);
            return there;
          };
        },
      });
      expect(await claimKofiRewards(racing, USER)).toBe(0);
      expect(await supporter()).toBeNull();
      expect(await waiting()).toBe(1);

      await signIn('next-account', EMAIL);
      expect(await claim('next-account')).toBe(1);
      expect((await supporter('next-account'))?.until).toBe(NOW + 30 * DAY);
      expect(await waiting()).toBe(0);
    });

    it('waits, and lands on the account that signs in with the address', async () => {
      await deliver(payment({ amount: '42' }));
      await deliver(monthly('3'));
      expect(await waiting()).toBe(2);
      expect(await claim()).toBe(0);

      vi.setSystemTime(NOW + 10 * DAY);
      await signIn(USER, 'other@example.com', EMAIL);
      expect(await claim()).toBe(2);
      expect(await supporter()).toMatchObject({
        until: NOW + 100 * DAY,
        kofiAt: NOW + 10 * DAY,
      });
      expect(await waiting()).toBe(0);
      expect(await claim()).toBe(0);
    });

    it('keeps no address, only its salted hash', async () => {
      await deliver(payment({ email: 'Private.Person@example.com' }));
      const keys = await redis.keys('*');
      const values = await Promise.all(
        keys.map(async (key) =>
          (await redis.type(key)) === 'hash'
            ? JSON.stringify(await redis.hgetall(key))
            : redis.get(key)
        )
      );
      expect([...keys, ...values].join('\n').toLowerCase()).not.toContain('private.person');
    });

    it('lands once when two requests of the account claim at one time', async () => {
      await deliver(payment());
      await signIn(USER, EMAIL);
      const landed = await Promise.all([claim(), claim(), claim()]);
      expect(landed.reduce((sum, count) => sum + count, 0)).toBe(1);
      expect((await supporter())?.until).toBe(NOW + 30 * DAY);
    });

    it('goes to one account when two hold the address', async () => {
      await deliver(payment());
      await signIn(USER, EMAIL);
      await signIn('second-user', EMAIL);
      expect(await claim()).toBe(1);
      expect(await claim('second-user')).toBe(0);
      expect(await supporter('second-user')).toBeNull();
    });

    it('gives nothing to an account with another address', async () => {
      await deliver(payment());
      await signIn(USER, 'jo@example.org', 'j.o@example.com', 'jo+kofi@example.com');
      expect(await claim()).toBe(0);
      expect(await supporter()).toBeNull();
      expect(await waiting()).toBe(1);
    });

    it('stops waiting after its time', async () => {
      await deliver(payment());
      const ttl = await redis.ttl(kofiRewardsKey(donorOf(EMAIL)));
      expect(ttl).toBeGreaterThan((KOFI.waitDays - 1) * 24 * 60 * 60);
      expect(ttl).toBeLessThanOrEqual(KOFI.waitDays * 24 * 60 * 60);

      // A later gift keeps the key, and the old reward must still end.
      vi.setSystemTime(NOW + (KOFI.waitDays - 1) * DAY);
      await deliver(payment({ amount: '7' }));
      vi.setSystemTime(NOW + (KOFI.waitDays + 1) * DAY);
      await signIn(USER, EMAIL);
      expect(await claim()).toBe(1);
      expect((await supporter())?.until).toBe(NOW + (KOFI.waitDays + 8) * DAY);
      expect(await waiting()).toBe(0);
    });

    it('counts the time of a member from the last payment, not from when it lands', async () => {
      await deliver(monthly('5'));
      vi.setSystemTime(NOW + 60 * DAY);
      await deliver(monthly('5'));
      vi.setSystemTime(NOW + 80 * DAY);
      await signIn(USER, EMAIL);
      expect(await claim()).toBe(2);
      expect(await supporter()).toMatchObject({
        until: NOW + (60 + GIFT_SUPPORTER_DAYS) * DAY,
        allowanceMicroUsd: 4_555_000,
        member: true,
      });
    });
  });

  describe('one id for the wall and for the reward', () => {
    const bins = async (): Promise<string[]> =>
      Object.keys(await redis.hgetall(supportersDonorsKey()));

    it('names the bin and the reward by the same id for an address in any case, with spaces around it', async () => {
      expect(await deliver(payment({ email: '  Jo@Example.COM ' }))).toBe(200);
      expect(await bins()).toEqual([donorOf(EMAIL)]);
      expect(await waiting()).toBe(1);
    });

    it.each([
      ['only spaces', '   '],
      ['an address too long to be one', `${'a'.repeat(400)}@example.com`],
    ])(
      'gives a payment with %s a bin of its own, because its reward has no giver',
      async (_name, email) => {
        expect(await deliver(payment({ email }))).toBe(200);
        expect(await bins()).toEqual([expect.stringMatching(/^anon-/)]);
        expect(await redis.keys('supporters:rewards:*')).toEqual([]);
        expect(await redis.hlen(supportersPaymentsKey())).toBe(0);
      }
    );
  });

  it('gives nothing while the server still sells credits', async () => {
    vi.stubEnv('AI_ECONOMY', '');
    await signIn(USER, EMAIL);
    await link(USER);
    expect(await deliver(payment())).toBe(200);
    expect(await supporter()).toBeNull();
    expect(await redis.keys('supporters:rewards:*')).toEqual([]);
    expect(await redis.keys('credits:payment:*')).toEqual([]);
    expect(await redis.hlen(supportersDonorsKey())).toBe(1);
  });

  it('gives nothing without the salt, because it cannot name the giver', async () => {
    vi.stubEnv('TOKEN_SALT', '');
    expect(await deliver(payment())).toBe(200);
    expect(await redis.keys('supporters:rewards:*')).toEqual([]);
  });

  it('tells Ko-fi to send it again when the reward fails', async () => {
    await signIn(USER, EMAIL);
    await link(USER);
    const gift = payment();
    const failing = vi.spyOn(redis, 'eval').mockRejectedValueOnce(new Error('redis down'));
    expect(await deliver(gift)).toBe(500);
    failing.mockRestore();
    expect(await deliver(gift)).toBe(200);
    expect((await supporter())?.until).toBe(NOW + 30 * DAY);
  });
});
