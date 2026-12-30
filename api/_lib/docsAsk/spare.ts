import Anthropic from '@anthropic-ai/sdk';
import { logger } from '../logger.js';
import { getRedis } from '../rateLimit.js';
import { askAiSpareOutKey } from '../redisKeys.js';
import type { AgentOptions, RoundBudget } from './agent.js';
import { openPool, quickReserveUsd, resting, roundBudget } from './budget.js';
import { accountRefused, failureDetail } from './failure.js';
import { dailyCapUsd, readSpend, spendDay } from './spend.js';
import type { AskPool } from './spend.js';
import type { Door } from './tools.js';

/** How long the app leaves a key alone that has no credit or no access. */
const OUT_SECONDS = 60 * 60;

/** A second Anthropic account that pays for a free question before the door's own money. */
const spareKey = (): string | null => process.env.ANTHROPIC_SPARE_API_KEY?.trim() || null;

export async function spareOpen(): Promise<boolean> {
  if (spareKey() === null) return false;
  const redis = getRedis();
  if (!redis) return process.env.VERCEL_ENV !== 'production';
  const [spent, out] = await Promise.all([
    readSpend(redis, spendDay(), 'spare'),
    redis.get(askAiSpareOutKey()),
  ]);
  return out === null && spent < dailyCapUsd('spare');
}

/** Nothing pays for a question: not the pool's own money, and not the spare account's. */
export const poolRests = async (pool: AskPool, paced: boolean): Promise<boolean> =>
  (await resting(pool, paced)) && !(await spareOpen());

/** The money for an answer that goes on: the door's for Standard on either account, or Quick's. */
export async function answerPool(door: Door, paced: boolean): Promise<AskPool | null> {
  const pool = await openPool(door, paced);
  return pool !== door && (await spareOpen()) ? door : pool;
}

export type Spare = NonNullable<AgentOptions['spare']>;

async function failed(error: unknown): Promise<void> {
  logger.error('Ask AI spare key failed a call', { error: failureDetail(error) });
  if (!accountRefused(error)) return;
  await getRedis()
    ?.set(askAiSpareOutKey(), '1', 'EX', OUT_SECONDS)
    .catch((caught: unknown) => {
      logger.error('Ask AI spare key mark failed', { error: String(caught) });
    });
}

/** Null: there is no spare key, or it rests. */
export async function spareFor(
  paced: boolean,
  reserveUsd?: (inputTokens: number) => number
): Promise<Spare | null> {
  const apiKey = spareKey();
  if (apiKey === null || !(await spareOpen())) return null;
  let out = false;
  // One failure ends it for this answer, so the other account can use its prompt cache again.
  const untilFailed = (budget: RoundBudget): RoundBudget => ({
    ...budget,
    reserve: (tokens) => (out ? Promise.resolve(false) : budget.reserve(tokens)),
  });
  return {
    // A retry waits as long as a rate limit says, and the door's own account can answer at once.
    client: new Anthropic({ apiKey, maxRetries: 0 }),
    budget: untilFailed(roundBudget('spare', paced, reserveUsd)),
    quickBudget: untilFailed(roundBudget('spare', paced, quickReserveUsd)),
    failed: (error) => {
      out = true;
      return failed(error);
    },
  };
}

/** What can pay for a call beside an answer, such as a summary. */
export interface Account {
  readonly client: Anthropic;
  readonly budget: RoundBudget;
  /** Only the spare account has it. */
  readonly failed?: Spare['failed'];
}

/** The free accounts for a call beside an answer, in the order that they pay. */
export async function freeAccounts(
  door: Door,
  paced: boolean,
  reserveUsd?: (inputTokens: number) => number
): Promise<Account[]> {
  const [spare, pool] = await Promise.all([spareFor(paced, reserveUsd), openPool(door, paced)]);
  const own = pool && { client: new Anthropic(), budget: roundBudget(pool, paced, reserveUsd) };
  return [spare, own].filter((account) => account !== null);
}

/**
 * Runs one call on the first account that has money and answers. The call
 * charges its account. Null: no account can pay. An answer that is no use
 * would be none on the other account either, so only an API error moves on.
 */
export async function onAccounts<T>(
  accounts: readonly Account[],
  inputTokens: number,
  call: (account: Account) => Promise<T>
): Promise<T | null> {
  let missed: Error | null = null;
  for (const account of accounts) {
    if (!(await account.budget.reserve(inputTokens))) continue;
    try {
      return await call(account);
    } catch (error) {
      const stopped = error instanceof Anthropic.APIUserAbortError;
      if (!account.failed || stopped || !(error instanceof Anthropic.APIError)) throw error;
      await account.failed(error);
      if (!accountRefused(error)) missed = error;
    } finally {
      await account.budget.release();
    }
  }
  if (missed !== null) throw missed;
  return null;
}
