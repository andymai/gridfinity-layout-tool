/**
 * The ledger's writes are Lua scripts, which a fake cannot run.
 *
 * Requires REDIS_TEST_URL (CI supplies a redis:7-alpine service container).
 */

import { randomUUID } from 'crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import { creditPaymentKey, userCreditsKey, userProfileKey } from '../redisKeys.js';
import {
  ANSWER_MS,
  beginTrial,
  endTrial,
  forgetCredits,
  giveBackAnswer,
  grantCredits,
  hasTrial,
  HOLD_MS,
  holdCredits,
  readCredits,
  settleCredits,
  takeBackCredits,
  waitCredits,
} from './ledger.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;

if (!REDIS_TEST_URL && process.env.CI) {
  throw new Error('REDIS_TEST_URL must be set in CI: the integration project cannot be skipped');
}

const USER = 'credits-test-user';
const NOW = 1_800_000_000_000;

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
    await redis.del(userCreditsKey(USER), creditPaymentKey('pi_1'), creditPaymentKey('pi_2'));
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
      await forgetCredits(redis, USER);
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
      await forgetCredits(redis, USER);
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
    await forgetCredits(redis, USER);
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
    await forgetCredits(redis, USER);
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
});
