/**
 * The ledger's writes are Lua scripts, which a fake cannot run.
 *
 * Requires REDIS_TEST_URL.
 */

import { randomUUID } from 'crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import { creditPaymentKey, userCreditsKey, userProfileKey } from '../redisKeys.js';
import { ALLOWANCE, GIFT_SUPPORTER_DAYS, USE_MICRO_USD } from './economy.js';
import {
  addAllowance,
  ANSWER_MS,
  beginTrial,
  endTrial,
  forgetLedger,
  giveBackAnswer,
  grantCredits,
  grantGift,
  grantDays,
  hasTrial,
  HOLD_MS,
  holdCredits,
  readCredits,
  settleCredits,
  spendAllowance,
  supporterOf,
  takeBackCredits,
  takeAllowance,
  takeBackDays,
  waitCredits,
} from './ledger.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const USER = 'credits-test-user';
const NOW = 1_800_000_000_000;

/** Whether the account could take a hold of this much. */
const holdAllowance = async (...hold: Parameters<typeof takeAllowance>): Promise<boolean> =>
  (await takeAllowance(...hold)) !== null;

describe.skipIf(!REDIS_TEST_URL)('the credit ledger (real Redis)', () => {
  let redis: Redis;
  const buy = (id = 'pi_1', credits = 25): Promise<string> =>
    grantCredits(redis, { id, userId: USER, credits });
  const hold = (id: string, credits: number, now = NOW): Promise<boolean> =>
    holdCredits(redis, USER, { id, credits }, now);
  const left = (now = NOW): Promise<number> => readCredits(redis, USER, now);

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

  it('adds each payment once, also when Stripe sends it twice at the same time', async () => {
    expect((await Promise.all([buy(), buy(), buy()])).sort()).toEqual(['added', 'known', 'known']);
    expect(await buy('pi_2')).toBe('added');
    expect(await left()).toBe(50);
  });

  it('keeps the credits with no end', async () => {
    await buy();
    expect(await redis.ttl(userCreditsKey(USER))).toBe(-1);
    expect(await redis.ttl(creditPaymentKey('pi_1'))).toBe(-1);
  });

  it('never gives out more credits than the account has', async () => {
    await buy('pi_1', 3);
    const held = await Promise.all(['a', 'b', 'c', 'd', 'e'].map((id) => hold(id, 1)));
    expect(held.filter(Boolean)).toHaveLength(3);
    expect(await left()).toBe(0);
    expect(await hold('f', 1)).toBe(false);
  });

  it('refuses a hold for an account that bought nothing', async () => {
    expect(await hold('a', 1)).toBe(false);
    expect(await redis.exists(userCreditsKey(USER))).toBe(0);
  });

  it.each([
    ['keeps what an answer used', 2, 23],
    ['gives a part back when less was used', 1, 24],
    ['gives all back when the question failed', 0, 25],
  ])('%s', async (_name, used, expected) => {
    await buy();
    await hold('a', 2);
    expect(await left()).toBe(23);
    await settleCredits(redis, USER, 'a', used);
    await settleCredits(redis, USER, 'a', 0);
    expect(await left()).toBe(expected);
  });

  it('ends a hold for free only as often as its count allows', async () => {
    const free = { key: `${USER}:free-ends`, limit: 2 };
    await redis.del(free.key);
    await buy();
    const end = async (id: string): Promise<number> => {
      await hold(id, 2);
      return settleCredits(redis, USER, id, 2, free);
    };
    expect([await end('a'), await end('b'), await end('c')]).toEqual([0, 0, 2]);
    expect(await left()).toBe(23);
    expect(await redis.ttl(free.key)).toBeGreaterThan(24 * 60 * 60);
    // The hold is gone, so its end counts nothing.
    expect(await settleCredits(redis, USER, 'c', 2, free)).toBe(0);
    expect(await redis.get(free.key)).toBe('3');
    expect(await left()).toBe(23);
    await redis.del(free.key);
  });

  describe('of a question that waits', () => {
    const END = NOW + 2 * HOLD_MS;
    const wait = (id: string): Promise<void> => waitCredits(redis, USER, id, END);
    const fail = (id: string): Promise<number> => settleCredits(redis, USER, id, 0);

    it('come back one time when it fails, also after the end of a hold', async () => {
      await buy();
      await hold('a', 2);
      await wait('a');
      expect(await left(NOW + HOLD_MS)).toBe(23);
      await fail('a');
      await fail('a');
      await wait('a');
      expect(await left(END)).toBe(25);
    });

    it('stay used when nobody goes on with it', async () => {
      await buy();
      await hold('a', 2);
      await wait('a');
      expect(await left(END)).toBe(23);
      expect(await hold('b', 1, END)).toBe(true);
      await fail('a');
      expect(await left(END)).toBe(22);
    });

    it('do not come back after a refund of their payment', async () => {
      await buy('pi_1', 2);
      await hold('a', 2);
      await wait('a');
      expect(await takeBackCredits(redis, 'pi_1', 1)).toBe(0);
      await fail('a');
      expect(await left()).toBe(0);
    });

    it('go to a refund after the credits of a question that still runs', async () => {
      await buy('pi_1', 2);
      await buy('pi_2', 2);
      await hold('a', 2);
      await wait('a');
      await hold('b', 2);
      expect(await takeBackCredits(redis, 'pi_1', 1)).toBe(2);
      await fail('b');
      expect(await left()).toBe(0);
      await fail('a');
      expect(await left()).toBe(2);
    });

    it('make no balance for an account that is gone', async () => {
      await wait('a');
      await fail('a');
      expect(await redis.exists(userCreditsKey(USER))).toBe(0);
    });
  });

  describe('of an answer', () => {
    const times = { key: `${USER}:credits-back`, limit: 2 };
    const answer = async (id: string, credits = 2): Promise<number> => {
      await hold(id, credits);
      return settleCredits(redis, USER, id, credits, undefined, NOW);
    };
    const back = (id: string, now = NOW): Promise<number | null> =>
      giveBackAnswer(redis, USER, id, times, now);

    beforeEach(() => redis.del(times.key));

    it('come back one time for a bad answer', async () => {
      await buy();
      expect(await answer('a')).toBe(2);
      expect(await left()).toBe(23);
      expect(await back('a')).toBe(2);
      expect(await back('a')).toBeNull();
      expect(await left()).toBe(25);
      expect(await redis.get(times.key)).toBe('1');
    });

    it('come back only as often as the month allows', async () => {
      await buy();
      for (const id of ['a', 'b', 'c']) await answer(id);
      expect([await back('a'), await back('b')]).toEqual([2, 2]);
      expect(await redis.ttl(times.key)).toBeGreaterThan(31 * 24 * 60 * 60);
      // A refusal keeps the count no longer than the last credits that came back.
      await redis.expire(times.key, 100);
      expect(await back('c')).toBe(0);
      expect(await left()).toBe(23);
      expect(await redis.get(times.key)).toBe('2');
      expect(await redis.ttl(times.key)).toBeLessThanOrEqual(100);
    });

    it('stay used after a day, and leave no trace of the answer', async () => {
      await buy();
      await answer('a');
      const kept = (): Promise<number> => redis.hexists(userCreditsKey(USER), 'answer:a');
      expect(await back('a', NOW + ANSWER_MS)).toBeNull();
      expect(await left(NOW + ANSWER_MS - 1)).toBe(23);
      expect(await kept()).toBe(1);
      expect(await left(NOW + ANSWER_MS)).toBe(23);
      expect(await kept()).toBe(0);
      await answer('a');
      expect(await hold('b', 1, NOW + ANSWER_MS)).toBe(true);
      expect(await kept()).toBe(0);
    });

    it('come back for a question that used them without an answer', async () => {
      const free = { key: `${USER}:free-ends`, limit: 0 };
      await redis.del(free.key);
      await buy();
      await hold('a', 2);
      expect(await settleCredits(redis, USER, 'a', 2, free, NOW)).toBe(2);
      expect(await back('a')).toBe(2);
      await hold('b', 2);
      await settleCredits(redis, USER, 'b', 0, undefined, NOW);
      expect(await back('b')).toBeNull();
      expect(await left()).toBe(25);
    });

    it('do not come back while the question runs or waits', async () => {
      await buy();
      await hold('a', 2);
      expect(await back('a')).toBeNull();
      await waitCredits(redis, USER, 'a', NOW + HOLD_MS);
      expect(await back('a')).toBeNull();
      expect(await settleCredits(redis, USER, 'a', 2, undefined, NOW)).toBe(2);
      expect(await back('a')).toBe(2);
    });

    it('do not come back after a refund of their payment', async () => {
      await buy('pi_1', 2);
      await answer('a');
      expect(await takeBackCredits(redis, 'pi_1', 1)).toBe(0);
      expect(await back('a')).toBeNull();
      expect(await left()).toBe(0);
      expect(await redis.exists(times.key)).toBe(0);
    });

    it('make no balance for an account that is gone', async () => {
      await buy();
      await answer('a');
      await forgetLedger(redis, USER);
      expect(await back('a')).toBeNull();
      expect(await settleCredits(redis, USER, 'a', 2, undefined, NOW)).toBe(0);
      expect(await redis.exists(userCreditsKey(USER))).toBe(0);
    });
  });

  describe('the free question on Deep', () => {
    const free = { key: `${USER}:free-ends`, limit: 1 };
    const begin = (id: string, now = NOW): Promise<boolean> => beginTrial(redis, USER, id, now);
    const has = (now = NOW): Promise<boolean> => hasTrial(redis, USER, now);

    beforeEach(() => redis.del(free.key));

    it('is there one time, and only one question can take it', async () => {
      expect(await has()).toBe(true);
      expect(await begin('a')).toBe(true);
      expect(await has()).toBe(false);
      expect(await begin('b')).toBe(false);
      await endTrial(redis, USER, 'a', true);
      expect(await has(NOW + HOLD_MS)).toBe(false);
      expect(await begin('b', NOW + HOLD_MS)).toBe(false);
    });

    it('comes back when its question fails, also after it waited', async () => {
      await begin('a');
      expect(await endTrial(redis, USER, 'a', false)).toBe(true);
      expect(await endTrial(redis, USER, 'a', false)).toBe(false);
      expect(await has()).toBe(true);
      await begin('b');
      expect(await endTrial(redis, USER, 'b', true)).toBe(false);
      await endTrial(redis, USER, 'b', false);
      expect(await has()).toBe(true);
    });

    it('comes back when nobody ends its question', async () => {
      await begin('a');
      expect(await has(NOW + HOLD_MS - 1)).toBe(false);
      expect(await has(NOW + HOLD_MS)).toBe(true);
      expect(await begin('b', NOW + HOLD_MS)).toBe(true);
      await endTrial(redis, USER, 'a', false);
      expect(await has(NOW + HOLD_MS)).toBe(false);
    });

    it('comes back from an end without an answer only as often as the limit allows', async () => {
      await begin('a');
      await endTrial(redis, USER, 'a', false, free);
      expect(await begin('b')).toBe(true);
      await endTrial(redis, USER, 'b', false, free);
      expect(await has()).toBe(false);
    });

    it('stays apart from the credits', async () => {
      await begin(randomUUID());
      await buy();
      expect(await left()).toBe(25);
      expect(await hold('h', 2)).toBe(true);
      expect(await takeBackCredits(redis, 'pi_1', 1)).toBe(25);
      expect(await left()).toBe(0);
      expect(await has()).toBe(false);
    });

    it('leaves nothing for an account that is gone', async () => {
      await begin('a');
      await forgetLedger(redis, USER);
      await endTrial(redis, USER, 'a', true);
      expect(await redis.exists(userCreditsKey(USER))).toBe(0);
    });
  });

  it('gives back a hold that nobody settled', async () => {
    await buy('pi_1', 2);
    await hold('dead', 2);
    expect(await left(NOW + HOLD_MS - 1)).toBe(0);
    expect(await hold('early', 1, NOW + HOLD_MS - 1)).toBe(false);
    expect(await left(NOW + HOLD_MS)).toBe(2);
    expect(await hold('next', 1, NOW + HOLD_MS)).toBe(true);
    await settleCredits(redis, USER, 'dead', 2);
    expect(await left(NOW + HOLD_MS)).toBe(1);
  });

  it('takes back the refunded part once, and each later part on top', async () => {
    await buy();
    expect(await takeBackCredits(redis, 'pi_1', 0.4)).toBe(10);
    expect(await takeBackCredits(redis, 'pi_1', 0.4)).toBe(0);
    expect(await left()).toBe(15);
    expect(await takeBackCredits(redis, 'pi_1', 1)).toBe(15);
    expect(await left()).toBe(0);
  });

  it('leaves no debt when used credits are refunded, and no other pack without its credits', async () => {
    await buy('pi_1', 5);
    await hold('a', 4);
    await settleCredits(redis, USER, 'a', 4);
    expect(await takeBackCredits(redis, 'pi_1', 1)).toBe(1);
    await buy('pi_2', 5);
    expect(await takeBackCredits(redis, 'pi_1', 1)).toBe(0);
    expect(await left()).toBe(5);
  });

  it('takes refunded credits from a question that still runs, so its end gives none back', async () => {
    await buy('pi_1', 5);
    await hold('a', 2);
    await hold('b', 2);
    expect(await takeBackCredits(redis, 'pi_1', 1)).toBe(5);
    await settleCredits(redis, USER, 'a', 0);
    expect(await left()).toBe(0);
    expect(await left(NOW + HOLD_MS)).toBe(0);
    expect(await hold('c', 1, NOW + HOLD_MS)).toBe(false);
  });

  it('leaves a question that still runs alone while the balance covers the refund', async () => {
    await buy();
    await hold('a', 2);
    expect(await takeBackCredits(redis, 'pi_1', 0.4)).toBe(10);
    await settleCredits(redis, USER, 'a', 0);
    expect(await left()).toBe(15);
  });

  it.each([
    [1, 0],
    [0.4, 15],
  ])('counts a refund of %s that arrives before its payment', async (share, expected) => {
    expect(await takeBackCredits(redis, 'pi_1', share)).toBe(0);
    await buy();
    expect(await left()).toBe(expected);
    expect(await redis.ttl(creditPaymentKey('pi_1'))).toBe(-1);
    expect(await buy()).toBe('known');
    expect(await takeBackCredits(redis, 'pi_1', share)).toBe(0);
    expect(await left()).toBe(expected);
  });

  it('ends at the same balance for a payment and a refund at the same time', async () => {
    for (let round = 0; round < 20; round++) {
      await redis.del(userCreditsKey(USER), creditPaymentKey('pi_1'));
      await Promise.all([takeBackCredits(redis, 'pi_1', 0.4), buy(), buy()]);
      expect(await left()).toBe(15);
    }
  });

  it('keeps the larger refund when the two events arrive in the wrong order', async () => {
    await buy();
    await takeBackCredits(redis, 'pi_1', 1);
    expect(await takeBackCredits(redis, 'pi_1', 0.4)).toBe(0);
    expect(await left()).toBe(0);
  });

  it('takes nothing from a new balance for a payment of the deleted account', async () => {
    await buy();
    await forgetLedger(redis, USER);
    expect(await buy()).toBe('known');
    expect(await redis.exists(userCreditsKey(USER))).toBe(0);
    await buy('pi_2');
    expect(await takeBackCredits(redis, 'pi_1', 1)).toBe(0);
    expect(await left()).toBe(25);
    expect(await takeBackCredits(redis, 'pi_2', 1)).toBe(25);
    expect(await left()).toBe(0);
  });

  it('takes the account out of each payment when it is deleted', async () => {
    await buy();
    await buy('pi_2');
    await hold('a', 1);
    await forgetLedger(redis, USER);
    expect(await redis.exists(userCreditsKey(USER))).toBe(0);
    for (const id of ['pi_1', 'pi_2']) {
      expect(await redis.hget(creditPaymentKey(id), 'user')).toBe('');
    }
    await settleCredits(redis, USER, 'a', 0);
    expect(await redis.exists(userCreditsKey(USER))).toBe(0);
  });

  it('gives a payment to no one when its account was deleted before it arrived', async () => {
    await redis.del(userProfileKey(USER));
    expect(await buy()).toBe('no-account');
    expect(await redis.exists(userCreditsKey(USER))).toBe(0);
    expect(await redis.hget(creditPaymentKey('pi_1'), 'user')).toBe('');
    await redis.set(userProfileKey(USER), '{}');
    expect(await buy()).toBe('known');
    expect(await takeBackCredits(redis, 'pi_1', 1)).toBe(0);
    expect(await left()).toBe(0);
  });

  it('forgets the refund of something else after a while', async () => {
    expect(await takeBackCredits(redis, 'pi_1', 1)).toBe(0);
    expect(await redis.ttl(creditPaymentKey('pi_1'))).toBeGreaterThan(3 * 24 * 60 * 60);
  });

  describe('a pass', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const { startMicroUsd: START, refillADayMicroUsd: REFILL, capMicroUsd: CAP } = ALLOWANCE;
    const pass = (id: string, days = 30, now = NOW): Promise<string> =>
      grantDays(redis, { id, userId: USER, days }, now);
    const until = async (now = NOW): Promise<number | null> =>
      (await supporterOf(redis, USER, now))?.until ?? null;
    const allowance = async (now = NOW): Promise<number | null> =>
      (await supporterOf(redis, USER, now))?.allowanceMicroUsd ?? null;
    const spend = (microUsd: number, now = NOW): Promise<number> =>
      spendAllowance(redis, USER, microUsd, now);
    const refund = (id: string, share: number, now = NOW) => takeBackDays(redis, id, share, now);

    it('runs for its days, and is over after them', async () => {
      expect(await supporterOf(redis, USER, NOW)).toBeNull();
      expect(await pass('pi_1')).toBe('added');
      expect(await supporterOf(redis, USER, NOW)).toEqual({
        until: NOW + 30 * DAY,
        allowanceMicroUsd: START,
        capMicroUsd: CAP,
        boughtUntil: NOW + 30 * DAY,
        refillRoomMicroUsd: 0,
      });
      expect(await until(NOW + 30 * DAY - 1)).toBe(NOW + 30 * DAY);
      expect(await supporterOf(redis, USER, NOW + 30 * DAY)).toBeNull();
      expect(await redis.ttl(userCreditsKey(USER))).toBe(-1);
    });

    it('adds the days of each payment once, also when Stripe sends it twice', async () => {
      const all = await Promise.all([pass('pi_1'), pass('pi_1'), pass('pi_1')]);
      expect(all.sort()).toEqual(['added', 'known', 'known']);
      expect(await pass('pi_1', 30, NOW + DAY)).toBe('known');
      expect(await until()).toBe(NOW + 30 * DAY);
    });

    it('goes on after a pass that still runs, and starts now after one that ended', async () => {
      await pass('pi_1');
      await pass('pi_2', 90, NOW + 10 * DAY);
      expect(await until()).toBe(NOW + 120 * DAY);
      await redis.del(creditPaymentKey('pi_1'));
      await pass('pi_1', 7, NOW + 200 * DAY);
      expect(await until(NOW + 200 * DAY)).toBe(NOW + 207 * DAY);
    });

    it('loses the refunded part of its days once, and each later part on top', async () => {
      await pass('pi_1');
      expect(await refund('pi_1', 0.5)).toEqual({ boughtDays: 30, days: 15 });
      expect(await refund('pi_1', 0.5)).toBeNull();
      expect(await until()).toBe(NOW + 15 * DAY);
      expect(await refund('pi_1', 1, NOW + DAY)).toEqual({ boughtDays: 30, days: 15 });
      expect(await until(NOW + DAY)).toBeNull();
      expect(await redis.hget(userCreditsKey(USER), 'passUntil')).toBe(String(NOW + DAY));
    });

    it('keeps the days of another payment after a refund', async () => {
      await pass('pi_1');
      await pass('pi_2', 90);
      await refund('pi_2', 1, NOW + 10 * DAY);
      expect(await until(NOW + 10 * DAY)).toBe(NOW + 30 * DAY);
    });

    it('stays ended when its payment is refunded later', async () => {
      await pass('pi_1');
      expect(await refund('pi_1', 1, NOW + 40 * DAY)).toEqual({ boughtDays: 30, days: 30 });
      expect(await redis.hget(userCreditsKey(USER), 'passUntil')).toBe(String(NOW + 30 * DAY));
    });

    it.each([
      [1, null],
      [0.5, 15],
    ])('counts a refund of %s that arrives before its payment', async (share, days) => {
      expect(await refund('pi_1', share)).toBeNull();
      await pass('pi_1');
      expect(await until()).toBe(days === null ? null : NOW + days * DAY);
      expect(await redis.ttl(creditPaymentKey('pi_1'))).toBe(-1);
    });

    it.each([
      [1, null],
      [0.5, String(START / 2)],
    ])(
      'gives the allowance less a refund of %s that arrived before its payment',
      async (share, left) => {
        expect(await refund('pi_9', share)).toBeNull();
        await pass('pi_9');
        expect(await redis.hget(userCreditsKey(USER), 'allowance')).toBe(left);
        expect(await refund('pi_9', share)).toBeNull();
        expect(await redis.hget(userCreditsKey(USER), 'allowance')).toBe(left);
      }
    );

    it('stays apart from the credits, also in a refund', async () => {
      await buy('pi_1');
      await pass('pi_2');
      await hold('a', 2);
      expect(await left()).toBe(23);
      expect(await takeBackCredits(redis, 'pi_2', 1)).toBe(0);
      expect(await until()).toBe(NOW + 30 * DAY);
      expect(await refund('pi_1', 1)).toBeNull();
      expect(await left()).toBe(23);
      expect(await takeBackCredits(redis, 'pi_1', 1)).toBe(25);
      expect(await until()).toBe(NOW + 30 * DAY);
      expect(await refund('pi_2', 1)).toEqual({ boughtDays: 30, days: 30 });
      expect(await until()).toBeNull();
    });

    it('goes with its account, and a payment for no account gives none', async () => {
      await pass('pi_1');
      await forgetLedger(redis, USER);
      expect(await until()).toBeNull();
      expect(await redis.hget(creditPaymentKey('pi_1'), 'user')).toBe('');
      expect(await refund('pi_1', 1)).toBeNull();
      expect(await spend(1)).toBe(0);
      await redis.del(userProfileKey(USER));
      expect(await pass('pi_2')).toBe('no-account');
      expect(await addAllowance(redis, USER, 1000, undefined, NOW)).toBe(0);
      expect(await redis.exists(userCreditsKey(USER))).toBe(0);
    });

    describe('has an allowance that', () => {
      beforeEach(() => pass('pi_1'));

      it('goes down by what each call cost, and never below zero', async () => {
        expect(await spend(400_000)).toBe(START - 400_000);
        expect(await allowance()).toBe(START - 400_000);
        expect(await spend(START)).toBe(0);
        expect(await spend(1)).toBe(0);
        expect(await allowance()).toBe(0);
      });

      it('takes each of many calls at the same time', async () => {
        const all = await Promise.all(Array.from({ length: 10 }, () => spend(100_000)));
        expect(Math.min(...all)).toBe(START - 1_000_000);
        expect(new Set(all).size).toBe(10);
      });

      it('is held before a call only while it covers the call, also for calls at one time', async () => {
        const take = (microUsd: number, now = NOW): Promise<boolean> =>
          holdAllowance(redis, USER, microUsd, now);
        const all = await Promise.all(Array.from({ length: 10 }, () => take(200_000)));
        expect(all.filter(Boolean)).toHaveLength(7);
        expect(await allowance()).toBe(START - 1_400_000);
        // The refill of a moment is not enough.
        expect(await take(200_000, NOW + 1000)).toBe(false);
        expect(await take(200_000, NOW + DAY)).toBe(true);
        expect(await take(1, NOW + 30 * DAY)).toBe(false);
      });

      it('takes a whole number for a part of one, so it stays an integer', async () => {
        expect(await spend(0.2)).toBe(START - 1);
        expect(await redis.hget(userCreditsKey(USER), 'allowance')).toBe(String(START - 1));
      });

      it('refills with the time, up to its cap', async () => {
        await spend(START);
        expect(await allowance(NOW + DAY)).toBe(REFILL);
        expect(await allowance(NOW + DAY / 2)).toBe(REFILL / 2);
        expect(await allowance(NOW + 5 * DAY)).toBe(CAP);
        expect(await allowance(NOW + 20 * DAY)).toBe(CAP);
      });

      it('refills the same for a read and for a write, in any number of steps', async () => {
        await spend(START);
        for (const at of [1, 7, 24, 25, 90]) {
          const now = NOW + (at * DAY) / 24;
          const read = await allowance(now);
          expect(read).toBe((REFILL * at) / 24);
          expect(await spend(0, now)).toBe(read);
        }
      });

      it('has no refill after the end of the pass, or for a refunded time', async () => {
        const key = userCreditsKey(USER);
        await spend(START, NOW + 29 * DAY);
        await spend(0, NOW + 60 * DAY);
        expect(await redis.hget(key, 'allowance')).toBe(String(REFILL));

        await pass('pi_2', 30, NOW + 100 * DAY);
        await spend(START, NOW + 100 * DAY);
        await refund('pi_2', 1, NOW + 101 * DAY);
        // The refund takes back what its payment put in, and that is more than the day's refill.
        expect(await redis.hget(key, 'allowance')).toBe('0');
        await spend(0, NOW + 140 * DAY);
        expect(await redis.hget(key, 'allowance')).toBe('0');
      });

      it('loses the refunded part of what its payment added, once', async () => {
        const key = userCreditsKey(USER);
        await refund('pi_1', 0.5);
        expect(await redis.hget(key, 'allowance')).toBe(String(START / 2));
        await refund('pi_1', 0.5);
        expect(await redis.hget(key, 'allowance')).toBe(String(START / 2));
        await spend(START / 2 - 1);
        await refund('pi_1', 1);
        expect(await redis.hget(key, 'allowance')).toBe('0');
      });

      it('is full again with a new payment, and not above its start', async () => {
        await spend(START);
        await pass('pi_2', 7, NOW);
        expect(await allowance()).toBe(START);
        expect(await until()).toBe(NOW + 37 * DAY);
      });

      it('does not come back when Stripe sends the payment again', async () => {
        await spend(START);
        expect(await pass('pi_1')).toBe('known');
        expect(await allowance()).toBe(0);
      });

      it('gets back the unused part of a hold, and never above what bought days give', async () => {
        const add = (microUsd: number): Promise<number> =>
          addAllowance(redis, USER, microUsd, undefined, NOW);
        await spend(1_000_000);
        expect(await add(200_000)).toBe(700_000);
        expect(await add(2_000_000)).toBe(CAP);
        await pass('pi_2');
        expect(await allowance()).toBe(CAP);
      });
    });

    it('gets nothing back with no bought days', async () => {
      expect(await addAllowance(redis, USER, 300_000, undefined, NOW)).toBe(0);
      expect(await supporterOf(redis, USER, NOW)).toBeNull();
      expect(await redis.hget(userCreditsKey(USER), 'allowance')).toBe('0');
    });
  });

  describe('a gift', () => {
    const DAY = 24 * 60 * 60 * 1000;
    const GIFT_MS = GIFT_SUPPORTER_DAYS * DAY;
    const { refillADayMicroUsd: REFILL, capMicroUsd: CAP } = ALLOWANCE;
    const gift = (id: string, microUsd: number, monthly = true, now = NOW): Promise<string> =>
      grantGift(redis, { id, userId: USER, microUsd, monthly }, now);
    const supporter = (now = NOW) => supporterOf(redis, USER, now);

    it('makes a Supporter for its days, with the gift as the allowance', async () => {
      expect(await gift('pi_1', 1_306_500)).toBe('added');
      expect(await supporter()).toEqual({
        until: NOW + GIFT_MS,
        allowanceMicroUsd: 1_306_500,
        capMicroUsd: CAP,
        member: true,
      });
      expect(await supporter(NOW + GIFT_MS - 1)).not.toBeNull();
      expect(await supporter(NOW + GIFT_MS)).toBeNull();
    });

    it('adds each payment once, also when it arrives many times', async () => {
      const all = await Promise.all([gift('pi_1', 400_000), gift('pi_1', 400_000)]);
      expect(all.sort()).toEqual(['added', 'known']);
      expect(await gift('pi_1', 400_000, true, NOW + DAY)).toBe('known');
      expect(await supporter()).toMatchObject({ until: NOW + GIFT_MS, allowanceMicroUsd: 400_000 });
    });

    it('has no refill, so it holds only what the payments gave', async () => {
      await gift('pi_1', 400_000);
      expect((await supporter(NOW + 20 * DAY))?.allowanceMicroUsd).toBe(400_000);
      expect(await spendAllowance(redis, USER, 400_000, NOW + 20 * DAY)).toBe(0);
      expect((await supporter(NOW + 30 * DAY))?.allowanceMicroUsd).toBe(0);
      expect(await spendAllowance(redis, USER, 0, NOW + 30 * DAY)).toBe(0);
    });

    it('pays for a call while its days run, and not after them', async () => {
      await gift('pi_1', 400_000);
      expect(await holdAllowance(redis, USER, 100_000, NOW + DAY)).toBe(true);
      expect(await holdAllowance(redis, USER, 400_000, NOW + DAY)).toBe(false);
      expect(await holdAllowance(redis, USER, 100_000, NOW + GIFT_MS)).toBe(false);
    });

    it('goes on from the last payment, and never ends earlier for an older one', async () => {
      await gift('pi_1', 400_000);
      await gift('pi_2', 400_000, true, NOW + 30 * DAY);
      expect(await supporter(NOW + 30 * DAY)).toMatchObject({
        until: NOW + 30 * DAY + GIFT_MS,
        allowanceMicroUsd: 800_000,
      });
      await redis.del(creditPaymentKey('pi_1'));
      await gift('pi_1', 100_000, true, NOW + 31 * DAY);
      expect((await supporter(NOW + 31 * DAY))?.until).toBe(NOW + 31 * DAY + GIFT_MS);
      await redis.del(creditPaymentKey('pi_2'));
      await gift('pi_2', 100_000, true, NOW + 5 * DAY);
      expect((await supporter(NOW + 31 * DAY))?.until).toBe(NOW + 31 * DAY + GIFT_MS);
    });

    it('adds every gift whole to what the account holds, up to the most in total', async () => {
      await gift('pi_1', 4_700_000);
      expect(await supporter()).toMatchObject({
        allowanceMicroUsd: 4_700_000,
        capMicroUsd: 4_700_000,
      });
      await gift('pi_2', 4_700_000, true, NOW + 30 * DAY);
      expect(await supporter(NOW + 30 * DAY)).toMatchObject({
        allowanceMicroUsd: 9_400_000,
        capMicroUsd: 9_400_000,
      });
      await gift('pi_3', 2_277_500, false, NOW + 30 * DAY);
      await gift('pi_4', 2_277_500, false, NOW + 30 * DAY);
      expect((await supporter(NOW + 30 * DAY))?.allowanceMicroUsd).toBe(13_955_000);
      await gift('pi_5', 25_000_000, true, NOW + 30 * DAY);
      expect((await supporter(NOW + 30 * DAY))?.allowanceMicroUsd).toBe(25_000_000);
      await gift('pi_6', 400_000, true, NOW + 30 * DAY);
      expect((await supporter(NOW + 30 * DAY))?.allowanceMicroUsd).toBe(25_000_000);
    });

    it('adds to a full allowance of bought days, where the refill takes nothing off and adds nothing', async () => {
      await grantDays(redis, { id: 'pi_1', userId: USER, days: 30 }, NOW);
      await gift('pi_2', 2_000_000, false, NOW);
      expect((await supporter())?.allowanceMicroUsd).toBe(CAP + 2_000_000);
      const later = (await supporter(NOW + 5 * DAY))?.allowanceMicroUsd;
      expect(later).toBe(CAP + 2_000_000);
      expect(await spendAllowance(redis, USER, 0, NOW + 5 * DAY)).toBe(later);

      await spendAllowance(redis, USER, 2_500_000, NOW + 5 * DAY);
      expect((await supporter(NOW + 6 * DAY))?.allowanceMicroUsd).toBe(1_000_000 + REFILL);
      // The bought money fills again under what is left of the gift.
      const full = (await supporter(NOW + 20 * DAY))?.allowanceMicroUsd;
      expect(full).toBe(CAP + 1_000_000);
      expect(await spendAllowance(redis, USER, 0, NOW + 20 * DAY)).toBe(full);
    });

    it('shows as full what is at or above the usual amount, and as used what is below it', async () => {
      await gift('pi_1', 3_000_000);
      await spendAllowance(redis, USER, 1_000_000, NOW);
      expect(await supporter()).toMatchObject({
        allowanceMicroUsd: 2_000_000,
        capMicroUsd: 2_000_000,
      });
      await spendAllowance(redis, USER, 1_000_000, NOW);
      expect(await supporter()).toMatchObject({ allowanceMicroUsd: 1_000_000, capMicroUsd: CAP });
    });

    it('gets back all of a hold that another gift landed in', async () => {
      await grantDays(redis, { id: 'pi_1', userId: USER, days: 7 }, NOW);
      expect(await holdAllowance(redis, USER, 200_000, NOW)).toBe(true);
      await gift('pi_2', 335_500);
      await addAllowance(redis, USER, 200_000, undefined, NOW);
      expect((await supporter())?.allowanceMicroUsd).toBe(CAP + 335_500);
    });

    it('reads a membership that an older version wrote with no end of its own', async () => {
      await gift('pi_1', 400_000);
      await redis.hdel(userCreditsKey(USER), 'memberUntil');
      await redis.hset(userCreditsKey(USER), 'member', '1');
      expect(await supporter()).toMatchObject({ until: NOW + GIFT_MS, member: true });
      expect(await supporter(NOW + GIFT_MS)).toBeNull();
    });

    it('keeps the end of an older membership when a gift of one time lands after it', async () => {
      await gift('pi_1', 400_000);
      await redis.hdel(userCreditsKey(USER), 'memberUntil');
      await redis.hset(userCreditsKey(USER), 'member', '1');
      await gift('pi_2', 100_000, false, NOW + 10 * DAY);
      expect(await supporter(NOW + GIFT_MS - 1)).toMatchObject({ member: true });
      const after = await supporter(NOW + GIFT_MS);
      expect(after).toMatchObject({ noEnd: true });
      expect(after).not.toHaveProperty('member');
    });

    it('reads no membership from the mark that an older version wrote for a gift of one time', async () => {
      await gift('pi_1', 400_000);
      await redis.hdel(userCreditsKey(USER), 'memberUntil');
      await redis.hset(userCreditsKey(USER), 'member', '0');
      expect(await supporter()).not.toHaveProperty('member');
    });

    it('gets back the unused part of a hold, also above the usual amount', async () => {
      await gift('pi_1', 3_000_000);
      const hold = await takeAllowance(redis, USER, 200_000, NOW);
      expect(hold).toMatchObject({ given: 200_000, gift: 0 });
      expect(await addAllowance(redis, USER, 150_000, hold ?? undefined, NOW)).toBe(2_950_000);
    });

    it('stays a member to the end of the monthly time, which a gift of one time does not move', async () => {
      await gift('pi_1', 400_000, true);
      await gift('pi_2', 100_000, false, NOW + DAY);
      expect(await supporter(NOW + DAY)).toMatchObject({ until: NOW + GIFT_MS, member: true });
      expect(await supporter(NOW + GIFT_MS - 1)).toMatchObject({ member: true });
      const after = await supporter(NOW + GIFT_MS);
      expect(after).toMatchObject({ until: Infinity, noEnd: true });
      expect(after).not.toHaveProperty('member');
    });

    describe('the count of payments for bought days', () => {
      const count = () => redis.hget(userCreditsKey(USER), 'supporterPayments');

      it('goes up one time for each payment, also when it arrives again', async () => {
        await Promise.all([
          grantDays(redis, { id: 'pi_1', userId: USER, days: 7 }, NOW),
          grantDays(redis, { id: 'pi_1', userId: USER, days: 7 }, NOW),
        ]);
        expect(await count()).toBe('1');
        await grantDays(redis, { id: 'pi_2', userId: USER, days: 30 }, NOW);
        expect(await count()).toBe('2');
      });

      it('leaves out a payment that arrives with all of it refunded, and never goes down', async () => {
        await takeBackDays(redis, 'pi_1', 1, NOW);
        await grantDays(redis, { id: 'pi_1', userId: USER, days: 7 }, NOW);
        expect(await count()).toBeNull();
        await takeBackDays(redis, 'pi_2', 0.5, NOW);
        await grantDays(redis, { id: 'pi_2', userId: USER, days: 7 }, NOW);
        expect(await count()).toBe('1');
        await takeBackDays(redis, 'pi_2', 1, NOW);
        expect(await count()).toBe('1');
      });

      it('leaves out credits, gifts and the days of a Ko-fi reward, which the wall counts', async () => {
        await grantCredits(redis, { id: 'pi_1', userId: USER, credits: 10 });
        await gift('pi_2', 400_000, true);
        const kofi = 'kofi-0123456789abcdef0123456789abcdef';
        await grantDays(redis, { id: kofi, userId: USER, days: 30 }, NOW);
        expect(await count()).toBeNull();
      });

      it('goes with the account', async () => {
        await grantDays(redis, { id: 'pi_1', userId: USER, days: 7 }, NOW);
        await forgetLedger(redis, USER);
        expect(await redis.exists(userCreditsKey(USER))).toBe(0);
      });
    });

    it('keeps no record of a Ko-fi payment for no account, so that it can still wait', async () => {
      await redis.del(userProfileKey(USER));
      const id = 'kofi-0123456789abcdef0123456789abcdef';
      expect(await grantGift(redis, { id, userId: USER, microUsd: 400_000, monthly: true })).toBe(
        'no-account'
      );
      expect(await grantDays(redis, { id, userId: USER, days: 30 })).toBe('no-account');
      expect(await redis.exists(creditPaymentKey(id))).toBe(0);
      expect(await redis.exists(userCreditsKey(USER))).toBe(0);
    });

    it('gives a gift of one time no days: a Supporter with no end while its allowance lasts', async () => {
      await gift('pi_1', 400_000, false);
      const open = {
        until: Infinity,
        noEnd: true,
        allowanceMicroUsd: 400_000,
        capMicroUsd: CAP,
      };
      expect(await supporter()).toEqual(open);
      expect(await supporter(NOW + 400 * DAY)).toEqual(open);
      expect(await holdAllowance(redis, USER, 200_000, NOW + 400 * DAY)).toBe(true);
      expect(await holdAllowance(redis, USER, 200_000, NOW + 400 * DAY)).toBe(true);
      // The calls that hold the gift still run.
      expect(await supporter(NOW + 400 * DAY)).toMatchObject({ noEnd: true, allowanceMicroUsd: 0 });
      expect(await supporter(NOW + 400 * DAY + HOLD_MS)).toBeNull();
      expect(await holdAllowance(redis, USER, 1, NOW + 400 * DAY)).toBe(false);
    });

    it('is over when the allowance of a gift of one time pays for nothing more', async () => {
      await gift('pi_1', 400_000, false);
      await spendAllowance(redis, USER, 400_000 - USE_MICRO_USD.trace, NOW);
      expect(await supporter()).toMatchObject({ noEnd: true });
      await spendAllowance(redis, USER, 1, NOW);
      expect(await supporter()).toBeNull();
      expect(await holdAllowance(redis, USER, USE_MICRO_USD.trace, NOW)).toBe(false);
    });

    describe('of one time, whose money is counted apart from the money of bought days', () => {
      const pass = (id: string, days = 7, now = NOW) =>
        grantDays(redis, { id, userId: USER, days }, now);
      const END = NOW + 7 * DAY;

      it('is all that can be used when the bought days are over', async () => {
        await pass('pi_1');
        await gift('pi_2', 400_000, false);
        expect((await supporter())?.allowanceMicroUsd).toBe(CAP + 400_000);
        expect(await supporter(END)).toMatchObject({ noEnd: true, allowanceMicroUsd: 400_000 });
        expect(await holdAllowance(redis, USER, 400_001, END)).toBe(false);
        expect(await holdAllowance(redis, USER, 400_000, END)).toBe(true);
        expect(await supporter(END)).toMatchObject({ allowanceMicroUsd: 0 });
        expect(await supporter(END + HOLD_MS)).toBeNull();
      });

      it('is used after the money of the bought days', async () => {
        await pass('pi_1');
        await gift('pi_2', 400_000, false);
        await spendAllowance(redis, USER, CAP, NOW);
        expect(await supporter(END)).toMatchObject({ allowanceMicroUsd: 400_000 });
        expect(await takeAllowance(redis, USER, 100_000, NOW)).toMatchObject({
          given: 100_000,
          gift: 100_000,
        });
        expect(await supporter(END)).toMatchObject({ allowanceMicroUsd: 300_000 });
      });

      it('never grows from the refill of bought days', async () => {
        await gift('pi_1', 400_000, false);
        await pass('pi_2');
        await spendAllowance(redis, USER, CAP + 400_000, NOW);
        // The refill fills the bought money again, and none of that is the gift.
        expect((await supporter(END - 1))?.allowanceMicroUsd).toBe(CAP);
        expect(await supporter(END)).toBeNull();
        expect(await holdAllowance(redis, USER, USE_MICRO_USD.trace, END)).toBe(false);
      });

      it('says how much of a hold is the gift, and takes that much back', async () => {
        await pass('pi_1');
        await gift('pi_2', 400_000, false);
        await spendAllowance(redis, USER, CAP - 50_000, NOW);
        const hold = await takeAllowance(redis, USER, 200_000, NOW);
        expect(hold).toMatchObject({ given: 150_000, gift: 150_000 });
        // The call cost 30,000: the money of the bought days paid first.
        await addAllowance(redis, USER, 170_000, hold ?? undefined, NOW);
        expect(await supporter(END)).toMatchObject({ allowanceMicroUsd: 400_000 });
      });

      it('gets nothing of a hold that the bought days paid', async () => {
        await pass('pi_1');
        await gift('pi_2', 100_000, false);
        const hold = await takeAllowance(redis, USER, 200_000, NOW);
        expect(hold).toMatchObject({ given: 0, gift: 0 });
        await addAllowance(redis, USER, 150_000, hold ?? undefined, NOW);
        expect(await supporter(END)).toMatchObject({ allowanceMicroUsd: 100_000 });
      });

      it('opens again with what comes back from a hold', async () => {
        await gift('pi_1', 290_000, false);
        // Two questions at one time: the second costs more than it held, and the first made no call.
        const first = await takeAllowance(redis, USER, 200_000, NOW);
        expect(first).toMatchObject({ given: 200_000, gift: 200_000 });
        expect(await takeAllowance(redis, USER, 70_000, NOW)).toMatchObject({
          given: 70_000,
          gift: 70_000,
        });
        await spendAllowance(redis, USER, 5_000, NOW);
        expect(await supporter()).toMatchObject({ noEnd: true, allowanceMicroUsd: 15_000 });
        await addAllowance(redis, USER, 200_000, first ?? undefined, NOW);
        expect(await supporter()).toMatchObject({ noEnd: true, allowanceMicroUsd: 215_000 });
      });

      it('gets back all of a hold that another gift landed in', async () => {
        await pass('pi_1');
        const hold = await takeAllowance(redis, USER, 200_000, NOW);
        await gift('pi_2', 335_500, false);
        await addAllowance(redis, USER, 200_000, hold ?? undefined, NOW);
        expect((await supporter())?.allowanceMicroUsd).toBe(CAP + 335_500);
      });

      it('stays when the bought days beside it are refunded, and their money goes', async () => {
        await gift('pi_1', 335_500, false);
        await pass('pi_2');
        expect((await supporter())?.allowanceMicroUsd).toBe(CAP + 335_500);
        await takeBackDays(redis, 'pi_2', 1, NOW);
        expect(await supporter()).toMatchObject({ noEnd: true, allowanceMicroUsd: 335_500 });
      });

      it('is all that a refund leaves, however much the bought days added', async () => {
        await pass('pi_1');
        await gift('pi_2', 400_000, false);
        await spendAllowance(redis, USER, CAP + 100_000, NOW);
        await takeBackDays(redis, 'pi_1', 1, NOW);
        expect(await supporter()).toMatchObject({ noEnd: true, allowanceMicroUsd: 300_000 });
      });

      it('that lands after a refund makes nothing of the refunded days usable', async () => {
        await pass('pi_1');
        await takeBackDays(redis, 'pi_1', 1, NOW);
        await gift('pi_2', 400_000, false);
        expect(await supporter()).toMatchObject({ noEnd: true, allowanceMicroUsd: 400_000 });
        expect(await holdAllowance(redis, USER, 400_001, NOW)).toBe(false);
      });
    });

    it('leaves a member none of the allowance of bought days that are refunded', async () => {
      await gift('pi_1', 400_000, true);
      await grantDays(redis, { id: 'pi_2', userId: USER, days: 7 }, NOW);
      expect((await supporter())?.allowanceMicroUsd).toBe(CAP + 400_000);
      await takeBackDays(redis, 'pi_2', 1, NOW);
      expect(await supporter()).toMatchObject({ member: true, allowanceMicroUsd: 400_000 });
      await gift('pi_3', 100_000, true, NOW + DAY);
      expect((await supporter(NOW + DAY))?.allowanceMicroUsd).toBe(500_000);
    });

    it('makes no Supporter of a gift of one time that pays for nothing', async () => {
      expect(await gift('pi_1', 0, false)).toBe('added');
      expect(await supporter()).toBeNull();
      expect(await gift('pi_2', USE_MICRO_USD.trace - 1, false)).toBe('added');
      expect(await supporter()).toBeNull();
    });

    it('makes a member of a monthly payment that is worth nothing', async () => {
      expect(await gift('pi_1', 0, true)).toBe('added');
      expect(await supporter()).toMatchObject({ until: NOW + GIFT_MS, member: true });
    });

    it('shows the end of bought days or of a membership beside a gift of one time', async () => {
      await grantDays(redis, { id: 'pi_1', userId: USER, days: 7 }, NOW);
      await gift('pi_2', 400_000, false);
      const during = await supporter();
      expect(during?.until).toBe(NOW + 7 * DAY);
      expect(during).not.toHaveProperty('noEnd');
      expect(await supporter(NOW + 7 * DAY)).toMatchObject({ until: Infinity, noEnd: true });
    });

    it('leaves what bought days did not use to no one, with no gift of one time', async () => {
      await grantDays(redis, { id: 'pi_1', userId: USER, days: 7 }, NOW);
      expect(await supporter(NOW + 7 * DAY)).toBeNull();
      expect(await holdAllowance(redis, USER, 1, NOW + 7 * DAY)).toBe(false);
    });

    it('refills only while bought days run beside it', async () => {
      await grantDays(redis, { id: 'pi_1', userId: USER, days: 7 }, NOW);
      await spendAllowance(redis, USER, CAP, NOW);
      await gift('pi_2', 100_000, true, NOW);
      expect(await supporter(NOW + DAY)).toEqual({
        until: NOW + GIFT_MS,
        allowanceMicroUsd: 100_000 + REFILL,
        capMicroUsd: CAP,
        member: true,
        boughtUntil: NOW + 7 * DAY,
        refillRoomMicroUsd: CAP - REFILL,
      });
      // After the bought days only the given money is left, for a read and for a write.
      const read = (await supporter(NOW + 20 * DAY))?.allowanceMicroUsd;
      expect(read).toBe(100_000);
      expect(await spendAllowance(redis, USER, 0, NOW + 20 * DAY)).toBe(read);
    });

    it('shows the bought days when they end later', async () => {
      await gift('pi_1', 100_000);
      await grantDays(redis, { id: 'pi_2', userId: USER, days: 90 }, NOW);
      expect(await supporter()).toEqual({
        until: NOW + 90 * DAY,
        allowanceMicroUsd: ALLOWANCE.startMicroUsd + 100_000,
        capMicroUsd: CAP + 100_000,
        boughtUntil: NOW + 90 * DAY,
        refillRoomMicroUsd: 0,
      });
    });

    it('goes with its account, and a gift for no account gives none', async () => {
      await gift('pi_1', 400_000);
      await forgetLedger(redis, USER);
      expect(await supporter()).toBeNull();
      expect(await redis.hget(creditPaymentKey('pi_1'), 'user')).toBe('');
      await redis.del(userProfileKey(USER));
      expect(await gift('pi_2', 400_000)).toBe('no-account');
      expect(await redis.exists(userCreditsKey(USER))).toBe(0);
    });
  });
});
