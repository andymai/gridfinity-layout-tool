import type { Redis } from 'ioredis';
import { getRedis } from '../rateLimit.js';
import { MAX_TOKENS, QUICK_MODEL } from './agent.js';
import type { RoundBudget } from './agent.js';
import { quickShare } from './levels.js';
import type { Held } from './pace.js';
import { addAskSpend, askRests, logSpendError, releaseAskSpend, reserveAskSpend } from './pace.js';
import {
  addSpend,
  costUsd,
  dailyCapUsd,
  readSpend,
  releaseSpend,
  reserveSpend,
  roundReserveUsd,
  spendDay,
} from './spend.js';
import type { AskPool, MoneyPool } from './spend.js';
import type { Door } from './tools.js';

/**
 * The pool rests for the day: its own spend reached its cap, or, for a paced
 * asker, both doors' spend reached the day's share of the month. A staff
 * account is not paced. Without Redis, production rests.
 */
export async function resting(pool: AskPool, paced: boolean): Promise<boolean> {
  const redis = getRedis();
  if (!redis) return process.env.VERCEL_ENV === 'production';
  return askRests(redis, pool, paced);
}

/** The questions that credits pay for reached their cap for the day, all accounts together. */
export const paidRests = async (redis: Redis): Promise<boolean> =>
  (await readSpend(redis, spendDay(), 'paid')) >= dailyCapUsd('paid');

/** The same, read once for all that one answer tells of it. Not for a request that spends in between. */
export function paidRestsOnce(): typeof paidRests {
  let read: Promise<boolean> | undefined;
  return (redis) => (read ??= paidRests(redis));
}

/** Where one round's money comes from, and where its charge and its release go. */
interface Money<H> {
  readonly reserve: (redis: Redis, usd: number) => Promise<H | null>;
  readonly charge: (redis: Redis, usd: number, held: H | null) => Promise<void>;
  readonly release: (redis: Redis, held: H) => Promise<void>;
}

const freeMoney = (pool: AskPool, paced: boolean): Money<Held> => ({
  reserve: (redis, usd) => reserveAskSpend(redis, usd, pool, paced),
  charge: (redis, usd, held) => addAskSpend(redis, usd, pool, held ?? undefined),
  release: (redis, held) => releaseAskSpend(redis, held, pool),
});

/** Apart from the free money and its month, so neither waits for the other. */
const moneyApart = (
  pool: 'paid' | 'spare'
): Money<{ readonly day: string; readonly usd: number }> => ({
  async reserve(redis, usd) {
    const day = spendDay();
    const cap = dailyCapUsd(pool);
    return (await reserveSpend(redis, usd, cap, day, pool)) ? { day, usd } : null;
  },
  charge: (redis, usd, held) => addSpend(redis, usd, held?.day, pool),
  release: (redis, { usd, day }) => releaseSpend(redis, usd, day, pool),
});

/** The money for a call beside an answer, such as a summary: the door's own, or Quick's when that rests. */
export async function openPool(door: Door, paced: boolean): Promise<AskPool | null> {
  if (!(await resting(door, paced))) return door;
  if (door !== 'app' || quickShare() === null) return null;
  return (await resting('quick', paced)) ? null : 'quick';
}

/**
 * Held for one round of Quick: all the output it may write and a cold 1-hour
 * write of the request. At Standard's reserve, a few questions at one time
 * would hold all of Quick's day.
 */
export const quickReserveUsd = (inputTokens: number): number =>
  costUsd(QUICK_MODEL, {
    input_tokens: 0,
    output_tokens: MAX_TOKENS,
    cache_creation_input_tokens: inputTokens,
    cache_creation: { ephemeral_1h_input_tokens: inputTokens, ephemeral_5m_input_tokens: 0 },
  });

// Once a round has run, a failed spend write must not fail it, or a retry would
// ask the model again. A failed reserve fails the question before any call.
function budgetOn<H>(money: Money<H>, reserveUsd: (inputTokens: number) => number): RoundBudget {
  const redis = getRedis();
  let held: H | null = null;
  return {
    async reserve(inputTokens = 0) {
      if (!redis) return process.env.VERCEL_ENV !== 'production';
      held = await money.reserve(redis, reserveUsd(inputTokens));
      return held !== null;
    },
    async charge(usd) {
      if (redis) await money.charge(redis, usd, held).catch(logSpendError);
    },
    async release() {
      if (!redis || held === null) return;
      const taken = held;
      held = null;
      await money.release(redis, taken).catch(logSpendError);
    },
  };
}

export const roundBudget = (
  pool: MoneyPool,
  paced: boolean,
  reserveUsd: (inputTokens: number) => number = roundReserveUsd
): RoundBudget =>
  pool === 'paid' || pool === 'spare'
    ? budgetOn(moneyApart(pool), reserveUsd)
    : budgetOn(freeMoney(pool, paced), reserveUsd);
