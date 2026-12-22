import { logger } from '../logger.js';
import { getRedis } from '../rateLimit.js';
import type { RoundBudget } from './agent.js';
import type { Held } from './pace.js';
import { addAskSpend, askRests, releaseAskSpend, reserveAskSpend } from './pace.js';
import { roundReserveUsd } from './spend.js';
import type { Door } from './tools.js';

/**
 * The door rests for the day: its own spend reached its cap, or, for a paced
 * asker, both doors' spend reached the day's share of the month. A staff
 * account is not paced. Without Redis, production rests.
 */
export async function resting(door: Door, paced: boolean): Promise<boolean> {
  const redis = getRedis();
  if (!redis) return process.env.VERCEL_ENV === 'production';
  return askRests(redis, door, paced);
}

function logSpendError(caught: unknown): void {
  logger.error('Docs ask spend write failed', { error: String(caught) });
}

// Once a round has run, a failed spend write must not fail it, or a retry would
// ask the model again. A failed reserve fails the question before any call.
export function roundBudget(
  door: Door,
  paced: boolean,
  reserveUsd: (inputTokens: number) => number = roundReserveUsd
): RoundBudget {
  const redis = getRedis();
  let held: Held | null = null;
  return {
    async reserve(inputTokens = 0) {
      if (!redis) return process.env.VERCEL_ENV !== 'production';
      held = await reserveAskSpend(redis, reserveUsd(inputTokens), door, paced);
      return held !== null;
    },
    async charge(usd) {
      if (redis) await addAskSpend(redis, usd, door).catch(logSpendError);
    },
    async release() {
      if (!redis || held === null) return;
      const taken = held;
      held = null;
      await releaseAskSpend(redis, taken, door).catch(logSpendError);
    },
  };
}
