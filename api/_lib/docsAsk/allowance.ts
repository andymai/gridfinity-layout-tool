import { randomUUID } from 'crypto';
import { waitUntil } from '@vercel/functions';
import type { VercelRequest } from '@vercel/node';
import type { Redis } from 'ioredis';
import { ALLOWANCE_NOTICE_PERCENT } from '../agent/index.js';
import type { SupporterStatus } from '../agent/index.js';
import {
  ALLOWANCE,
  DAY_MS,
  MICRO_USD_PER_USD,
  USE_MICRO_USD,
  economy,
} from '../credits/economy.js';
import { landKofiRewards, supporterTime } from '../credits/supporterTime.js';
import type { AllowanceUse } from '../credits/economy.js';
import { addAllowance, takeAllowance, spendAllowance, supporterOf } from '../credits/ledger.js';
import type { Supporter } from '../credits/ledger.js';
import { passSaleNow } from '../credits/stripe.js';
import { logger } from '../logger.js';
import { getRedis } from '../rateLimit.js';
import { readOptionalSession } from '../session.js';
import type { SessionRecord } from '../session.js';
import { paidRests } from './budget.js';
import { payerTag } from './keys.js';
import type { Paid, PaidTurn } from './paid.js';

interface Account {
  readonly redis: Redis;
  readonly userId: string;
  readonly supporter: Supporter;
}

const landed = new WeakMap<VercelRequest, Promise<void>>();

/**
 * A giver can sign in before the gift, so each request looks one time for a
 * reward that waits, before anything reads the time or pays from it.
 */
function landWaiting(req: VercelRequest, redis: Redis, userId: string): Promise<void> {
  const known = landed.get(req);
  if (known) return known;
  const landing = landKofiRewards(redis, userId);
  landed.set(req, landing);
  return landing;
}

async function supporterAccount(
  req: VercelRequest,
  asker?: SessionRecord | null
): Promise<Account | null> {
  const redis = economy() === 'v2' ? getRedis() : null;
  const session = redis && (asker === undefined ? await readOptionalSession(req) : asker);
  if (redis === null || session === null) return null;
  await landWaiting(req, redis, session.userId);
  const supporter = await supporterOf(redis, session.userId);
  return supporter && { redis, userId: session.userId, supporter };
}

/**
 * Takes each charge of a budget from the allowance too, so a call that failed
 * or that its reader stopped costs both the same. `held` of it is taken already.
 */
function meterOf(
  redis: Redis,
  userId: string,
  held: { microUsd: number }
): NonNullable<Paid['meter']> {
  return (budget) => ({
    ...budget,
    async charge(usd) {
      await budget.charge(usd);
      const cost = Math.ceil(usd * MICRO_USD_PER_USD);
      const taken = Math.min(held.microUsd, cost);
      held.microUsd -= taken;
      if (cost === taken) return;
      // The call ran, so a failed write must not fail its answer.
      await spendAllowance(redis, userId, cost - taken).catch((caught: unknown) => {
        logger.error('Allowance charge failed', { error: String(caught) });
      });
    },
  });
}

async function heldPayment(
  redis: Redis,
  userId: string,
  turn: PaidTurn,
  use: AllowanceUse
): Promise<Paid | null> {
  const held: { microUsd: number } = { microUsd: USE_MICRO_USD[use] };
  const hold = await takeAllowance(redis, userId, held.microUsd);
  if (hold === null) return null;
  let open = true;
  return {
    ...turn,
    meter: meterOf(redis, userId, held),
    async settle() {
      const unused = held.microUsd;
      held.microUsd = 0;
      // Also with nothing to give back: the account counts the gift's money in an open hold.
      const ends = open && (unused > 0 || hold.gift > 0);
      open = false;
      if (ends) await addAllowance(redis, userId, unused, hold);
      return 0;
    },
  };
}

export interface AllowancePayer {
  /** Null: the allowance does not cover it now, or the paid budget rests. */
  readonly take: (use: AllowanceUse) => Promise<Paid | null>;
  /**
   * When the refill covers one, as the account was when the request came, less
   * what this request takes for `paying`. Undefined: no refill brings it.
   */
  readonly coversAt: (use: AllowanceUse, paying?: AllowanceUse) => string | undefined;
  /** Whether the allowance held too little for one, when the request came or when it took one. */
  readonly short: (use: AllowanceUse) => boolean;
}

/** Pays for the calls of a Supporter. Null: the asker is none. */
export async function allowancePayer(req: VercelRequest): Promise<AllowancePayer | null> {
  const account = await supporterAccount(req);
  const by = account && payerTag(account.userId);
  if (account === null || by === null) return null;
  const { redis, userId } = account;
  const asked = Date.now();
  let { supporter } = account;
  return {
    async take(use) {
      if (await paidRests(redis)) return null;
      const turn: PaidTurn = { id: randomUUID(), credits: 0, by, allowance: true };
      const paid = await heldPayment(redis, userId, turn, use);
      // Another request of the account took it after the read above, so that read says too much.
      if (paid === null && supporter.allowanceMicroUsd >= USE_MICRO_USD[use]) {
        const now = await supporterOf(redis, userId, asked).catch((caught: unknown) => {
          logger.error('Supporter read failed', { error: String(caught) });
          return null;
        });
        supporter = now ?? { ...supporter, allowanceMicroUsd: USE_MICRO_USD[use] - 1 };
      }
      return paid;
    },
    coversAt: (use, paying) =>
      refillAt(supporter, USE_MICRO_USD[use] + (paying ? USE_MICRO_USD[paying] : 0), asked),
    short: (use) => supporter.allowanceMicroUsd < USE_MICRO_USD[use],
  };
}

/**
 * Pays for the next request of a turn that waited. Each one is a model call of
 * its own, so each takes its own hold: many turns can wait at one time. Null:
 * another account asks.
 */
export async function resumedAllowance(
  req: VercelRequest,
  turn: PaidTurn
): Promise<AllowancePayer | null> {
  const session = await readOptionalSession(req);
  const redis = getRedis();
  if (session === null || redis === null || payerTag(session.userId) !== turn.by) return null;
  return {
    take: (use) => heldPayment(redis, session.userId, turn, use),
    coversAt: () => undefined,
    short: () => false,
  };
}

/** The account of the asker, for an answer that tells of it in more than one place. Rejects when its read fails. */
export type AccountRead = Promise<Account | null>;

export const readAccount = (req: VercelRequest): AccountRead => supporterAccount(req);

/** Whether the allowance covers a question on Standard now. */
export async function allowanceCovers(
  req: VercelRequest,
  read: AccountRead = supporterAccount(req),
  rests = paidRests
): Promise<boolean> {
  const account = await read;
  return (
    account !== null &&
    account.supporter.allowanceMicroUsd >= USE_MICRO_USD.standard &&
    !(await rests(account.redis))
  );
}

/**
 * When the refill brings the allowance to an amount. Undefined: not before the
 * bought days end, or the bought money is full before that.
 */
function refillAt(
  { boughtUntil = 0, refillRoomMicroUsd: room = 0, allowanceMicroUsd: left }: Supporter,
  microUsd: number,
  now: number
): string | undefined {
  const missing = Math.max(0, microUsd - left);
  if (missing > room) return undefined;
  const at = now + Math.ceil((missing * DAY_MS) / ALLOWANCE.refillADayMicroUsd);
  return at < boughtUntil ? new Date(at).toISOString() : undefined;
}

export function supporterStatus(
  supporter: Supporter,
  use: AllowanceUse,
  now = Date.now()
): SupporterStatus {
  const { allowanceMicroUsd: left, capMicroUsd: cap } = supporter;
  const each = USE_MICRO_USD[use];
  const usedPercent = Math.floor((100 * (cap - left)) / cap);
  const moreAt = refillAt(supporter, (Math.floor(left / each) + 1) * each, now);
  const allowance = {
    usedPercent,
    left: Math.floor(left / each),
    ...(moreAt === undefined ? {} : { moreAt }),
  };
  return {
    ...supporterTime(supporter, now),
    ...(usedPercent < ALLOWANCE_NOTICE_PERCENT ? {} : { allowance }),
  };
}

function saleNow(userId: string | null): boolean {
  const sale = passSaleNow(userId);
  if (sale.reading) {
    try {
      waitUntil(sale.reading);
    } catch (caught) {
      // The read goes on by itself, so a host that cannot keep the function must not fail the answer.
      logger.warn('The price read was not kept', { error: String(caught) });
    }
  }
  return sale.onSale;
}

export interface SupporterField {
  readonly supporter?: SupporterStatus | null;
  readonly supporterOnSale?: boolean;
}

/**
 * What a response tells of the pass, and whether this asker can buy one. It
 * ends an answer that is ready, so it does not wait for Stripe: the host keeps
 * the function until the prices are read, for the requests that follow.
 */
export async function supporterField(
  req: VercelRequest,
  use: AllowanceUse,
  /** What the caller reads itself: the account, or the sale of a request that waits for the prices. */
  known: { readonly account?: AccountRead; readonly onSale?: Promise<boolean> } = {}
): Promise<SupporterField> {
  if (economy() === 'v1') return {};
  try {
    const session = await readOptionalSession(req);
    const account = await (known.account ?? supporterAccount(req, session));
    return {
      supporter: account && supporterStatus(account.supporter, use),
      supporterOnSale: await (known.onSale ?? saleNow(session?.userId ?? null)),
    };
  } catch (caught) {
    logger.error('Supporter status failed', { error: String(caught) });
    return {};
  }
}

/** The refusal of a request that goes on with a question, when the allowance does not cover `use`. `left` counts in `unit`. */
export async function allowanceUsedBody(
  req: VercelRequest,
  use: AllowanceUse,
  unit: AllowanceUse
): Promise<Record<string, unknown>> {
  const now = Date.now();
  const supporter = (await supporterAccount(req))?.supporter ?? null;
  const backAt = supporter && refillAt(supporter, USE_MICRO_USD[use], now);
  return {
    error: 'The allowance does not cover this now',
    code: 'ALLOWANCE_USED',
    ...(backAt ? { backAt } : {}),
    supporter: supporter && supporterStatus(supporter, unit, now),
  };
}
