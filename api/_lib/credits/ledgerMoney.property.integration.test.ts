/**
 * Random orders of what can happen to the allowance of one account, against a
 * real Redis. Each seed gives the same order each time, so a failure names the
 * seed and the step to run again.
 *
 * Requires REDIS_TEST_URL.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Redis } from 'ioredis';
import { creditPaymentKey, userCreditsKey, userProfileKey } from '../redisKeys.js';
import { ALLOWANCE, USE_MICRO_USD } from './economy.js';
import {
  addAllowance,
  grantGift,
  grantDays,
  spendAllowance,
  supporterOf,
  takeAllowance,
  takeBackDays,
  type AllowanceHold,
} from './ledger.js';

const REDIS_TEST_URL = process.env.REDIS_TEST_URL;
const USER = 'money-property-user';
const DAY = 24 * 60 * 60 * 1000;
const SEEDS = 60;
const STEPS = 160;
/** Each refund rounds a part of a micro-dollar. */
const ROUNDING = STEPS;

/** mulberry32: small, and the same numbers for a seed on every machine. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Payment {
  readonly id: string;
  readonly kind: 'pass' | 'gift' | 'member';
  readonly amount: number;
  granted: boolean;
  refunded: number;
  /** The run of bought days that a payment for days counts in. */
  run?: number;
}

interface OpenHold {
  readonly microUsd: number;
  readonly parts: AllowanceHold;
  /** The run of bought days that the hold took from. */
  readonly since: number;
}

describe.skipIf(!REDIS_TEST_URL)('the allowance in random orders (real Redis)', () => {
  let redis: Redis;
  const key = userCreditsKey(USER);

  beforeAll(() => {
    redis = new Redis(REDIS_TEST_URL as string);
  });
  afterAll(() => redis.quit());

  async function run(seed: number): Promise<void> {
    const next = random(seed);
    const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)];
    const between = (low: number, high: number): number => low + Math.floor(next() * (high - low));
    await redis.del(key, ...(await redis.keys(creditPaymentKey(`s${seed}-*`))));
    await redis.set(userProfileKey(USER), '{}');

    let now = 1_800_000_000_000 + seed * DAY;
    const start = now;
    const payments: Payment[] = [];
    const holds: OpenHold[] = [];
    let granted = 0;
    let used = 0;
    // The payments for days that gave some: one that arrives with all of it refunded gives none.
    let counted = 0;
    // What the payments for the days that run still give of bought money: their
    // starts less the refunded parts, the most that the clock can refill, less
    // what calls took. A new payment owes nothing of what went above it before.
    let boughtRoom = 0;
    const START = ALLOWANCE.startMicroUsd;
    let run = 0;

    const account = () => redis.hgetall(key);
    const amounts = async () => {
      const [allowance, given, gift, heldGift] = (
        await redis.hmget(key, 'allowance', 'givenLeft', 'giftLeft', 'giftHeld')
      ).map(Number);
      return { allowance, given, gift, heldGift };
    };
    const grant = (payment: Payment) =>
      payment.kind === 'pass'
        ? grantDays(redis, { id: payment.id, userId: USER, days: payment.amount }, now)
        : grantGift(
            redis,
            {
              id: payment.id,
              userId: USER,
              microUsd: payment.amount,
              monthly: payment.kind === 'member',
            },
            now
          );
    const pay = async (payment: Payment): Promise<void> => {
      const running = Number(await redis.hget(key, 'passUntil')) > now;
      const outcome = await grant(payment);
      payment.granted = true;
      if (outcome !== 'added') return;
      granted += payment.kind === 'pass' ? START : payment.amount;
      if (payment.kind !== 'pass') return;
      counted += 1;
      if (!running) run += 1;
      payment.run = run;
      boughtRoom = (running ? Math.max(0, boughtRoom) : 0) + START * (1 - payment.refunded);
    };
    const bought = async (): Promise<number> => {
      const { allowance, given } = await amounts();
      return allowance - given;
    };
    const fresh = (kind: Payment['kind'], amount: number): Payment => {
      const payment = {
        id: `s${seed}-${payments.length}`,
        kind,
        amount,
        granted: false,
        refunded: 0,
      };
      payments.push(payment);
      return payment;
    };
    const end = async ({ microUsd, parts, since }: OpenHold, cost: number): Promise<void> => {
      const unused = Math.max(0, microUsd - cost);
      await spendAllowance(redis, USER, 0, now);
      const before = (await amounts()).allowance;
      const boughtBefore = await bought();
      if (cost > microUsd) await spendAllowance(redis, USER, cost - microUsd, now);
      const over = before - (await amounts()).allowance;
      boughtRoom -= boughtBefore - (await bought());
      await addAllowance(redis, USER, unused, parts, now);
      used += microUsd - unused + over;
      // The given money gets its part back first. The bought money of days that ended comes back to no one.
      if (since === run) boughtRoom += Math.max(0, unused - parts.given);
    };

    const steps: Record<string, (known?: Payment) => Promise<void>> = {
      pass: () => pay(fresh('pass', pick([7, 30, 90]))),
      gift: () => pay(fresh('gift', between(10_000, 8_000_000))),
      member: () => pay(fresh('member', between(0, 3_000_000))),
      async replay() {
        const known = payments.filter((payment) => payment.granted);
        if (known.length === 0) return;
        const before = await account();
        expect(await grant(pick(known))).not.toBe('added');
        expect(await account()).toEqual(before);
      },
      async hold() {
        const microUsd = pick(Object.values(USE_MICRO_USD));
        const can = (await supporterOf(redis, USER, now))?.allowanceMicroUsd ?? 0;
        const parts = await takeAllowance(redis, USER, microUsd, now);
        expect(parts !== null).toBe(microUsd <= can);
        if (parts === null) return;
        holds.push({ microUsd, parts, since: run });
        boughtRoom -= microUsd - parts.given;
      },
      async settle() {
        const [hold] = holds.splice(Math.floor(next() * holds.length), 1);
        if (hold) await end(hold, between(0, Math.floor(hold.microUsd * 1.5)));
      },
      async release() {
        const [hold] = holds.splice(Math.floor(next() * holds.length), 1);
        if (hold) await end(hold, 0);
      },
      async clock() {
        const passed = pick([60_000, DAY / 3, DAY, 5 * DAY, 12 * DAY, 40 * DAY]);
        await spendAllowance(redis, USER, 0, now);
        const runs = Math.max(0, Number(await redis.hget(key, 'passUntil')) - now);
        const refill = Math.ceil((Math.min(passed, runs) * ALLOWANCE.refillADayMicroUsd) / DAY);
        // The refill stops where the bought money is full.
        boughtRoom += Math.min(refill, ALLOWANCE.capMicroUsd - (await bought()));
        now += passed;
      },
      async drain() {
        const [hold] = holds.splice(Math.floor(next() * holds.length), 1);
        if (hold) await end(hold, hold.microUsd + between(0, 1_200_000));
      },
      async rebuy() {
        const payment = fresh('pass', pick([7, 30]));
        await pay(payment);
        await steps.refund?.(payment);
      },
      async refund(known?: Payment) {
        const early = known === undefined && next() < 0.15 ? fresh('pass', pick([7, 30])) : null;
        const payment = known ?? early ?? (payments.length > 0 ? pick(payments) : null);
        if (payment === null) return;
        const share = Math.max(payment.refunded, pick([0.25, 0.5, 1]));
        const { given, gift } = await amounts();
        await takeBackDays(redis, payment.id, share, now);
        if (payment.run === run) {
          // What was used is owed by nothing later: only the money in open holds can still go back.
          const out = holds.reduce((sum, hold) => sum + hold.microUsd - hold.parts.given, 0);
          boughtRoom = Math.max(-out, boughtRoom - START * (share - payment.refunded));
        }
        payment.refunded = share;
        const after = await account();
        expect(await amounts()).toMatchObject({ given, gift });
        await takeBackDays(redis, payment.id, share, now);
        await takeBackDays(redis, payment.id, share / 2, now);
        expect(await account()).toEqual(after);
      },
      async late() {
        const waits = payments.filter((payment) => !payment.granted);
        if (waits.length > 0) await pay(pick(waits));
      },
    };
    const names = Object.keys(steps);

    for (let step = 0; step < STEPS; step++) {
      const name = pick(names);
      const at = `seed ${seed}, step ${step} (${name})`;
      await steps[name]?.();
      const { allowance, given, gift, heldGift } = await amounts();
      for (const amount of [allowance, given, gift, heldGift]) {
        expect(Number.isInteger(amount), at).toBe(true);
        expect(amount, at).toBeGreaterThanOrEqual(0);
      }
      expect(gift, at).toBeLessThanOrEqual(given);
      expect(given, at).toBeLessThanOrEqual(allowance);
      expect(given, at).toBeLessThanOrEqual(ALLOWANCE.mostMicroUsd);
      expect(allowance - given, at).toBeLessThanOrEqual(ALLOWANCE.capMicroUsd);
      const supporter = await supporterOf(redis, USER, now);
      // A read counts the refill that the account has not written yet.
      expect(supporter?.allowanceMicroUsd ?? 0, at).toBeLessThanOrEqual(
        ALLOWANCE.capMicroUsd + given
      );
      expect(supporter?.allowanceMicroUsd ?? 0, at).toBeGreaterThanOrEqual(0);
      const refill = Math.ceil(((now - start) * ALLOWANCE.refillADayMicroUsd) / DAY);
      const out = holds.reduce((sum, hold) => sum + hold.microUsd, 0);
      expect(used + out + allowance, at).toBeLessThanOrEqual(granted + refill);
      expect(Number(await redis.hget(key, 'supporterPayments')), at).toBe(counted);
      const usableBought = Number(await redis.hget(key, 'passUntil')) > now ? allowance - given : 0;
      expect(usableBought, at).toBeLessThanOrEqual(Math.max(0, boughtRoom) + ROUNDING);
    }
  }

  it.each(Array.from({ length: SEEDS }, (_, seed) => seed + 1))(
    'keeps its rules for seed %i',
    (seed) => run(seed),
    60_000
  );
});
