import { createHash } from 'crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { capFromEnv, countToday } from '../dailyCount.js';
import { getClientIP, getRedis } from '../rateLimit.js';
import { appAskPersonKey } from '../redisKeys.js';
import { readOptionalSession } from '../session.js';
import { doorAccess, isStaff, staffAccount } from './access.js';
import { resting } from './budget.js';
import { backAt, spendDay } from './spend.js';
import type { Door } from './tools.js';

export const DEFAULT_DAILY_QUESTIONS = 15;

/** The questions that one person can ask at the app door in a UTC day. */
export const dailyQuestions = (): number =>
  Math.floor(capFromEnv(process.env.APP_ASSISTANT_DAILY_QUESTIONS, DEFAULT_DAILY_QUESTIONS)) ||
  DEFAULT_DAILY_QUESTIONS;

/** The body of a 429 that lasts until `backAt`: the door's budget, or one person's day. */
export function restBody(code: 'RESTING' | 'DAILY_LIMIT'): Record<string, unknown> {
  return code === 'RESTING'
    ? { error: "Ask AI used today's share of its monthly budget", code, backAt: backAt() }
    : { error: 'Too many questions today', code, backAt: backAt(), limit: dailyQuestions() };
}

/** Answers 429 until `backAt`: the door rests, or the asker's day is full. */
export const rests = (
  res: VercelResponse,
  code: 'RESTING' | 'DAILY_LIMIT' = 'RESTING'
): VercelResponse => res.status(429).json(restBody(code));

/**
 * The accounts that one address can give a full day each. Past it, a new
 * account on that address is not a new maker's day.
 */
export const ADDRESS_ACCOUNTS = 4;

/**
 * What an asker's address counts as. A home holds a whole IPv6 /64, and its
 * devices change their addresses in it, so the /64 is the address.
 */
export function addressGroup(ip: string): string {
  const mapped = /(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (mapped?.[1]) return mapped[1];
  if (!ip.includes(':')) return ip;
  const [head = '', tail = ''] = ip.toLowerCase().split('::');
  const first = head === '' ? [] : head.split(':');
  const last = tail === '' ? [] : tail.split(':');
  const zeros = ip.includes('::') ? Math.max(0, 8 - first.length - last.length) : 0;
  const groups = [...first, ...Array.from({ length: zeros }, () => '0'), ...last];
  const prefix = groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, ''));
  return `${prefix.join(':')}::/64`;
}

interface DayCount {
  readonly key: (day: string) => string;
  readonly limit: number;
}

const LABEL = 'App ask person';

function dayCount(who: string, limit: number): DayCount {
  // Salted, because the IPv4 addresses are few enough to hash them all.
  const salted = `${process.env.TOKEN_SALT ?? ''}:appAsk:${who}`;
  const person = createHash('sha256').update(salted).digest('hex').slice(0, 16);
  return { key: (day) => appAskPersonKey(day, person), limit };
}

/**
 * The counts that a question enters. Each question enters the count of its
 * address. An account adds its own day and raises the limit of the address,
 * so a shared address serves some accounts, and a new account is no way
 * around the limit. Null for a staff account, which has no limit.
 */
async function dayCounts(req: VercelRequest): Promise<readonly DayCount[] | null> {
  const session = await readOptionalSession(req);
  if (session && isStaff(session.userId)) return null;
  const limit = dailyQuestions();
  const address = `ip:${addressGroup(getClientIP(req))}`;
  if (!session) return [dayCount(address, limit)];
  return [dayCount(`u:${session.userId}`, limit), dayCount(address, limit * ADDRESS_ACCOUNTS)];
}

// The day is fixed for one question: a give-back after midnight goes to the day that took it.
const change = (counts: readonly DayCount[], uses: number, day: string): Promise<number[]> =>
  Promise.all(counts.map(({ key }) => countToday(() => key(day), LABEL, uses)));

/**
 * Counts one question in the asker's day. Null: the day is full. Else a
 * function that gives the question back, for one that no model call answered.
 */
export async function takeQuestion(req: VercelRequest): Promise<(() => Promise<void>) | null> {
  const counts = await dayCounts(req);
  if (counts === null) return () => Promise.resolve();
  const day = spendDay();
  const giveBack = async (): Promise<void> => {
    await change(counts, -1, day);
  };
  const used = await change(counts, 1, day);
  const kept = counts.filter((_, index) => Number.isFinite(used[index]));
  if (kept.length < counts.length) {
    await change(kept, -1, day);
    // A count that failed is a server fault, and not the asker's limit.
    throw new Error('The question count failed');
  }
  if (counts.every(({ limit }, index) => (used[index] ?? Infinity) <= limit)) return giveBack;
  // A refused question leaves each count as it was, so a question that comes back still fits.
  await giveBack();
  return null;
}

/** The asker's day is full. A read only, for the panel's first status. */
async function dayFull(req: VercelRequest): Promise<boolean> {
  const redis = getRedis();
  if (!redis) return false;
  const counts = await dayCounts(req);
  if (counts === null) return false;
  const day = spendDay();
  const full = await Promise.all(
    counts.map(async ({ key, limit }) => {
      const used = Number(await redis.get(key(day)).catch(() => null));
      return Number.isFinite(used) && used >= limit;
    })
  );
  return full.includes(true);
}

/** What the status request answers: whether the door is open, and whether it takes a question now. */
export async function askStatus(door: Door, req: VercelRequest): Promise<Record<string, unknown>> {
  if ((await doorAccess(door, req)) === 'closed') return { enabled: false, resting: false };
  if (await resting(door, !(await staffAccount(req)))) {
    return { enabled: true, resting: true, backAt: backAt() };
  }
  if (door === 'app' && (await dayFull(req))) {
    return {
      enabled: true,
      resting: false,
      limited: true,
      limit: dailyQuestions(),
      backAt: backAt(),
    };
  }
  return { enabled: true, resting: false };
}
