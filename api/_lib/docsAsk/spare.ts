import Anthropic from '@anthropic-ai/sdk';
import { logger } from '../logger.js';
import { getRedis } from '../rateLimit.js';
import { askAiSpareOutKey } from '../redisKeys.js';
import type { RoundBudget } from './agent.js';
import { openPool, resting, roundBudget } from './budget.js';
import { accountRefused, failureDetail } from './failure.js';
import { dailyCapUsd, readSpend, spendDay } from './spend.js';
import type { AskPool } from './spend.js';
import type { Door } from './tools.js';

/** How long the app leaves a key alone that has no credit or no access. */
const OUT_SECONDS = 60 * 60;

/** A second Anthropic account that pays for Standard before the door's own money. */
const spareKey = (door: Door): string | null =>
  door === 'app' ? process.env.ANTHROPIC_SPARE_API_KEY?.trim() || null : null;

export async function spareOpen(door: Door): Promise<boolean> {
  if (spareKey(door) === null) return false;
  const redis = getRedis();
  if (!redis) return process.env.VERCEL_ENV !== 'production';
  const [spent, out] = await Promise.all([
    readSpend(redis, spendDay(), 'spare'),
    redis.get(askAiSpareOutKey()),
  ]);
  return out === null && spent < dailyCapUsd('spare');
}

/** Standard has no money for a question: not the door's own, and not the spare account's. */
export const standardRests = async (door: Door, paced: boolean): Promise<boolean> =>
  (await resting(door, paced)) && !(await spareOpen(door));

/** The money for an answer that goes on: the door's for Standard on either account, or Quick's. */
export async function answerPool(door: Door, paced: boolean): Promise<AskPool | null> {
  const pool = await openPool(door, paced);
  return pool !== door && (await spareOpen(door)) ? door : pool;
}

export interface Spare {
  readonly client: Anthropic;
  readonly budget: RoundBudget;
  /** A call failed before the reader saw any of it. */
  readonly failed: (error: unknown) => Promise<void>;
}

async function failed(error: unknown): Promise<void> {
  logger.error('Ask AI spare key failed a call', { error: failureDetail(error) });
  if (!accountRefused(error)) return;
  await getRedis()
    ?.set(askAiSpareOutKey(), '1', 'EX', OUT_SECONDS)
    .catch((caught: unknown) => {
      logger.error('Ask AI spare key mark failed', { error: String(caught) });
    });
}

/** Null: the door has no spare key, or it rests. */
export async function spareFor(door: Door, paced: boolean): Promise<Spare | null> {
  const apiKey = spareKey(door);
  if (apiKey === null || !(await spareOpen(door))) return null;
  const budget = roundBudget('spare', paced);
  let out = false;
  return {
    // A retry waits as long as a rate limit says, and the door's own account can answer at once.
    client: new Anthropic({ apiKey, maxRetries: 0 }),
    // One failure ends it for this answer, so the other account can use its prompt cache again.
    budget: {
      ...budget,
      reserve: (tokens) => (out ? Promise.resolve(false) : budget.reserve(tokens)),
    },
    failed: (error) => {
      out = true;
      return failed(error);
    },
  };
}
