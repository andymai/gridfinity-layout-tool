/**
 * Bought money and given money in the ledger, against a real Redis.
 *
 * Requires REDIS_TEST_URL.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import { creditPaymentKey, userCreditsKey, userProfileKey } from '../redisKeys.js';
import { ALLOWANCE, GIFT_SUPPORTER_DAYS, USE_MICRO_USD } from './economy.js';
import {
  addAllowance,
  grantGift,
  grantPass,
  HOLD_MS,
  spendAllowance,
  supporterOf,
  takeAllowance,
  takeBackPass,
} from './ledger.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;
const USER = 'money-test-user';
const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;
const { startMicroUsd: START, refillADayMicroUsd: REFILL } = ALLOWANCE;

/** Whether the account could take a hold of this much. */
const holdAllowance = async (...hold: Parameters<typeof takeAllowance>): Promise<boolean> =>
  (await takeAllowance(...hold)) !== null;

describe.skipIf(!REDIS_TEST_URL)('bought and given money (real Redis)', () => {
  let redis: Redis;
  const key = userCreditsKey(USER);
  const pass = (id: string, days = 7, now = NOW) =>
    grantPass(redis, { id, userId: USER, days }, now);
  const gift = (id: string, microUsd: number, monthly = false, now = NOW) =>
    grantGift(redis, { id, userId: USER, microUsd, monthly }, now);
  const supporter = (now = NOW) => supporterOf(redis, USER, now);
  const usable = async (now = NOW) => (await supporter(now))?.allowanceMicroUsd ?? null;
  const spend = (microUsd: number, now = NOW) => spendAllowance(redis, USER, microUsd, now);
  const refund = (id: string, share = 1, now = NOW) => takeBackPass(redis, id, share, now);
  const held = async (): Promise<Record<string, number>> =>
    Object.fromEntries(
      (await redis.hmget(key, 'allowance', 'givenLeft', 'giftLeft')).map((value, i) => [
        ['allowance', 'given', 'gift'][i],
        Number(value),
      ])
    );

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
  });
  afterAll(() => redis.quit());
  beforeEach(async () => {
    await redis.del(key, ...(await redis.keys(creditPaymentKey('*'))));
    await redis.set(userProfileKey(USER), '{}');
  });

  describe('bought days beside a gift', () => {
    const GIFT = 6_487_290;

    it.each([
      ['the gift first', ['gift', 'pass']],
      ['the days first', ['pass', 'gift']],
    ])('give the full start and keep the gift whole, with %s', async (_name, order) => {
      for (const step of order) await (step === 'gift' ? gift('pi_g', GIFT) : pass('pi_p'));
      expect(await held()).toEqual({ allowance: START + GIFT, given: GIFT, gift: GIFT });
      expect(await supporter()).toMatchObject({
        until: NOW + 7 * DAY,
        boughtUntil: NOW + 7 * DAY,
        allowanceMicroUsd: START + GIFT,
      });
    });

    it.each([false, true])('refill their own money under a gift (monthly: %s)', async (monthly) => {
      await gift('pi_g', GIFT, monthly);
      await pass('pi_p');
      await spend(1_000_000);
      expect(await usable()).toBe(START + GIFT - 1_000_000);
      expect(await usable(NOW + DAY)).toBe(START + GIFT - 1_000_000 + REFILL);
      expect(await usable(NOW + 6 * DAY)).toBe(START + GIFT);
      expect(await spend(0, NOW + 6 * DAY)).toBe(START + GIFT);
      expect(await held()).toMatchObject({ given: GIFT });
    });

    it('pay before the given money, and the money of a membership before a gift of one time', async () => {
      await pass('pi_p');
      await gift('pi_m', 300_000, true);
      await gift('pi_g', 400_000);
      await spend(START + 100_000);
      expect(await held()).toEqual({ allowance: 600_000, given: 600_000, gift: 400_000 });
      expect(await takeAllowance(redis, USER, 300_000, NOW)).toMatchObject({
        given: 300_000,
        gift: 100_000,
      });
    });

    it('leave their money to no one when they end, also beside a membership', async () => {
      await pass('pi_p');
      await gift('pi_m', 300_000, true);
      expect(await usable(NOW + 7 * DAY - 1)).toBe(START + 300_000);
      expect(await supporter(NOW + 7 * DAY)).toMatchObject({
        member: true,
        allowanceMicroUsd: 300_000,
      });
      expect(await supporter(NOW + 7 * DAY)).not.toHaveProperty('boughtUntil');
      expect(await holdAllowance(redis, USER, 300_001, NOW + 7 * DAY)).toBe(false);
      expect(await holdAllowance(redis, USER, 300_000, NOW + 7 * DAY)).toBe(true);
    });
  });

  describe('a refund of one of two payments for days', () => {
    it.each(['pi_1', 'pi_2'])('leaves what one gives, when %s goes back', async (back) => {
      await pass('pi_1', 30);
      await pass('pi_2', 30);
      await spend(1_000_000);
      await refund(back);
      expect(await supporter()).toMatchObject({
        until: NOW + 30 * DAY,
        allowanceMicroUsd: START - 1_000_000,
      });
      await refund(back === 'pi_1' ? 'pi_2' : 'pi_1');
      expect(await supporter()).toBeNull();
      expect(await held()).toMatchObject({ allowance: 0 });
    });

    it.each(['pi_1', 'pi_2'])('leaves a full allowance full, when %s goes back', async (back) => {
      await pass('pi_1', 30);
      await pass('pi_2', 30);
      await refund(back);
      expect(await usable()).toBe(START);
    });

    it('leaves no usable money when the other one is over', async () => {
      await pass('pi_1', 7);
      await spend(500_000);
      const later = NOW + 10 * DAY;
      await pass('pi_2', 7, later);
      expect(await usable(later)).toBe(START);
      await refund('pi_2', 1, later);
      expect(await supporter(later)).toBeNull();
      expect(await holdAllowance(redis, USER, 1, later)).toBe(false);
    });

    it('takes its part of the start for a part of the price, one time', async () => {
      await pass('pi_1', 30);
      await refund('pi_1', 0.5);
      expect(await usable()).toBe(START / 2);
      await refund('pi_1', 0.5);
      expect(await usable()).toBe(START / 2);
      expect(await usable(NOW + 10 * DAY)).toBe(START / 2);
    });
  });

  describe('a refund of days that were bought beside others', () => {
    const LEFT = 200_000;
    const buyOnUsed = async (): Promise<void> => {
      await pass('pi_1', 90);
      await spend(START - LEFT);
      await pass('pi_2', 30);
      expect(await usable()).toBe(START);
    };

    it.each(['pi_1', 'pi_2'])(
      'takes back what its start added, when %s goes back',
      async (back) => {
        await buyOnUsed();
        await refund(back);
        // One payment is left, and its start is used but for this.
        expect(await usable()).toBe(LEFT);
      }
    );

    it('gives nothing for buying and refunding again and again', async () => {
      await buyOnUsed();
      await refund('pi_2');
      for (const id of ['pi_3', 'pi_4', 'pi_5']) {
        await pass(id, 30);
        await refund(id);
      }
      expect(await usable()).toBe(LEFT);
    });

    it('takes it back from a hold that returns after the refund', async () => {
      await buyOnUsed();
      const hold = await takeAllowance(redis, USER, START - 100_000, NOW);
      await refund('pi_2');
      expect(await usable()).toBe(0);
      await addAllowance(redis, USER, START - 100_000, hold ?? undefined, NOW);
      expect(await usable()).toBe(LEFT);
    });

    it('gives a hold back up to the part that stays, after what it owes the refund', async () => {
      await pass('pi_1');
      const hold = await takeAllowance(redis, USER, 200_000, NOW);
      await refund('pi_1', 0.9);
      expect(await usable()).toBe(0);
      await addAllowance(redis, USER, 200_000, hold ?? undefined, NOW);
      expect(await usable()).toBe(START / 10);
    });

    it('keeps the money of a member of a version that kept one amount', async () => {
      await redis.hset(key, {
        giftUntil: NOW + 20 * DAY,
        memberUntil: NOW + 20 * DAY,
        allowance: 300_000,
        allowanceAt: NOW,
      });
      expect(await usable()).toBe(300_000);
      await gift('pi_m', 500_000, true);
      expect(await usable()).toBe(800_000);
      await pass('pi_1');
      await refund('pi_1');
      expect(await usable()).toBe(800_000);
    });

    it.each([
      [1, 30, 30],
      [0.5, 90, 90],
    ])(
      'leaves the days of a later payment when days that are over go back',
      async (share, days, left) => {
        await pass('pi_1', 30);
        const later = NOW + 40 * DAY;
        await pass('pi_2', days, later);
        await refund('pi_1', share, later);
        expect(await supporter(later)).toMatchObject({
          until: later + left * DAY,
          allowanceMicroUsd: START,
        });
      }
    );

    it('keeps the bought money of an earlier layout as bought after its days', async () => {
      await redis.hset(key, { passUntil: NOW - DAY, allowance: START, allowanceAt: NOW - DAY });
      await gift('pi_m', 300_000, true);
      expect(await usable()).toBe(300_000);
    });

    it('keeps what gifts added in an earlier layout, also after its days', async () => {
      await redis.hset(key, {
        passUntil: NOW - DAY,
        giftUntil: NOW + 20 * DAY,
        memberUntil: NOW + 20 * DAY,
        allowance: 2_800_000,
        allowanceCap: START + 2_800_000,
        allowanceAt: NOW - DAY,
      });
      expect(await usable()).toBe(2_800_000);
      await gift('pi_m', 300_000, true);
      expect(await usable()).toBe(3_100_000);
    });

    it('counts as given only what is above the cap of bought days, while days of an earlier layout run', async () => {
      await redis.hset(key, {
        passUntil: NOW + 20 * DAY,
        allowance: START,
        allowanceCap: START + 1_300_000,
        allowanceAt: NOW,
      });
      expect(await usable(NOW + 5 * DAY)).toBe(START);
      await redis.hset(key, { allowance: START + 400_000 });
      expect(await usable()).toBe(START + 400_000);
      await spend(START);
      expect(await held()).toMatchObject({ allowance: 400_000, given: 400_000 });
    });

    it('remembers what an account of an earlier layout used of its start', async () => {
      await redis.hset(key, {
        passUntil: NOW + 30 * DAY,
        allowance: LEFT,
        allowanceAt: NOW,
        [creditPaymentKey('pi_old')]: 1,
      });
      await redis.hset(creditPaymentKey('pi_old'), {
        user: USER,
        passMs: 30 * DAY,
        given: 30 * DAY,
      });
      await pass('pi_2', 30);
      await refund('pi_2');
      expect(await usable()).toBe(LEFT);
    });

    describe('with a hold that returns after new days were bought', () => {
      const HELD = 200_000;
      const returns = async (now = NOW): Promise<number | null> => {
        await spend(HELD, now);
        expect(await usable(now)).toBe(START - HELD);
        return usable(now);
      };

      it('brings nothing back after a refund', async () => {
        await pass('pi_1');
        const hold = await takeAllowance(redis, USER, HELD, NOW);
        await refund('pi_1');
        await pass('pi_2');
        await returns();
        await addAllowance(redis, USER, HELD, hold ?? undefined, NOW);
        expect(await usable()).toBe(START - HELD);
      });

      it('comes back whole when the days that were bought during it go back', async () => {
        await pass('pi_1');
        const hold = await takeAllowance(redis, USER, 70_000, NOW);
        await pass('pi_2');
        await refund('pi_2');
        expect(await usable()).toBe(START - 70_000);
        await addAllowance(redis, USER, 70_000, hold ?? undefined, NOW);
        expect(await usable()).toBe(START);
      });

      it('owes nothing for the part that its call used, once it has ended', async () => {
        await pass('pi_1', 7);
        const hold = await takeAllowance(redis, USER, HELD, NOW + 7 * DAY - 1);
        const later = NOW + 7 * DAY + 60_000;
        await pass('pi_2', 7, later);
        await addAllowance(redis, USER, HELD / 2, hold ?? undefined, later);
        expect(await usable(later)).toBe(START);
        await refund('pi_2', 0.5, later);
        expect(await usable(later)).toBe(START / 2);
      });

      it('takes nothing of a hold that began after the new days', async () => {
        await pass('pi_1', 7);
        const old = await takeAllowance(redis, USER, HELD, NOW + 7 * DAY - 1);
        const later = NOW + 7 * DAY + 60_000;
        await pass('pi_2', 7, later);
        const hold = await takeAllowance(redis, USER, 70_000, later);
        await addAllowance(redis, USER, 40_000, hold ?? undefined, later);
        expect(await usable(later)).toBe(START - 30_000);
        await addAllowance(redis, USER, HELD, old ?? undefined, later);
        expect(await usable(later)).toBe(START - 30_000);
      });

      it('brings nothing back after the end of its days', async () => {
        await pass('pi_1', 7);
        const hold = await takeAllowance(redis, USER, HELD, NOW + 7 * DAY - 1);
        const later = NOW + 7 * DAY + 60_000;
        await pass('pi_2', 7, later);
        await returns(later);
        await addAllowance(redis, USER, HELD, hold ?? undefined, later);
        expect(await usable(later)).toBe(START - HELD);
      });
    });

    it('takes nothing of a later refill for what a refunded payment had used', async () => {
      await pass('pi_1', 90);
      await spend(START);
      await pass('pi_2', 30);
      await spend(START);
      await refund('pi_2');
      const later = NOW + 5 * DAY;
      expect(await usable(later)).toBe(START);
      const hold = await takeAllowance(redis, USER, 70_000, later);
      await addAllowance(redis, USER, 70_000, hold ?? undefined, later);
      expect(await usable(later)).toBe(START);
    });

    it('owes nothing for what a refunded payment had used, once new days are bought', async () => {
      await pass('pi_1');
      await spend(START);
      await refund('pi_1');
      await pass('pi_2');
      expect(await usable()).toBe(START);
      const hold = await takeAllowance(redis, USER, 200_000, NOW);
      await addAllowance(redis, USER, 200_000, hold ?? undefined, NOW);
      expect(await usable()).toBe(START);
    });

    it('does not count payments whose days are over', async () => {
      await pass('pi_1', 7);
      await pass('pi_2', 7);
      const later = NOW + 30 * DAY;
      await pass('pi_3', 90, later);
      await spend(START, later);
      await pass('pi_4', 30, later);
      await refund('pi_4', 1, later);
      expect(await usable(later)).toBe(0);
      // A late refund of days that are over takes none of the new money.
      await pass('pi_5', 30, later);
      await refund('pi_1', 1, later);
      expect(await usable(later)).toBe(START);
    });

    it('counts a record of a version that did not count them', async () => {
      const id = 'pi_old';
      const ms = 30 * DAY;
      await redis.hset(key, {
        passUntil: NOW + ms,
        allowance: START,
        allowanceAt: NOW,
        [creditPaymentKey(id)]: 1,
      });
      await redis.hset(creditPaymentKey(id), { user: USER, passMs: ms, given: ms });
      expect(await usable()).toBe(START);
      expect(await refund(id)).toEqual({ boughtDays: 30, days: 30 });
      expect(await supporter()).toBeNull();
      expect(await held()).toMatchObject({ allowance: 0 });
      await gift('pi_m', 300_000, true);
      expect(await usable()).toBe(300_000);
    });

    it('takes half from such a record for half of the price', async () => {
      const ms = 30 * DAY;
      await redis.hset(key, {
        passUntil: NOW + ms,
        allowance: START,
        allowanceAt: NOW,
        [creditPaymentKey('pi_old')]: 1,
      });
      await redis.hset(creditPaymentKey('pi_old'), { user: USER, passMs: ms, given: ms });
      await refund('pi_old', 0.5);
      expect(await usable()).toBe(START / 2);
    });
  });

  describe('a refund of bought days', () => {
    it.each([true, false])('never takes given money (monthly: %s)', async (monthly) => {
      await pass('pi_p');
      await spend(START);
      await gift('pi_g', 1_306_500, monthly);
      await refund('pi_p');
      expect(await held()).toMatchObject({ allowance: 1_306_500, given: 1_306_500 });
      expect(await supporter()).toMatchObject({
        ...(monthly ? { member: true } : { noEnd: true }),
        allowanceMicroUsd: 1_306_500,
      });
    });

    it('takes the bought money and leaves the money of a member beside it', async () => {
      await gift('pi_g', 400_000, true);
      await pass('pi_p');
      await refund('pi_p');
      expect(await held()).toEqual({ allowance: 400_000, given: 400_000, gift: 0 });
    });

    it('gives a hold that comes back after it at most what was held, and none of it without days', async () => {
      await pass('pi_p');
      const hold = await takeAllowance(redis, USER, 200_000, NOW);
      expect(hold).toMatchObject({ given: 0, gift: 0 });
      await refund('pi_p');
      await addAllowance(redis, USER, 200_000, hold ?? undefined, NOW);
      expect(await held()).toMatchObject({ allowance: 0 });
      expect(await supporter()).toBeNull();
      await gift('pi_m', 300_000, true);
      expect(await usable()).toBe(300_000);
    });

    it('gives the money of a gift back to the gift when its hold comes back after it', async () => {
      await pass('pi_p');
      await gift('pi_g', 400_000);
      await spend(START);
      const hold = await takeAllowance(redis, USER, 200_000, NOW);
      expect(hold).toMatchObject({ given: 200_000, gift: 200_000 });
      await refund('pi_p');
      await addAllowance(redis, USER, 200_000, hold ?? undefined, NOW);
      expect(await held()).toEqual({ allowance: 400_000, given: 400_000, gift: 400_000 });
      await addAllowance(redis, USER, 200_000, hold ?? undefined, NOW);
      expect((await held()).allowance).toBeLessThanOrEqual(600_000);
    });
  });

  describe('a Supporter with no end', () => {
    const take = (microUsd: number, now = NOW) => takeAllowance(redis, USER, microUsd, now);

    it('stays one while a call holds the last of the gift, and ends when it is used', async () => {
      await gift('pi_g', 100_000);
      const hold = await take(USE_MICRO_USD.standard);
      expect(await supporter()).toMatchObject({ noEnd: true, allowanceMicroUsd: 30_000 });
      await addAllowance(redis, USER, 0, hold ?? undefined, NOW);
      expect(await supporter()).toBeNull();
    });

    it('has the gift again when the call used nothing', async () => {
      await gift('pi_g', 100_000);
      const hold = await take(USE_MICRO_USD.standard);
      await addAllowance(redis, USER, USE_MICRO_USD.standard, hold ?? undefined, NOW);
      expect(await supporter()).toMatchObject({ noEnd: true, allowanceMicroUsd: 100_000 });
    });

    it('ends by itself when a hold never comes back', async () => {
      await gift('pi_g', 100_000);
      await take(USE_MICRO_USD.standard);
      expect(await supporter(NOW + HOLD_MS - 1)).toMatchObject({ noEnd: true });
      expect(await supporter(NOW + HOLD_MS)).toBeNull();
    });

    it('stays one for the second of two calls when the first ends', async () => {
      await gift('pi_g', 150_000);
      const first = await take(USE_MICRO_USD.standard);
      await take(USE_MICRO_USD.standard);
      await addAllowance(redis, USER, 0, first ?? undefined, NOW);
      expect(await supporter()).toMatchObject({ noEnd: true, allowanceMicroUsd: 10_000 });
    });

    it('is none for a hold of bought money only', async () => {
      await pass('pi_p');
      await take(USE_MICRO_USD.standard);
      expect(await supporter(NOW + 7 * DAY)).toBeNull();
    });
  });

  it('keeps a membership running for its days beside all of it', async () => {
    await gift('pi_m', 300_000, true);
    expect((await supporter())?.until).toBe(NOW + GIFT_SUPPORTER_DAYS * DAY);
  });
});
