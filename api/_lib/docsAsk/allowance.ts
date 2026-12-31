import { randomUUID } from 'crypto';
import type { VercelRequest } from '@vercel/node';
import type { Redis } from 'ioredis';
import { ALLOWANCE_NOTICE_PERCENT } from '../agent/index.js';
import type { SupporterStatus } from '../agent/index.js';
import { ALLOWANCE, USE_MICRO_USD, economy } from '../credits/economy.js';
import type { AllowanceUse } from '../credits/economy.js';
import { addAllowance, holdAllowance, spendAllowance, supporterOf } from '../credits/ledger.js';
import type { Supporter } from '../credits/ledger.js';
import { logger } from '../logger.js';
import { getRedis } from '../rateLimit.js';
import { readOptionalSession } from '../session.js';
import { paidRests } from './budget.js';
import { payerTag } from './keys.js';
import type { Paid, PaidTurn } from './paid.js';

const DAY_MS = 24 * 60 * 60 * 1000;

interface Account {
  readonly redis: Redis;
  readonly userId: string;
  readonly supporter: Supporter;
}

async function supporterAccount(req: VercelRequest): Promise<Account | null> {
  const redis = economy() === 'v2' ? getRedis() : null;
  const session = redis && (await readOptionalSession(req));
  if (redis === null || session === null) return null;
  const supporter = await supporterOf(redis, session.userId);
  return supporter && { redis, userId: session.userId, supporter };
}

/**
 * Takes each charge of a budget from the allowance too, so a call that failed
 * or that its reader stopped costs both the same. `held` of it is taken already.
 */
function meterOf(redis: Redis, userId: string, held = { microUsd: 0 }): NonNullable<Paid['meter']> {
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

function allowancePayment(redis: Redis, userId: string, turn: PaidTurn, microUsd = 0): Paid {
  const held = { microUsd };
  return {
    ...turn,
    meter: meterOf(redis, userId, held),
    async settle() {
      const unused = held.microUsd;
      held.microUsd = 0;
      if (unused > 0) await addAllowance(redis, userId, unused);
      return 0;
    },
  };
}

export interface AllowancePayer {
  /** Null: the allowance does not cover it now, or the paid budget rests. */
  readonly take: (use: AllowanceUse) => Promise<Paid | null>;
}

/** Pays for the calls of a Supporter. Null: the asker is none. */
export async function allowancePayer(req: VercelRequest): Promise<AllowancePayer | null> {
  const account = await supporterAccount(req);
  const by = account && payerTag(account.userId);
  if (account === null || by === null) return null;
  const { redis, userId } = account;
  return {
    async take(use) {
      const microUsd = USE_MICRO_USD[use];
      if ((await paidRests(redis)) || !(await holdAllowance(redis, userId, microUsd))) return null;
      const turn = { id: randomUUID(), credits: 0, by, allowance: true } as const;
      return allowancePayment(redis, userId, turn, microUsd);
    },
  };
}

/** Goes on with a turn that an allowance pays for. Null: another account asks, which must not end the charges. */
export async function resumedAllowance(req: VercelRequest, turn: PaidTurn): Promise<Paid | null> {
  const session = await readOptionalSession(req);
  const redis = getRedis();
  if (session === null || redis === null || payerTag(session.userId) !== turn.by) return null;
  return allowancePayment(redis, session.userId, turn);
}

/** For a call beside an answer, such as a summary. Null: the allowance does not cover a question on Standard now. */
export async function allowanceMeter(req: VercelRequest): Promise<Paid['meter'] | null> {
  const account = await supporterAccount(req);
  if (account === null) return null;
  const { redis, userId, supporter } = account;
  if (supporter.allowanceMicroUsd < USE_MICRO_USD.standard || (await paidRests(redis))) return null;
  return meterOf(redis, userId);
}

export function supporterStatus(
  { until, allowanceMicroUsd: left, capMicroUsd: cap }: Supporter,
  use: AllowanceUse,
  now = Date.now()
): SupporterStatus {
  const each = USE_MICRO_USD[use];
  const usedPercent = Math.floor((100 * (cap - left)) / cap);
  const moreAt = now + Math.ceil(((each - (left % each)) * DAY_MS) / ALLOWANCE.refillADayMicroUsd);
  const allowance = {
    usedPercent,
    left: Math.floor(left / each),
    ...(moreAt < until ? { moreAt: new Date(moreAt).toISOString() } : {}),
  };
  return {
    until: new Date(until).toISOString(),
    ...(usedPercent < ALLOWANCE_NOTICE_PERCENT ? {} : { allowance }),
  };
}

export interface SupporterField {
  readonly supporter?: SupporterStatus | null;
}

/** What a response tells of the pass. */
export async function supporterField(
  req: VercelRequest,
  use: AllowanceUse
): Promise<SupporterField> {
  if (economy() === 'v1') return {};
  try {
    const account = await supporterAccount(req);
    return { supporter: account && supporterStatus(account.supporter, use) };
  } catch (caught) {
    logger.error('Supporter status failed', { error: String(caught) });
    return {};
  }
}
