import type { Redis } from 'ioredis';
import { capFromEnv } from '../dailyCount.js';
import { logger } from '../logger.js';
import {
  appAskQuickSpendKey,
  appAskSpendKey,
  askAiMonthSpendKey,
  docsAskSpendKey,
} from '../redisKeys.js';
import { quickShare } from './levels.js';
import { SPEND_TTL_SECONDS, dailyCapUsd, spendDay } from './spend.js';
import type { AskPool } from './spend.js';

export const DEFAULT_MONTHLY_BUDGET_USD = 300;
/** A busy day may spend this many even shares. Each later day's share shrinks to match. */
const BUSY_DAY_SHARES = 2;
/** Kept for Quick on each day left in the month, so a busy Standard cannot end Quick before the month does. */
const QUICK_KEPT_USD = 3;
/** The most that it keeps on each day, as a part of the month's budget, so a small budget still opens Standard. */
const QUICK_KEPT_PART = 0.01;

const quickKeptUsd = (budget: number): number =>
  quickShare() === null
    ? 0
    : Math.min(QUICK_KEPT_USD, QUICK_KEPT_PART * budget, dailyCapUsd('quick'));
const MONTH_TTL_SECONDS = 40 * 24 * 60 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;

/** One budget for all of Ask AI, for a UTC month. */
export const monthlyBudgetUsd = (): number =>
  capFromEnv(process.env.ASK_AI_MONTHLY_BUDGET_USD, DEFAULT_MONTHLY_BUDGET_USD);

export const spendMonth = (now: Date = new Date()): string => now.toISOString().slice(0, 7);

export function daysLeftInMonth(now: Date = new Date()): number {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  return Math.round((next - today) / DAY_MS);
}

/**
 * What both doors together may spend today: twice an even share of what the
 * month had left when the day began, and never more than that. The share comes
 * from what is left, so a quiet day leaves more for the days after it.
 */
export function dayShareUsd(budget: number, spentBeforeToday: number, daysLeft: number): number {
  const left = Math.max(0, budget - Math.max(0, spentBeforeToday));
  return Math.min(left, (BUSY_DAY_SHARES * left) / Math.max(1, daysLeft));
}

const OTHER_POOLS: Readonly<Record<AskPool, readonly [AskPool, AskPool]>> = {
  docs: ['app', 'quick'],
  app: ['docs', 'quick'],
  quick: ['docs', 'app'],
};

interface Spent {
  readonly day: Readonly<Record<AskPool, number>>;
  readonly month: number;
}

function dayKey(pool: AskPool, day: string): string {
  if (pool === 'quick') return appAskQuickSpendKey(day);
  return pool === 'app' ? appAskSpendKey(day) : docsAskSpendKey(day);
}
const amount = (value: unknown): number => {
  const usd = Number(value ?? 0);
  return Number.isFinite(usd) ? usd : 0;
};

/**
 * A paced asker waits for tomorrow once both doors' day reaches its share. The
 * month key starts empty on a day that the doors already spent in, so the
 * spend before today counts no lower than 0. Quick takes no share: its own cap
 * paces it, and it ends with the month's budget.
 */
function overCap(spent: Spent, pool: AskPool, paced: boolean, now: Date): boolean {
  const { day, month } = spent;
  if (day[pool] >= dailyCapUsd(pool)) return true;
  if (!paced) return false;
  const budget = monthlyBudgetUsd();
  // Quick can spend more than its kept part, so the doors' share alone does not see the month end.
  if (month >= budget) return true;
  if (pool === 'quick') return false;
  const doors = day.app + day.docs;
  const left = daysLeftInMonth(now);
  const forDoors = budget - quickKeptUsd(budget) * left;
  return doors >= dayShareUsd(forDoors, month - doors - day.quick, left);
}

function spentOf(
  pool: AskPool,
  own: number,
  others: readonly [unknown, unknown],
  month: number
): Spent {
  const [first, second] = OTHER_POOLS[pool];
  const day = { docs: 0, app: 0, quick: 0 };
  day[pool] = own;
  day[first] = amount(others[0]);
  day[second] = amount(others[1]);
  return { day, month };
}

export async function askRests(
  redis: Redis,
  pool: AskPool,
  paced: boolean,
  now: Date = new Date()
): Promise<boolean> {
  const day = spendDay(now);
  const [first, second] = OTHER_POOLS[pool];
  const [own, one, two, month] = await Promise.all([
    redis.get(dayKey(pool, day)),
    redis.get(dayKey(first, day)),
    redis.get(dayKey(second, day)),
    redis.get(askAiMonthSpendKey(spendMonth(now))),
  ]);
  return overCap(spentOf(pool, amount(own), [one, two], amount(month)), pool, paced, now);
}

export interface Period {
  readonly day: string;
  readonly month: string;
}

export const periodOf = (now: Date): Period => ({ day: spendDay(now), month: spendMonth(now) });

/**
 * Where a reserve put its money. The charge and the release of the call go to
 * the same period, so a call across midnight costs the day that admitted it.
 */
export interface Held extends Period {
  readonly usd: number;
}

/** Holds the money in the pool's day and the month, or holds nothing when the spend before it was over a cap. */
export async function reserveAskSpend(
  redis: Redis,
  usd: number,
  pool: AskPool,
  paced: boolean,
  now: Date = new Date()
): Promise<Held | null> {
  const held = { ...periodOf(now), usd };
  const own = dayKey(pool, held.day);
  const [first, second] = OTHER_POOLS[pool];
  const month = askAiMonthSpendKey(held.month);
  const results = await redis
    .multi()
    .incrbyfloat(own, usd)
    .expire(own, SPEND_TTL_SECONDS)
    .incrbyfloat(month, usd)
    .expire(month, MONTH_TTL_SECONDS)
    .get(dayKey(first, held.day))
    .get(dayKey(second, held.day))
    .exec();
  if (results === null) return null;
  const ownTotal = Number(results[0]?.[1]);
  const monthTotal = Number(results[2]?.[1]);
  const others = [results[4]?.[1], results[5]?.[1]] as const;
  const before = spentOf(pool, ownTotal - usd, others, monthTotal - usd);
  if (Number.isFinite(ownTotal) && Number.isFinite(monthTotal)) {
    if (!overCap(before, pool, paced, now)) return held;
  }
  await releaseAskSpend(redis, held, pool).catch(logSpendError);
  return null;
}

export async function addAskSpend(
  redis: Redis,
  usd: number,
  pool: AskPool,
  period: Period = periodOf(new Date())
): Promise<void> {
  if (!(usd > 0)) return;
  const own = dayKey(pool, period.day);
  const month = askAiMonthSpendKey(period.month);
  written(
    await redis
      .multi()
      .incrbyfloat(own, usd)
      .expire(own, SPEND_TTL_SECONDS)
      .incrbyfloat(month, usd)
      .expire(month, MONTH_TTL_SECONDS)
      .exec()
  );
}

export async function releaseAskSpend(redis: Redis, held: Held, pool: AskPool): Promise<void> {
  written(
    await redis
      .multi()
      .incrbyfloat(dayKey(pool, held.day), -held.usd)
      .incrbyfloat(askAiMonthSpendKey(held.month), -held.usd)
      .exec()
  );
}

function written(results: [Error | null, unknown][] | null): void {
  const failed =
    results === null ? new Error('Spend write aborted') : results.find(([error]) => error)?.[0];
  if (failed) throw failed;
}

export function logSpendError(caught: unknown): void {
  logger.error('Docs ask spend write failed', { error: String(caught) });
}
