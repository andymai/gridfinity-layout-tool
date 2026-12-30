import { createHash } from 'crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { capFromEnv, countToday } from '../dailyCount.js';
import { getClientIP, getRedis } from '../rateLimit.js';
import { appAskPersonKey } from '../redisKeys.js';
import { readOptionalSession } from '../session.js';
import { doorAccess, isStaff, staffAccount } from './access.js';
import { resting } from './budget.js';
import { quickShare } from './levels.js';
import type { FreeLevel, Level, TakeStepUp, TurnLevel } from './levels.js';
import { creditStatus } from './paid.js';
import type { Paid, Payer } from './paid.js';
import { backAt, spendDay } from './spend.js';
import type { Door } from './tools.js';

export const DEFAULT_DAILY_QUESTIONS = 15;

/** The questions that one person can ask at the app door in a UTC day. */
export const dailyQuestions = (): number =>
  Math.floor(capFromEnv(process.env.APP_ASSISTANT_DAILY_QUESTIONS, DEFAULT_DAILY_QUESTIONS)) ||
  DEFAULT_DAILY_QUESTIONS;

export const DEFAULT_QUICK_QUESTIONS = 50;

/** The same on Quick, counted apart, so Quick takes nothing from the questions on Standard. */
export const quickQuestions = (): number =>
  Math.floor(
    capFromEnv(process.env.APP_ASSISTANT_QUICK_DAILY_QUESTIONS, DEFAULT_QUICK_QUESTIONS)
  ) || DEFAULT_QUICK_QUESTIONS;

/** The body of a 429 that lasts until `backAt`: the door's budget, or one person's day. */
export function restBody(
  code: 'RESTING' | 'DAILY_LIMIT',
  limit = dailyQuestions()
): Record<string, unknown> {
  return code === 'RESTING'
    ? { error: "Ask AI used today's share of its monthly budget", code, backAt: backAt() }
    : { error: 'Too many questions today', code, backAt: backAt(), limit };
}

/** Answers 429 until `backAt`: the door rests, or the asker's day is full. */
export const rests = (
  res: VercelResponse,
  code: 'RESTING' | 'DAILY_LIMIT' = 'RESTING',
  limit?: number
): VercelResponse => res.status(429).json(restBody(code, limit));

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

/** What a question counts as. A step up is free for the reader, so it has its own count, with the limit of Standard. */
export type QuestionKind = FreeLevel | 'stepUp';

const COUNT_NAMES: Readonly<Record<QuestionKind, string>> = {
  standard: 'appAsk',
  quick: 'appAskQuick',
  stepUp: 'appAskStepUp',
};

function dayCount(who: string, limit: number, kind: QuestionKind): DayCount {
  // Salted, because the IPv4 addresses are few enough to hash them all.
  const salted = `${process.env.TOKEN_SALT ?? ''}:${COUNT_NAMES[kind]}:${who}`;
  const person = createHash('sha256').update(salted).digest('hex').slice(0, 16);
  return { key: (day) => appAskPersonKey(day, person), limit };
}

/**
 * The counts that a question enters. Each question enters the count of its
 * address. An account adds its own day and raises the limit of the address,
 * so a shared address serves some accounts, and a new account is no way
 * around the limit. Null for a staff account, which has no limit.
 */
async function dayCounts(
  req: VercelRequest,
  kind: QuestionKind
): Promise<readonly DayCount[] | null> {
  const session = await readOptionalSession(req);
  if (session && isStaff(session.userId)) return null;
  const limit = kind === 'quick' ? quickQuestions() : dailyQuestions();
  const address = `ip:${addressGroup(getClientIP(req))}`;
  if (!session) return [dayCount(address, limit, kind)];
  return [
    dayCount(`u:${session.userId}`, limit, kind),
    dayCount(address, limit * ADDRESS_ACCOUNTS, kind),
  ];
}

// The day is fixed for one question: a give-back after midnight goes to the day that took it.
const change = (counts: readonly DayCount[], uses: number, day: string): Promise<number[]> =>
  Promise.all(counts.map(({ key }) => countToday(() => key(day), LABEL, uses)));

/**
 * Counts one question in the asker's day. Null: the day is full. Else a
 * function that gives the question back, for one that no model call answered.
 */
export async function takeQuestion(
  req: VercelRequest,
  kind: QuestionKind = 'standard'
): Promise<(() => Promise<void>) | null> {
  const counts = await dayCounts(req, kind);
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

/**
 * Counts a step up that no press of the reader asked for. The browser reports
 * a refused change, so without a count a client could move each question of
 * Quick to Standard. Null also when the count fails: Quick then goes on.
 */
export async function takeStepUp(req: VercelRequest): ReturnType<TakeStepUp> {
  const giveBack = await takeQuestion(req, 'stepUp').catch(() => null);
  return giveBack && (() => giveBack().catch(() => undefined));
}

/** The asker's day is full. A read only, for the panel's first status. */
async function dayFull(req: VercelRequest, kind: FreeLevel = 'standard'): Promise<boolean> {
  const redis = getRedis();
  if (!redis) return false;
  const counts = await dayCounts(req, kind);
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

/** A question from a panel with levels. */
export interface LevelAsk {
  readonly wanted: Level;
  readonly stepUp: boolean;
}

/** Null for a question that Standard alone answers for free: Quick is off, or the panel sent no level. */
export function levelAsk(
  door: Door,
  asked: { readonly level?: Level | undefined; readonly stepUp?: true | undefined }
): LevelAsk | null {
  if (door !== 'app' || asked.level === undefined) return null;
  if (asked.level !== 'deep' && quickShare() === null) return null;
  return { wanted: asked.level, stepUp: asked.stepUp === true && asked.level === 'standard' };
}

/**
 * The levels with free money for a question, the wanted one first. The other
 * one answers when the wanted one is used up, but not for a step up: the reader
 * has the answer of Quick already. Deep has no free money.
 */
export async function openLevels(
  door: Door,
  asked: LevelAsk | null,
  paced: boolean
): Promise<FreeLevel[]> {
  if (asked === null) return (await resting(door, paced)) ? [] : ['standard'];
  if (asked.wanted === 'deep') return [];
  const other: FreeLevel = asked.wanted === 'quick' ? 'standard' : 'quick';
  const levels = asked.stepUp ? [asked.wanted] : [asked.wanted, other];
  const rest = await Promise.all(
    levels.map((level) => resting(level === 'quick' ? 'quick' : 'app', paced))
  );
  return levels.filter((_, index) => !rest[index]);
}

export interface Admitted {
  /** Absent for a question that Standard alone answers. */
  readonly level?: TurnLevel;
  /** Absent for a question that credits pay for, which ends its own payment. */
  readonly giveBack?: () => Promise<void>;
  readonly paid?: Paid;
}

/**
 * Counts the question on the level that the reader wants, while they have a
 * free one there. A step up that they asked for uses a question on Standard
 * once its own free ones are gone. Then their credits pay, if they agreed to
 * that. Only then the other level answers. Null: none of these can.
 */
export async function admit(
  req: VercelRequest,
  asked: LevelAsk | null,
  levels: readonly FreeLevel[],
  payer: Payer | null = null
): Promise<Admitted | null> {
  const wanted = asked?.wanted ?? 'standard';
  const onLevel = (on: Level): Pick<Admitted, 'level'> => {
    if (asked === null) return {};
    return { level: asked.stepUp ? { on, stepUp: 'asked' } : { on } };
  };
  const free = async (open: readonly FreeLevel[]): Promise<Admitted | null> => {
    for (const on of open) {
      const giveBack =
        (asked?.stepUp ? await takeQuestion(req, 'stepUp') : null) ?? (await takeQuestion(req, on));
      if (giveBack !== null) return { ...onLevel(on), giveBack };
    }
    return null;
  };
  const first = await free(levels.filter((level) => level === wanted));
  if (first !== null) return first;
  const paid = (await payer?.take()) ?? null;
  if (paid !== null) return { ...onLevel(wanted), paid };
  return free(levels.filter((level) => level !== wanted));
}

/** The questions that the asker had today, when no level has room for one more. */
export const questionsADay = (asked: LevelAsk | null): number =>
  dailyQuestions() + (asked === null || asked.stepUp ? 0 : quickQuestions());

/** For a panel with levels. The other fields tell of Standard, as a panel without levels reads them. */
async function quickStatus(
  req: VercelRequest,
  paced: boolean
): Promise<{ quick?: { share: number; open: boolean; standardADay: number } }> {
  const share = quickShare();
  if (share === null) return {};
  const full = (await resting('quick', paced)) || (await dayFull(req, 'quick'));
  return { quick: { share, open: !full, standardADay: dailyQuestions() } };
}

/** What the status request answers: whether the door is open, and whether it takes a question now. */
export async function askStatus(door: Door, req: VercelRequest): Promise<Record<string, unknown>> {
  if ((await doorAccess(door, req)) === 'closed') return { enabled: false, resting: false };
  const paced = !(await staffAccount(req));
  const more =
    door === 'app'
      ? { ...(await quickStatus(req, paced)), ...(await creditStatus(req, paced)) }
      : {};
  if (await resting(door, paced)) {
    return { enabled: true, resting: true, backAt: backAt(), ...more };
  }
  if (door === 'app' && (await dayFull(req))) {
    return {
      enabled: true,
      resting: false,
      limited: true,
      limit: dailyQuestions(),
      backAt: backAt(),
      ...more,
    };
  }
  return { enabled: true, resting: false, ...more };
}
