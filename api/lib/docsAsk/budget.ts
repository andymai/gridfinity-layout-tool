import { logger } from '../logger.js';
import { getRedis } from '../rateLimit.js';
import type { RoundBudget } from './agent.js';
import {
  addSpend,
  dailyCapUsd,
  readSpend,
  releaseSpend,
  reserveSpend,
  roundReserveUsd,
  spendDay,
} from './spend.js';
import type { Door } from './tools.js';

/** The door's spend for the day reached its cap. Without Redis, production rests. */
export async function resting(door: Door): Promise<boolean> {
  const redis = getRedis();
  if (!redis) return process.env.VERCEL_ENV === 'production';
  return (await readSpend(redis, spendDay(), door)) >= dailyCapUsd(door);
}

function logSpendError(caught: unknown): void {
  logger.error('Docs ask spend write failed', { error: String(caught) });
}

// Once a round has run, a failed spend write must not fail it, or a retry would
// ask the model again. A failed reserve fails the question before any call.
export function roundBudget(
  door: Door,
  reserveUsd: (inputTokens: number) => number = roundReserveUsd
): RoundBudget {
  const redis = getRedis();
  let held: { readonly day: string; readonly usd: number } | null = null;
  return {
    async reserve(inputTokens = 0) {
      if (!redis) return process.env.VERCEL_ENV !== 'production';
      const day = spendDay();
      const usd = reserveUsd(inputTokens);
      const ok = await reserveSpend(redis, usd, dailyCapUsd(door), day, door);
      if (ok) held = { day, usd };
      return ok;
    },
    async charge(usd) {
      if (redis) await addSpend(redis, usd, spendDay(), door).catch(logSpendError);
    },
    async release() {
      if (!redis || held === null) return;
      const { day, usd } = held;
      held = null;
      await releaseSpend(redis, usd, day, door).catch(logSpendError);
    },
  };
}
