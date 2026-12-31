import { createHash } from 'crypto';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { FREE, economy } from '../credits/economy.js';
import { capFromEnv, countToday } from '../dailyCount.js';
import { getClientIP, getRedis } from '../rateLimit.js';
import { appAskPersonKey } from '../redisKeys.js';
import { readOptionalSession } from '../session.js';
import { doorAccess, isStaff, staffAccount } from './access.js';
import { addressGroup } from './address.js';
import { allowanceCovers, readAccount, supporterField } from './allowance.js';
import type { AllowancePayer, SupporterField } from './allowance.js';
import { paidRestsOnce } from './budget.js';
import { quickShare } from './levels.js';
import type { FreeLevel, Level, TakeStepUp, TurnLevel } from './levels.js';
import { creditStatus } from './paid.js';
import type { Paid, Payer } from './paid.js';
import { poolRests } from './spare.js';
import { backAt, spendDay } from './spend.js';
import type { Door } from './tools.js';

export const DEFAULT_DAILY_QUESTIONS = 15;

/** The questions that one person can ask at the app door in a UTC day. */
export function dailyQuestions(): number {
  const usual = economy() === 'v2' ? FREE.standardADay : DEFAULT_DAILY_QUESTIONS;
  return Math.floor(capFromEnv(process.env.APP_ASSISTANT_DAILY_QUESTIONS, usual)) || usual;
}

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
): { error: string; code: string; backAt: string; limit?: number } {
  return code === 'RESTING'
    ? { error: "Ask AI used today's share of its monthly budget", code, backAt: backAt() }
    : { error: 'Too many questions today', code, backAt: backAt(), limit };
}

/**
 * Names the asker's pass in a refusal or a status. The refill can cover a
 * question on Standard before the new day, and the panel rests until `backAt`.
 */
export function withPass(
  rest: Record<string, unknown> & { readonly backAt: string },
  pass: SupporterField
): Record<string, unknown> {
  const allowance = pass.supporter?.allowance;
  const refill = allowance?.left === 0 ? allowance.moreAt : undefined;
  const backAt = refill !== undefined && refill < rest.backAt ? refill : rest.backAt;
  return { ...rest, ...pass, backAt };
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

/** Names one asker in the key of a count. */
export function personTag(count: string, who: string): string {
  // Salted, because the IPv4 addresses are few enough to hash them all.
  const salted = `${process.env.TOKEN_SALT ?? ''}:${count}:${who}`;
  return createHash('sha256').update(salted).digest('hex').slice(0, 16);
}

function dayCount(who: string, limit: number, kind: QuestionKind): DayCount {
  const person = personTag(COUNT_NAMES[kind], who);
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

interface DayLeft {
  readonly left: number;
  /** An account still has some, but its address has none. */
  readonly network: boolean;
}

/** The free questions that the asker still has today. A read only. Null: no limit, or no count to read. */
async function dayLeft(req: VercelRequest, kind: FreeLevel): Promise<DayLeft | null> {
  const redis = getRedis();
  const counts = redis && (await dayCounts(req, kind));
  if (!redis || !counts) return null;
  const day = spendDay();
  const each = await Promise.all(
    counts.map(async ({ key, limit }) => {
      const used = Number(await redis.get(key(day)).catch(() => Number.NaN));
      return Number.isFinite(used) ? Math.max(0, limit - used) : limit;
    })
  );
  const left = Math.min(...each);
  // The first count is the asker's own.
  return { left, network: left === 0 && (each[0] ?? 0) > 0 };
}

/** The free questions of a day on both levels, as the panel counts them down. */
export interface FreeLeft {
  readonly standard: number;
  readonly quick: number;
  /** When each level has all of its questions again. */
  readonly until: string;
  /** Standard has none because of the address, and not because of the account. */
  readonly network?: true;
}

/** Null for a staff account, which has no limit, and while Quick is off: the panel then has no levels. */
export async function freeLeft(req: VercelRequest): Promise<FreeLeft | null> {
  if (quickShare() === null) return null;
  const [standard, quick] = await Promise.all([dayLeft(req, 'standard'), dayLeft(req, 'quick')]);
  if (standard === null || quick === null) return null;
  return {
    standard: standard.left,
    quick: quick.left,
    until: backAt(),
    ...(standard.network ? { network: true } : {}),
  };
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

function freeLevels({ wanted, stepUp }: LevelAsk, supporter: boolean): FreeLevel[] {
  if (wanted === 'deep') {
    if (!supporter) return [];
    return quickShare() === null ? ['standard'] : ['standard', 'quick'];
  }
  if (stepUp) return [wanted];
  return [wanted, wanted === 'quick' ? 'standard' : 'quick'];
}

/**
 * The levels with free money for a question, the wanted one first. The other
 * one answers when the wanted one is used up, but not for a step up: the reader
 * has the answer of Quick already. Deep has no free money, so a Supporter whose
 * allowance does not cover it goes on with the free levels.
 */
export async function openLevels(
  door: Door,
  asked: LevelAsk | null,
  paced: boolean,
  supporter = false
): Promise<FreeLevel[]> {
  if (asked === null) return (await poolRests(door, paced)) ? [] : ['standard'];
  const levels = freeLevels(asked, supporter);
  const rest = await Promise.all(
    levels.map((level) => poolRests(level === 'quick' ? 'quick' : 'app', paced))
  );
  return levels.filter((_, index) => !rest[index]);
}

export interface Admitted {
  /** Absent for a question that Standard alone answers. */
  readonly level?: TurnLevel;
  /** Absent for a question that credits or an allowance pays for, which ends its own payment. */
  readonly giveBack?: () => Promise<void>;
  readonly paid?: Paid;
}

/**
 * Counts the question on the level that the reader wants, while they have a
 * free one there. A step up that they asked for uses a question on Standard
 * once its own free ones are gone. Then the allowance of a Supporter pays, and
 * then their credits, if they agreed to that. Only then the other level
 * answers, for free or from the allowance. Null: none of these can.
 *
 * Deep is never free: the allowance or the credits pay for it. With neither,
 * the question of a Supporter goes on Standard or Quick in the same order, and
 * its level says so.
 */
export async function admit(
  req: VercelRequest,
  asked: LevelAsk | null,
  levels: readonly FreeLevel[],
  payer: Payer | null = null,
  allowance: AllowancePayer | null = null
): Promise<Admitted | null> {
  const wanted = asked?.wanted ?? 'standard';
  const onLevel = (on: Level, paying?: 'standard' | 'deep'): Pick<Admitted, 'level'> => {
    if (asked === null) return {};
    // Only a short allowance is a reason to name: the paid money can rest too.
    if (wanted === 'deep' && on !== 'deep' && allowance?.short('deep')) {
      const until = allowance.coversAt('deep', paying);
      return {
        level: { on, lowered: { from: 'deep', ...(until === undefined ? {} : { until }) } },
      };
    }
    // With Quick off, only the note above gives a lower answer a level: the turn then runs with no Quick.
    if (on !== 'deep' && quickShare() === null) return {};
    return { level: asked.stepUp ? { on, stepUp: 'asked' } : { on } };
  };
  const covered = async (on: 'standard' | 'deep'): Promise<Admitted | null> => {
    const paid = (await allowance?.take(on)) ?? null;
    return paid && { ...onLevel(on, on), paid };
  };
  const free = async (open: readonly FreeLevel[]): Promise<Admitted | null> => {
    for (const on of open) {
      const giveBack =
        (asked?.stepUp ? await takeQuestion(req, 'stepUp') : null) ?? (await takeQuestion(req, on));
      if (giveBack !== null) return { ...onLevel(on), giveBack };
    }
    return null;
  };
  const credits = async (): Promise<Admitted | null> => {
    const paid = (await payer?.take()) ?? null;
    return paid && { ...onLevel(wanted), paid };
  };
  const only = (on: FreeLevel): FreeLevel[] => levels.filter((level) => level === on);
  if (wanted === 'deep') {
    return (
      (await covered('deep')) ??
      (await credits()) ??
      (await free(only('standard'))) ??
      (await covered('standard')) ??
      free(only('quick'))
    );
  }
  return (
    (await free(only(wanted))) ??
    (wanted === 'standard' ? await covered('standard') : null) ??
    (await credits()) ??
    (await free(levels.filter((level) => level !== wanted))) ??
    (wanted === 'quick' ? covered('standard') : null)
  );
}

/** The questions that the asker had today, when no level has room for one more. */
export const questionsADay = (asked: LevelAsk | null): number =>
  dailyQuestions() +
  (asked === null || asked.stepUp || quickShare() === null ? 0 : quickQuestions());

/** For a panel with levels. The other fields tell of Standard, as a panel without levels reads them. */
async function quickStatus(
  left: FreeLeft | null,
  paced: boolean
): Promise<{ quick?: Record<string, unknown> }> {
  const share = quickShare();
  if (share === null) return {};
  return {
    quick: {
      share,
      open: left?.quick !== 0 && !(await poolRests('quick', paced)),
      standardADay: dailyQuestions(),
      quickADay: quickQuestions(),
      ...(left === null ? {} : { left }),
    },
  };
}

/** What the status request answers: whether the door is open, and whether it takes a question now. */
export async function askStatus(door: Door, req: VercelRequest): Promise<Record<string, unknown>> {
  if ((await doorAccess(door, req)) === 'closed') return { enabled: false, resting: false };
  const paced = !(await staffAccount(req));
  if (door !== 'app') {
    return (await poolRests(door, paced))
      ? { enabled: true, resting: true, backAt: backAt() }
      : { enabled: true, resting: false };
  }
  const account = readAccount(req);
  const rests = paidRestsOnce();
  const [left, pass, credits, covered] = await Promise.all([
    freeLeft(req),
    supporterField(req, 'standard', { account }),
    creditStatus(req, paced, rests),
    allowanceCovers(req, account, rests),
  ]);
  const more = { ...(await quickStatus(left, paced)), ...credits, ...pass };
  // The allowance pays, so neither the free money nor the asker's day can rest the panel.
  if (covered) return { enabled: true, resting: false, ...more };
  if (await poolRests(door, paced)) {
    return withPass({ enabled: true, resting: true, backAt: backAt(), ...more }, pass);
  }
  if ((left?.standard ?? (await dayLeft(req, 'standard'))?.left) === 0) {
    const limit = dailyQuestions() + (left?.quick === 0 ? quickQuestions() : 0);
    return withPass(
      { enabled: true, resting: false, limited: true, limit, backAt: backAt(), ...more },
      pass
    );
  }
  return { enabled: true, resting: false, ...more };
}
