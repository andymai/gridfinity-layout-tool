import Anthropic from '@anthropic-ai/sdk';
import type { Redis } from 'ioredis';
import {
  appAskSpendKey,
  askAiPaidSpendKey,
  askAiSpareSpendKey,
  communityDescribeSpendKey,
  docsAskSpendKey,
} from '../redisKeys.js';
import type { Door } from './tools.js';

/** USD per million tokens. `cacheWrite` is the 5-minute write, `cacheWriteHour` the 1-hour one. */
interface Prices {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
  readonly cacheWriteHour: number;
  /** A second card for a prompt of more than `above` tokens. */
  readonly longPrompt?: { readonly above: number; readonly prices: Prices };
}

const PRICES: Readonly<Record<string, Prices>> = {
  'claude-opus-5-6': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, cacheWriteHour: 8 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, cacheWriteHour: 8 },
  'claude-sonnet-5-6': {
    input: 2,
    output: 10,
    cacheRead: 0.1,
    cacheWrite: 2.5,
    cacheWriteHour: 4,
  },
  // An answer that Sonnet 5.6 declines falls back to this model.
  'claude-sonnet-5-5': {
    input: 2,
    output: 10,
    cacheRead: 0.1,
    cacheWrite: 2.5,
    cacheWriteHour: 4,
  },
  // A summary that Sonnet 5.6 declines can fall back to this model or to Sonnet 5.5.
  'claude-sonnet-5': { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5, cacheWriteHour: 4 },
  'claude-haiku-5-5': {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite: 0.125,
    cacheWriteHour: 0.2,
    longPrompt: {
      above: 100_000,
      prices: { input: 0.5, output: 2.5, cacheRead: 0.05, cacheWrite: 0.625, cacheWriteHour: 1 },
    },
  },
};
// A refusal fallback can answer on a model this table does not list. Pricing
// it like an older Opus keeps the cap on the safe side.
const UNLISTED: Prices = {
  input: 5,
  output: 25,
  cacheRead: 0.5,
  cacheWrite: 6.25,
  cacheWriteHour: 10,
};

export const DEFAULT_DAILY_CAP_USD = 5;
/** The app door's own share, counted apart, so neither door can spend the other's money. */
export const DEFAULT_APP_DAILY_CAP_USD = 20;
export const DEFAULT_QUICK_DAILY_CAP_USD = 5;
export const DEFAULT_SPARE_DAILY_CAP_USD = 10;

/** What pays for a model call: a door's own money, or the app door's money for its Quick level. */
export type AskPool = Door | 'quick';
/** The same, with the money for the questions that credits pay for, and that of the spare account. */
export type MoneyPool = AskPool | 'paid' | 'spare';
/**
 * Set aside before each round. It covers a round's full MAX_TOKENS of output
 * even at the unlisted price of a fallback model, so rounds that start
 * together cannot run far past the cap.
 */
export const ROUND_RESERVE_USD = 0.5;

/** The reserve plus a cold 1-hour write of the whole request to the cache, at the unlisted price. */
export function roundReserveUsd(inputTokens: number): number {
  return ROUND_RESERVE_USD + (Math.max(0, inputTokens) * UNLISTED.cacheWriteHour) / 1_000_000;
}
export const SPEND_TTL_SECONDS = 2 * 24 * 60 * 60;

export interface Usage {
  readonly input_tokens: number;
  readonly output_tokens: number;
  readonly cache_read_input_tokens?: number | null;
  readonly cache_creation_input_tokens?: number | null;
  readonly cache_creation?: {
    readonly ephemeral_1h_input_tokens: number;
    readonly ephemeral_5m_input_tokens: number;
  } | null;
}

export function costUsd(model: string, usage: Usage): number {
  const card = PRICES[model] ?? UNLISTED;
  const prompt =
    usage.input_tokens +
    (usage.cache_read_input_tokens ?? 0) +
    (usage.cache_creation_input_tokens ?? 0);
  const p = card.longPrompt && prompt > card.longPrompt.above ? card.longPrompt.prices : card;
  const written = usage.cache_creation_input_tokens ?? 0;
  const hour = Math.min(written, usage.cache_creation?.ephemeral_1h_input_tokens ?? 0);
  return (
    (usage.input_tokens * p.input +
      usage.output_tokens * p.output +
      (usage.cache_read_input_tokens ?? 0) * p.cacheRead +
      hour * p.cacheWriteHour +
      (written - hour) * p.cacheWrite) /
    1_000_000
  );
}

/**
 * What a call that failed without its final usage costs. The API can go on
 * with a call whose connection broke, and bill it, so the charge is at least
 * the reserved estimate: the input and every output token that the call may
 * write. The input that the stream counted, with that output, wins when it is
 * larger.
 */
export function unfinishedCostUsd(
  model: string,
  inputTokens: number,
  maxTokens: number,
  counted: Usage | null
): number {
  const estimate = costUsd(model, { input_tokens: inputTokens, output_tokens: maxTokens });
  if (counted === null) return estimate;
  const output = Math.max(counted.output_tokens, maxTokens);
  return Math.max(estimate, costUsd(model, { ...counted, output_tokens: output }));
}

/** Faster than the models write, so a stopped call is not charged too little. */
const TOKENS_PER_SECOND = 250;

/**
 * What a call that its reader stopped costs: its input, and the output that it
 * wrote until then. The API bills the thinking, but streams only a late
 * summary of it, so the seconds since the stream began set the count.
 */
export function stoppedCostUsd(
  model: string,
  call: {
    readonly inputTokens: number;
    readonly arrivedTokens: number;
    readonly seconds: number;
    readonly maxTokens: number;
  },
  counted: Usage | null
): number {
  const written = Math.max(call.arrivedTokens, Math.ceil(call.seconds * TOKENS_PER_SECOND));
  const output = Math.max(counted?.output_tokens ?? 0, Math.min(written, call.maxTokens));
  return costUsd(model, {
    ...(counted ?? { input_tokens: call.inputTokens }),
    output_tokens: output,
  });
}

/** The API answered with an error status before the stream began, so it bills nothing. */
export function refusedBeforeStart(error: unknown, started: boolean): boolean {
  return !started && error instanceof Anthropic.APIError && error.status !== undefined;
}

/**
 * The account cannot pay or let the key in, so the next question would fail
 * too. The API has no code for an empty balance or a workspace's spend limit,
 * only a 400 with a message.
 */
export function accountRefused(error: unknown): boolean {
  if (!(error instanceof Anthropic.APIError)) return false;
  if (error instanceof Anthropic.EnforcedSpendLimitReachedError) return true;
  if (error.status === 400) return /credit balance|(spend|usage) limit/i.test(error.message);
  return error.status === 401 || error.status === 402 || error.status === 403;
}

const DEFAULT_CAPS: Readonly<Record<MoneyPool, number>> = {
  docs: DEFAULT_DAILY_CAP_USD,
  app: DEFAULT_APP_DAILY_CAP_USD,
  quick: DEFAULT_QUICK_DAILY_CAP_USD,
  paid: 20,
  spare: DEFAULT_SPARE_DAILY_CAP_USD,
};

export function dailyCapUsd(pool: MoneyPool = 'docs'): number {
  const set: Readonly<Record<MoneyPool, string | undefined>> = {
    docs: process.env.DOCS_ASSISTANT_DAILY_CAP_USD,
    app: process.env.APP_ASSISTANT_DAILY_CAP_USD,
    quick: process.env.APP_ASSISTANT_QUICK_DAILY_CAP_USD,
    paid: process.env.ASK_AI_PAID_DAILY_CAP_USD,
    spare: process.env.ASK_AI_SPARE_DAILY_CAP_USD,
  };
  const value = Number(set[pool]);
  return Number.isFinite(value) && value >= 0 ? value : DEFAULT_CAPS[pool];
}

export type SpendPool = Door | 'communityDescribe' | 'paid' | 'spare';

const SPEND_KEYS: Readonly<Record<SpendPool, (day: string) => string>> = {
  docs: docsAskSpendKey,
  app: appAskSpendKey,
  communityDescribe: communityDescribeSpendKey,
  paid: askAiPaidSpendKey,
  spare: askAiSpareSpendKey,
};

const spendKey = (day: string, door: SpendPool): string => SPEND_KEYS[door](day);

export function spendDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** The next UTC midnight: a door's spend and each person's count start again then. */
export function backAt(now: Date = new Date()): string {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return new Date(next).toISOString();
}

export async function readSpend(
  redis: Redis,
  day: string = spendDay(),
  door: SpendPool = 'docs'
): Promise<number> {
  const value = Number(await redis.get(spendKey(day, door)));
  return Number.isFinite(value) ? value : 0;
}

export async function addSpend(
  redis: Redis,
  usd: number,
  day: string = spendDay(),
  door: SpendPool = 'docs'
): Promise<void> {
  if (!(usd > 0)) return;
  const key = spendKey(day, door);
  const results = await redis.multi().incrbyfloat(key, usd).expire(key, SPEND_TTL_SECONDS).exec();
  const failed = results === null ? new Error('Spend write aborted') : results[0]?.[0];
  if (failed) throw failed;
}

/** True, with the money held, when the spend before it was under the cap. */
export async function reserveSpend(
  redis: Redis,
  usd: number,
  capUsd: number,
  day: string = spendDay(),
  door: SpendPool = 'docs'
): Promise<boolean> {
  const key = spendKey(day, door);
  const results = await redis.multi().incrbyfloat(key, usd).expire(key, SPEND_TTL_SECONDS).exec();
  const total = Number(results?.[0]?.[1]);
  if (Number.isFinite(total) && total - usd < capUsd) return true;
  await redis.incrbyfloat(key, -usd);
  return false;
}

export async function releaseSpend(
  redis: Redis,
  usd: number,
  day: string,
  door: SpendPool = 'docs'
): Promise<void> {
  await redis.incrbyfloat(spendKey(day, door), -usd);
}
