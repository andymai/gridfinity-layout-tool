import type { Redis } from 'ioredis';
import { capFromEnv } from '../dailyCount.js';
import { logger } from '../logger.js';
import { appAskSpendKey, askAiMonthSpendKey, docsAskSpendKey } from '../redisKeys.js';
import { SPEND_TTL_SECONDS, dailyCapUsd, spendDay } from './spend.js';
import type { Door } from './tools.js';

export const DEFAULT_MONTHLY_BUDGET_USD = 300;
/** A busy day may spend this many even shares. Each later day's share shrinks to match. */
const BUSY_DAY_SHARES = 2;
const MONTH_TTL_SECONDS = 40 * 24 * 60 * 60;
const DAY_MS = 24 * 60 * 60 * 1000;

/** One budget for both doors, for a UTC month. */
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

interface Spent {
  readonly door: number;
  readonly both: number;
  readonly month: number;
}

const otherDoor = (door: Door): Door => (door === 'app' ? 'docs' : 'app');
const dayKey = (door: Door, day: string): string =>
  door === 'app' ? appAskSpendKey(day) : docsAskSpendKey(day);
const amount = (value: unknown): number => {
  const usd = Number(value ?? 0);
  return Number.isFinite(usd) ? usd : 0;
};

/**
 * A paced asker waits for tomorrow once both doors' day reaches its share. The
 * month key starts empty on a day that the doors already spent in, so the
 * spend before today counts no lower than 0.
 */
function overCap(spent: Spent, door: Door, paced: boolean, now: Date): boolean {
  if (spent.door >= dailyCapUsd(door)) return true;
  if (!paced) return false;
  const share = dayShareUsd(monthlyBudgetUsd(), spent.month - spent.both, daysLeftInMonth(now));
  return spent.both >= share;
}

export async function askRests(
  redis: Redis,
  door: Door,
  paced: boolean,
  now: Date = new Date()
): Promise<boolean> {
  const day = spendDay(now);
  const [own, other, month] = await Promise.all([
    redis.get(dayKey(door, day)),
    redis.get(dayKey(otherDoor(door), day)),
    redis.get(askAiMonthSpendKey(spendMonth(now))),
  ]);
  const spent = { door: amount(own), both: amount(own) + amount(other), month: amount(month) };
  return overCap(spent, door, paced, now);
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

/** Holds the money in the door's day and the month, or holds nothing when the spend before it was over a cap. */
export async function reserveAskSpend(
  redis: Redis,
  usd: number,
  door: Door,
  paced: boolean,
  now: Date = new Date()
): Promise<Held | null> {
  const held = { ...periodOf(now), usd };
  const own = dayKey(door, held.day);
  const month = askAiMonthSpendKey(held.month);
  const results = await redis
    .multi()
    .incrbyfloat(own, usd)
    .expire(own, SPEND_TTL_SECONDS)
    .incrbyfloat(month, usd)
    .expire(month, MONTH_TTL_SECONDS)
    .get(dayKey(otherDoor(door), held.day))
    .exec();
  if (results === null) return null;
  const ownTotal = Number(results[0]?.[1]);
  const monthTotal = Number(results[2]?.[1]);
  const before = {
    door: ownTotal - usd,
    both: ownTotal - usd + amount(results[4]?.[1]),
    month: monthTotal - usd,
  };
  if (Number.isFinite(ownTotal) && Number.isFinite(monthTotal)) {
    if (!overCap(before, door, paced, now)) return held;
  }
  await releaseAskSpend(redis, held, door).catch(logSpendError);
  return null;
}

export async function addAskSpend(
  redis: Redis,
  usd: number,
  door: Door,
  period: Period = periodOf(new Date())
): Promise<void> {
  if (!(usd > 0)) return;
  const own = dayKey(door, period.day);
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

export async function releaseAskSpend(redis: Redis, held: Held, door: Door): Promise<void> {
  written(
    await redis
      .multi()
      .incrbyfloat(dayKey(door, held.day), -held.usd)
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
