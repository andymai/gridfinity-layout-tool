import { randomUUID } from 'crypto';
import type { VercelRequest } from '@vercel/node';
import type { Redis } from 'ioredis';
import {
  HOLD_MS,
  beginTrial,
  endTrial,
  giveBackAnswer,
  hasTrial,
  holdCredits,
  readCredits,
  settleCredits,
  waitCredits,
} from '../credits/ledger.js';
import type { FreeEnds } from '../credits/ledger.js';
import { CREDIT_PRICES, CREDITS_BACK_A_MONTH } from '../agent/index.js';
import { creditsConfigured, onSale } from '../credits/stripe.js';
import { countToday } from '../dailyCount.js';
import { logger } from '../logger.js';
import { getClientIP, getRedis } from '../rateLimit.js';
import {
  askAiCreditsBackKey,
  askAiDeepTrialsKey,
  askAiPaidCondenseKey,
  askAiPaidDropsKey,
} from '../redisKeys.js';
import { readOptionalSession } from '../session.js';
import type { AgentResult, RoundBudget } from './agent.js';
import { allowancePayer } from './allowance.js';
import { paidRests, roundBudget } from './budget.js';
import { addressTag, payerTag } from './keys.js';
import type { Level } from './levels.js';
import { PENDING_TTL_MS } from './pending.js';
import { poolRests } from './spare.js';
import type { Door } from './tools.js';

const PRICES: Readonly<Partial<Record<Level, number>>> = CREDIT_PRICES;

/**
 * The questions of an account in a day that the reader can end before their
 * answer for free. Each one costs the shared money of the day, so without a
 * limit one account could use it up for all buyers.
 */
const FREE_DROPS_A_DAY = 3;

/**
 * The free questions on Deep in a day, all accounts together. They use the
 * money of the free questions, and each one costs as much as several of those.
 */
const DEEP_TRIALS_A_DAY = 10;

/** The same for one address, so that nobody uses up the day with new accounts or with questions that they stop. */
const DEEP_TRIALS_AN_ADDRESS = 3;

/** The chats of an account in a day that the shared money condenses, which uses no credit. */
const PAID_CONDENSES_A_DAY = 5;

/**
 * How a paid request ended. `failed`: by the server, so its credits go back.
 * `dropped`: without an answer, for a reason that the reader can cause.
 * `waits`: used, but a failure of the turn's next request gives them back.
 */
export type PaidEnd = 'used' | 'waits' | 'failed' | 'dropped';

/** What the envelope of a paid turn holds. */
export interface PaidTurn {
  /** The hold in the ledger, and the trace of the question. */
  readonly id: string;
  /** 0: the free question on Deep of the account, or a call that an allowance pays for. */
  readonly credits: number;
  readonly by: string;
  /** The allowance of a Supporter pays. */
  readonly allowance?: true | undefined;
}

/** Whether the paid budget is the money of a turn. The free question on Deep has the free money. */
export const paidMoney = (turn: PaidTurn | undefined): boolean =>
  turn !== undefined && (turn.credits > 0 || turn.allowance === true);

/** A call that credits or an allowance pays for, or the free question on Deep. */
export interface Paid extends PaidTurn {
  /** Makes each charge of a budget come out of the allowance too. Only for one that pays. */
  readonly meter?: (budget: RoundBudget) => RoundBudget;
  /** Ends the payment, and gives the credits that it used. */
  readonly settle: (end: PaidEnd) => Promise<number>;
}

/** The reasons to stop that leave an answer. Others, such as a refusal, can leave text that is none. */
const ANSWERED = new Set<string | null>(['end_turn', 'max_tokens']);

/**
 * How a request ended for its payment. A turn that goes on has shown what the
 * credits paid for, such as a proposed change, so from then on only the server
 * can make it free.
 */
export function paidEnd(
  result: Pick<AgentResult, 'answer' | 'level' | 'pending' | 'stopReason'> | null,
  seen: {
    readonly resumed: boolean;
    readonly stopped: boolean;
    readonly wrote: boolean;
    /** The daily cap ended it. */
    readonly rested: boolean;
    /** The model API refused what the request holds. */
    readonly refused: boolean;
  }
): PaidEnd {
  const refused = seen.resumed && seen.refused;
  if (result === null && !seen.stopped && !refused) return 'failed';
  if (seen.rested || result?.level?.on === 'quick') return 'failed';
  if (result !== null && result.pending !== null) return 'waits';
  const answered =
    result === null ? seen.wrote : ANSWERED.has(result.stopReason) && result.answer.trim() !== '';
  return answered || seen.resumed ? 'used' : 'dropped';
}

const utcDay = (): string => new Date().toISOString().slice(0, 10);

const freeDrops = (by: string): FreeEnds => ({
  key: askAiPaidDropsKey(by, utcDay()),
  limit: FREE_DROPS_A_DAY,
});

const paymentOf = (redis: Redis, userId: string, turn: PaidTurn): Paid => ({
  ...turn,
  async settle(end) {
    if (end === 'waits') {
      // The next request can start as late as the envelope ends, and then it runs.
      await waitCredits(redis, userId, turn.id, Date.now() + PENDING_TTL_MS + HOLD_MS);
      return turn.credits;
    }
    const used = end === 'failed' ? 0 : turn.credits;
    const free = end === 'dropped' ? freeDrops(turn.by) : undefined;
    return settleCredits(redis, userId, turn.id, used, free);
  },
});

interface TrialCount {
  readonly key: (day: string) => string;
  readonly limit: number;
}

/** The daily counts that a free question enters. Null: nothing can name its address. */
function trialCounts(req: VercelRequest): readonly TrialCount[] | null {
  const address = addressTag(getClientIP(req));
  if (address === null) return null;
  return [
    { key: (day) => askAiDeepTrialsKey(day, address), limit: DEEP_TRIALS_AN_ADDRESS },
    { key: (day) => askAiDeepTrialsKey(day), limit: DEEP_TRIALS_A_DAY },
  ];
}

const countTrial = (counts: readonly TrialCount[], uses: number, day: string): Promise<number[]> =>
  Promise.all(counts.map(({ key }) => countToday(() => key(day), 'Free questions on Deep', uses)));

function trialOf(
  redis: Redis,
  userId: string,
  turn: PaidTurn,
  counts: readonly TrialCount[]
): Paid {
  const day = utcDay();
  return {
    ...turn,
    async settle(end) {
      const used = end === 'used' || end === 'waits';
      const free = end === 'dropped' ? freeDrops(turn.by) : undefined;
      const back = await endTrial(redis, userId, turn.id, used, free);
      if (back && end === 'failed') await countTrial(counts, -1, day);
      return 0;
    },
  };
}

/** Whether this account, or a reader who signs in, can ask on Deep for free now. */
async function trialOpen(
  redis: Redis,
  counts: readonly TrialCount[] | null,
  userId: string | null,
  paced: boolean
): Promise<boolean> {
  if (counts === null || !onSale(userId)) return false;
  const day = utcDay();
  const [rests, used, unused] = await Promise.all([
    poolRests('app', paced),
    Promise.all(counts.map(({ key }) => redis.get(key(day)))),
    userId === null || hasTrial(redis, userId),
  ]);
  return !rests && unused && counts.every(({ limit }, index) => Number(used[index] ?? 0) < limit);
}

/** The account goes first, so that its parallel requests use one place of the day. */
async function takeTrial(
  redis: Redis,
  counts: readonly TrialCount[],
  userId: string,
  turn: PaidTurn
): Promise<Paid | null> {
  if (!(await beginTrial(redis, userId, turn.id))) return null;
  const trial = trialOf(redis, userId, turn, counts);
  const used = await countTrial(counts, 1, utcDay());
  if (counts.every(({ limit }, index) => (used[index] ?? Infinity) <= limit)) return trial;
  await trial.settle('failed');
  return null;
}

export interface Payer {
  /** Null: the account has too few credits. */
  readonly take: () => Promise<Paid | null>;
}

/**
 * Who pays for a question. Null when the reader did not agree to its price, or
 * did not sign in: the panel shows the price before it sends `credits`. The
 * free question on Deep goes first, also when the reader agreed to pay.
 */
export async function payerOf(
  req: VercelRequest,
  door: Door,
  asked: { readonly level?: Level | undefined; readonly credits?: number | undefined },
  paced: boolean
): Promise<Payer | 'resting' | null> {
  const level = asked.level ?? 'standard';
  const credits = PRICES[level];
  if (door !== 'app' || credits === undefined) return null;
  const agreed = (asked.credits ?? 0) >= credits;
  if (!agreed && level !== 'deep') return null;
  const session = await readOptionalSession(req);
  const redis = getRedis();
  if (session === null || redis === null) return null;
  const { userId } = session;
  const by = payerTag(userId);
  if (by === null) return null;
  const counts = level === 'deep' ? trialCounts(req) : null;
  const trial = (await trialOpen(redis, counts, userId, paced)) ? counts : null;
  if (trial === null && !agreed) return null;
  if (trial === null && (await paidRests(redis))) return 'resting';
  return {
    async take() {
      const id = randomUUID();
      const free = trial && (await takeTrial(redis, trial, userId, { id, credits: 0, by }));
      if (free) return free;
      if (!agreed) return null;
      const held = await holdCredits(redis, userId, { id, credits });
      return held ? paymentOf(redis, userId, { id, credits, by }) : null;
    },
  };
}

/**
 * The payment of a turn that waited for the reader's browser. Its credits were
 * used when it began to wait, or a reader could take the change that it
 * proposes and never come back. So a failure gives them back here, to the
 * account that paid.
 */
export async function resumedPayment(req: VercelRequest, turn: PaidTurn): Promise<Paid> {
  const session = await readOptionalSession(req);
  const redis = getRedis();
  if (session === null || redis === null || payerTag(session.userId) !== turn.by) {
    return { ...turn, settle: () => Promise.resolve(turn.credits) };
  }
  return turn.credits === 0
    ? trialOf(redis, session.userId, turn, trialCounts(req) ?? [])
    : paymentOf(redis, session.userId, turn);
}

/**
 * Gives back the credits of an answer that its reader marked as bad. 0: the
 * account had all of its month. Null: this account has none to get back for it.
 */
export async function creditsForBadAnswer(
  req: VercelRequest,
  traceId: string
): Promise<number | null> {
  const redis = getRedis();
  const session = redis !== null && creditsConfigured() ? await readOptionalSession(req) : null;
  const by = session && payerTag(session.userId);
  if (redis === null || session === null || by === null) return null;
  const key = askAiCreditsBackKey(by, new Date().toISOString().slice(0, 7));
  return giveBackAnswer(redis, session.userId, traceId, { key, limit: CREDITS_BACK_A_MONTH });
}

interface CondensePayment {
  readonly budget: RoundBudget;
  /** Once, when the summary ended. */
  readonly settle: () => Promise<void>;
}

/**
 * An account with credits or an allowance can still condense its chat when the
 * free money is used up. The result counts one chat and gives its budget, or
 * null when the account had all of its day or the allowance does not cover it.
 * Null: this account cannot.
 */
export async function condensePayer(
  req: VercelRequest,
  door: Door,
  paced: boolean
): Promise<(() => Promise<CondensePayment | null>) | null> {
  const session = door === 'app' && creditsConfigured() ? await readOptionalSession(req) : null;
  const redis = getRedis();
  if (session === null || redis === null || (await paidRests(redis))) return null;
  const by = payerTag(session.userId);
  if (by === null) return null;
  const allowance = await allowancePayer(req);
  const credits = await readCredits(redis, session.userId);
  if (allowance === null && credits === 0) return null;
  return async () => {
    const own = (await allowance?.take('standard')) ?? null;
    if (own === null && credits === 0) return null;
    const settle = async () => {
      await own?.settle('used').catch((caught: unknown) => {
        logger.error('Condense settle failed', { error: String(caught) });
      });
    };
    const chats = await countToday((day) => askAiPaidCondenseKey(by, day), 'Paid condenses');
    if (chats > PAID_CONDENSES_A_DAY) {
      await settle();
      return null;
    }
    const budget = roundBudget('paid', paced);
    return { budget: own?.meter?.(budget) ?? budget, settle };
  };
}

/** For the panel: the sale, and what the account has. Absent for a reader whom credits do not concern. */
export async function creditStatus(
  req: VercelRequest,
  paced: boolean,
  rests = paidRests
): Promise<{
  credits?: { onSale: boolean; left: number; open: boolean; trial?: 'now' | 'signIn' };
}> {
  const redis = getRedis();
  if (redis === null || !creditsConfigured()) return {};
  const session = await readOptionalSession(req);
  const sale = onSale(session?.userId ?? null);
  const left = session === null ? 0 : await readCredits(redis, session.userId);
  if (!sale && left === 0) return {};
  const [resting, trial] = await Promise.all([
    rests(redis),
    trialOpen(redis, trialCounts(req), session?.userId ?? null, paced),
  ]);
  const free = trial ? { trial: session === null ? ('signIn' as const) : ('now' as const) } : {};
  return { credits: { onSale: sale, left, open: !resting, ...free } };
}
