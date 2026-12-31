import { randomUUID } from 'crypto';
import type { VercelRequest } from '@vercel/node';
import type { Redis } from 'ioredis';
import { ALLOWANCE_NOTICE_PERCENT } from '../agent/index.js';
import type { SupporterStatus } from '../agent/index.js';
import { ALLOWANCE, USE_MICRO_USD, economy } from '../credits/economy.js';
import { claimKofiRewards } from '../credits/kofiRewards.js';
import type { AllowanceUse } from '../credits/economy.js';
import { addAllowance, takeAllowance, spendAllowance, supporterOf } from '../credits/ledger.js';
import type { Supporter } from '../credits/ledger.js';
import { passesForSale } from '../credits/stripe.js';
import { logger } from '../logger.js';
import { getRedis } from '../rateLimit.js';
import { readOptionalSession } from '../session.js';
import { paidRests } from './budget.js';
import { payerTag } from './keys.js';
import type { Paid, PaidTurn } from './paid.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const NO_END_MS = 365 * DAY_MS;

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
  const landing = claimKofiRewards(redis, userId).then(
    () => undefined,
    (caught: unknown) => logger.error('Ko-fi reward did not land', { error: String(caught) })
  );
  landed.set(req, landing);
  return landing;
}

async function supporterAccount(req: VercelRequest): Promise<Account | null> {
  const redis = economy() === 'v2' ? getRedis() : null;
  const session = redis && (await readOptionalSession(req));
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
      const cost = Math.ceil(usd * 1_000_000);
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
  const gift = await takeAllowance(redis, userId, held.microUsd);
  if (gift === null) return null;
  return {
    ...turn,
    meter: meterOf(redis, userId, held),
    async settle() {
      const unused = held.microUsd;
      held.microUsd = 0;
      // The rest of the allowance pays first, so the unused end of the hold is the gift's.
      if (unused > 0) await addAllowance(redis, userId, unused, { toGift: Math.min(unused, gift) });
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
        const now = await supporterOf(redis, userId, asked).catch(() => null);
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

/** Whether the allowance covers a question on Standard now. */
export async function allowanceCovers(req: VercelRequest): Promise<boolean> {
  const account = await supporterAccount(req);
  return (
    account !== null &&
    account.supporter.allowanceMicroUsd >= USE_MICRO_USD.standard &&
    !(await paidRests(account.redis))
  );
}

/** When the refill brings the allowance to an amount. Undefined: not before the bought days end. */
function refillAt(
  { until, refillUntil = until, allowanceMicroUsd: left }: Supporter,
  microUsd: number,
  now: number
): string | undefined {
  const at =
    now + Math.ceil((Math.max(0, microUsd - left) * DAY_MS) / ALLOWANCE.refillADayMicroUsd);
  return at < refillUntil ? new Date(at).toISOString() : undefined;
}

export function supporterStatus(
  supporter: Supporter,
  use: AllowanceUse,
  now = Date.now()
): SupporterStatus {
  const { until, allowanceMicroUsd: left, capMicroUsd: cap } = supporter;
  const each = USE_MICRO_USD[use];
  const usedPercent = Math.floor((100 * (cap - left)) / cap);
  const moreAt = refillAt(supporter, (Math.floor(left / each) + 1) * each, now);
  const allowance = {
    usedPercent,
    left: Math.floor(left / each),
    ...(moreAt === undefined ? {} : { moreAt }),
  };
  return {
    // A time that is always ahead, so a reader that checks only the time keeps the Supporter.
    until: new Date(supporter.noEnd ? now + NO_END_MS : until).toISOString(),
    ...(supporter.noEnd ? { noEnd: true } : {}),
    ...(supporter.member ? { member: true } : {}),
    ...(supporter.kofiAt ? { kofiAt: new Date(supporter.kofiAt).toISOString() } : {}),
    ...(usedPercent < ALLOWANCE_NOTICE_PERCENT ? {} : { allowance }),
  };
}

export interface SupporterField {
  readonly supporter?: SupporterStatus | null;
  readonly supporterOnSale?: boolean;
}

/** What a response tells of the pass, and whether this asker can buy one. */
export async function supporterField(
  req: VercelRequest,
  use: AllowanceUse
): Promise<SupporterField> {
  if (economy() === 'v1') return {};
  try {
    const session = await readOptionalSession(req);
    const account = await supporterAccount(req);
    const passes = await passesForSale(session?.userId ?? null);
    return {
      supporter: account && supporterStatus(account.supporter, use),
      supporterOnSale: passes.length > 0,
    };
  } catch (caught) {
    logger.error('Supporter status failed', { error: String(caught) });
    return {};
  }
}

/** The refusal of a request that goes on with a question, when the allowance does not cover `use`. `left` counts in `unit`. */
export async function allowanceUsed(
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
