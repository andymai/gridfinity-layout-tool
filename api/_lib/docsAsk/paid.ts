import { randomUUID } from 'crypto';
import type { VercelRequest } from '@vercel/node';
import type { Redis } from 'ioredis';
import {
  HOLD_MS,
  answerCredits,
  giveBackAnswer,
  holdCredits,
  readCredits,
  settleCredits,
  waitCredits,
} from '../credits/ledger.js';
import type { FreeEnds } from '../credits/ledger.js';
import { CREDIT_PRICES, CREDITS_BACK_A_MONTH } from '../agent/index.js';
import { creditsConfigured, onSale } from '../credits/stripe.js';
import { countToday } from '../dailyCount.js';
import { getRedis } from '../rateLimit.js';
import { askAiCreditsBackKey, askAiPaidCondenseKey, askAiPaidDropsKey } from '../redisKeys.js';
import { readOptionalSession } from '../session.js';
import type { AgentResult } from './agent.js';
import { paidRests } from './budget.js';
import { payerTag } from './keys.js';
import type { Level } from './levels.js';
import { PENDING_TTL_MS } from './pending.js';
import type { Door } from './tools.js';

const PRICES: Readonly<Partial<Record<Level, number>>> = CREDIT_PRICES;

/**
 * The questions of an account in a day that the reader can end before their
 * answer for free. Each one costs the shared money of the day, so without a
 * limit one account could use it up for all buyers.
 */
const FREE_DROPS_A_DAY = 3;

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
  readonly credits: number;
  readonly by: string;
}

/** A question that credits pay for. */
export interface Paid extends PaidTurn {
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

const freeDrops = (by: string): FreeEnds => ({
  key: askAiPaidDropsKey(by, new Date().toISOString().slice(0, 10)),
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
    if (end === 'used') return answerCredits(redis, userId, turn.id);
    const used = end === 'failed' ? 0 : turn.credits;
    const free = end === 'dropped' ? freeDrops(turn.by) : undefined;
    return settleCredits(redis, userId, turn.id, used, free);
  },
});

export interface Payer {
  /** Null: the account has too few credits. */
  readonly take: () => Promise<Paid | null>;
}

/**
 * Who pays for a question. Null when the reader did not agree to its price, or
 * did not sign in: the panel shows the price before it sends `credits`.
 */
export async function payerOf(
  req: VercelRequest,
  door: Door,
  asked: { readonly level?: Level | undefined; readonly credits?: number | undefined }
): Promise<Payer | 'resting' | null> {
  const credits = PRICES[asked.level ?? 'standard'];
  if (door !== 'app' || credits === undefined || (asked.credits ?? 0) < credits) return null;
  const session = await readOptionalSession(req);
  const redis = getRedis();
  if (session === null || redis === null) return null;
  if (await paidRests(redis)) return 'resting';
  const { userId } = session;
  const by = payerTag(userId);
  if (by === null) return null;
  return {
    async take() {
      const id = randomUUID();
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
  return session !== null && redis !== null && payerTag(session.userId) === turn.by
    ? paymentOf(redis, session.userId, turn)
    : { ...turn, settle: () => Promise.resolve(turn.credits) };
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

/**
 * An account with credits can still condense its chat when the free money is
 * used up. The result counts one chat, and is false when the account had all of
 * its day. Null: this account cannot.
 */
export async function condensePayer(
  req: VercelRequest,
  door: Door
): Promise<(() => Promise<boolean>) | null> {
  const session = door === 'app' && creditsConfigured() ? await readOptionalSession(req) : null;
  const redis = getRedis();
  if (session === null || redis === null || (await paidRests(redis))) return null;
  const by = payerTag(session.userId);
  if (by === null || (await readCredits(redis, session.userId)) === 0) return null;
  return async () =>
    (await countToday((day) => askAiPaidCondenseKey(by, day), 'Paid condenses')) <=
    PAID_CONDENSES_A_DAY;
}

/** For the panel: the sale, and what the account has. Absent for a reader whom credits do not concern. */
export async function creditStatus(req: VercelRequest): Promise<{
  credits?: { onSale: boolean; left: number; open: boolean };
}> {
  const redis = getRedis();
  if (redis === null || !creditsConfigured()) return {};
  const session = await readOptionalSession(req);
  const sale = onSale(session?.userId ?? null);
  const left = session === null ? 0 : await readCredits(redis, session.userId);
  if (!sale && left === 0) return {};
  return { credits: { onSale: sale, left, open: !(await paidRests(redis)) } };
}
