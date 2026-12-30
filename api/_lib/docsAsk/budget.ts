import { getRedis } from '../rateLimit.js';
import { MAX_TOKENS, QUICK_MODEL } from './agent.js';
import type { RoundBudget } from './agent.js';
import { quickShare } from './levels.js';
import type { Held } from './pace.js';
import { addAskSpend, askRests, logSpendError, releaseAskSpend, reserveAskSpend } from './pace.js';
import { costUsd, roundReserveUsd } from './spend.js';
import type { AskPool } from './spend.js';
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
export function roundBudget(
  pool: AskPool,
  paced: boolean,
  reserveUsd: (inputTokens: number) => number = roundReserveUsd
): RoundBudget {
  const redis = getRedis();
  let held: Held | null = null;
  return {
    async reserve(inputTokens = 0) {
      if (!redis) return process.env.VERCEL_ENV !== 'production';
      held = await reserveAskSpend(redis, reserveUsd(inputTokens), pool, paced);
      return held !== null;
    },
    async charge(usd) {
      if (redis) await addAskSpend(redis, usd, pool, held ?? undefined).catch(logSpendError);
    },
    async release() {
      if (!redis || held === null) return;
      const taken = held;
      held = null;
      await releaseAskSpend(redis, taken, pool).catch(logSpendError);
    },
  };
}
