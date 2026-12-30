import Anthropic from '@anthropic-ai/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Redis } from 'ioredis';
import {
  DEFAULT_APP_DAILY_CAP_USD,
  DEFAULT_DAILY_CAP_USD,
  ROUND_RESERVE_USD,
  accountRefused,
  costUsd,
  dailyCapUsd,
  readSpend,
  releaseSpend,
  reserveSpend,
  roundReserveUsd,
  spendDay,
  stoppedCostUsd,
  unfinishedCostUsd,
} from './spend.js';

describe('unfinishedCostUsd', () => {
  it('charges the input that the stream counted and every output token that the call may write', () => {
    const model = 'claude-opus-5-5';
    const counted = {
      input_tokens: 0,
      output_tokens: 1,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 100_000,
    };
    expect(unfinishedCostUsd(model, 100_000, 16_000, counted)).toBeCloseTo(
      costUsd(model, { ...counted, output_tokens: 16_000 })
    );
    // Without counts, the estimate of the input stands in for them.
    expect(unfinishedCostUsd(model, 100_000, 16_000, null)).toBeCloseTo(
      costUsd(model, { input_tokens: 100_000, output_tokens: 16_000 })
    );
    // Output past the cap that the stream counted still counts.
    expect(unfinishedCostUsd(model, 10, 100, { input_tokens: 10, output_tokens: 500 })).toBeCloseTo(
      costUsd(model, { input_tokens: 10, output_tokens: 500 })
    );
  });
});

describe('stoppedCostUsd', () => {
  const model = 'claude-sonnet-5-6';
  const call = { inputTokens: 1000, arrivedTokens: 0, seconds: 0, maxTokens: 16_000 };

  it('counts no more output than the call may write, unless the API reported more', () => {
    const hour = { ...call, seconds: 3600 };
    expect(stoppedCostUsd(model, hour, null)).toBeCloseTo(
      costUsd(model, { input_tokens: 1000, output_tokens: 16_000 }),
      10
    );
    const counted = { input_tokens: 10, output_tokens: 17_000 };
    expect(stoppedCostUsd(model, hour, counted)).toBeCloseTo(costUsd(model, counted), 10);
  });
});

describe('costUsd', () => {
  it.each(['claude-opus-5-6', 'claude-opus-5-5'])('prices each kind of token of %s', (model) => {
    const usage = {
      input_tokens: 1_000_000,
      output_tokens: 1_000_000,
      cache_read_input_tokens: 1_000_000,
      cache_creation_input_tokens: 1_000_000,
    };
    expect(costUsd(model, usage)).toBeCloseTo(4 + 20 + 0.2 + 5);
  });

  it('prices Sonnet 5.6, and the models that its refusals fall back to, on their own cards', () => {
    const usage = {
      input_tokens: 1_000_000,
      output_tokens: 1_000_000,
      cache_read_input_tokens: 1_000_000,
      cache_creation_input_tokens: 1_000_000,
    };
    expect(costUsd('claude-sonnet-5-6', usage)).toBeCloseTo(2 + 10 + 0.1 + 2.5);
    expect(costUsd('claude-sonnet-5-5', usage)).toBeCloseTo(2 + 10 + 0.1 + 2.5);
    expect(costUsd('claude-sonnet-5', usage)).toBeCloseTo(2 + 10 + 0.2 + 2.5);
  });

  it('prices Haiku 5.5 on its card for the prompt length', () => {
    const short = { input_tokens: 1_000_000 / 20, output_tokens: 1_000_000 };
    expect(costUsd('claude-haiku-5-5', short)).toBeCloseTo(0.1 / 20 + 0.5);
    const long = { input_tokens: 200_000, output_tokens: 0 };
    expect(costUsd('claude-haiku-5-5', long)).toBeCloseTo(0.5 / 5);
  });

  it('charges 1-hour cache writes at twice the input price, and the rest at the 5-minute price', () => {
    const usage = {
      input_tokens: 0,
      output_tokens: 0,
      cache_creation_input_tokens: 29_000,
      cache_creation: { ephemeral_1h_input_tokens: 27_000, ephemeral_5m_input_tokens: 2_000 },
    };
    expect(costUsd('claude-sonnet-5-6', usage)).toBeCloseTo(0.113, 6);
  });

  it('charges the 1-hour writes of a long Haiku 5.5 prompt at 1 dollar per million', () => {
    const usage = {
      input_tokens: 200_000,
      output_tokens: 0,
      cache_creation_input_tokens: 1_000_000,
      cache_creation: { ephemeral_1h_input_tokens: 1_000_000, ephemeral_5m_input_tokens: 0 },
    };
    expect(costUsd('claude-haiku-5-5', usage)).toBeCloseTo(0.5 / 5 + 1, 6);
  });

  it('charges a usage without the split all at the 5-minute price, as before', () => {
    const usage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1_000_000 };
    expect(costUsd('claude-sonnet-5-5', usage)).toBeCloseTo(2.5, 6);
    expect(costUsd('claude-sonnet-5-5', { ...usage, cache_creation: null })).toBeCloseTo(2.5, 6);
    expect(costUsd('claude-some-fallback', usage)).toBeCloseTo(6.25, 6);
  });

  it('prices an unlisted fallback model above Opus 5.6', () => {
    const usage = { input_tokens: 1000, output_tokens: 1000 };
    expect(costUsd('claude-some-fallback', usage)).toBeGreaterThan(
      costUsd('claude-opus-5-6', usage)
    );
  });
});

describe('dailyCapUsd', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('reads the env, and falls back to the default for nonsense', () => {
    vi.stubEnv('DOCS_ASSISTANT_DAILY_CAP_USD', '12.5');
    expect(dailyCapUsd()).toBe(12.5);
    vi.stubEnv('DOCS_ASSISTANT_DAILY_CAP_USD', 'lots');
    expect(dailyCapUsd()).toBe(DEFAULT_DAILY_CAP_USD);
    vi.stubEnv('DOCS_ASSISTANT_DAILY_CAP_USD', '-1');
    expect(dailyCapUsd()).toBe(DEFAULT_DAILY_CAP_USD);
  });
});

it('gives the app door a default cap of 20 dollars a day', () => {
  expect(DEFAULT_APP_DAILY_CAP_USD).toBe(20);
  expect(dailyCapUsd('app')).toBe(20);
});

it('holds more for a round with a larger request, enough to write it all to the cache', () => {
  expect(roundReserveUsd(0)).toBe(ROUND_RESERVE_USD);
  expect(roundReserveUsd(200_000)).toBeGreaterThan(ROUND_RESERVE_USD);
  const cold = costUsd('claude-some-fallback', {
    input_tokens: 0,
    output_tokens: 16_000,
    cache_creation_input_tokens: 200_000,
  });
  expect(roundReserveUsd(200_000)).toBeGreaterThanOrEqual(cold);
  const coldHour = costUsd('claude-some-fallback', {
    input_tokens: 0,
    output_tokens: 16_000,
    cache_creation_input_tokens: 200_000,
    cache_creation: { ephemeral_1h_input_tokens: 200_000, ephemeral_5m_input_tokens: 0 },
  });
  expect(roundReserveUsd(200_000)).toBeGreaterThanOrEqual(coldHour);
});

it('counts the app door apart, against its own cap', async () => {
  vi.stubEnv('DOCS_ASSISTANT_DAILY_CAP_USD', '9');
  expect(dailyCapUsd('app')).toBe(DEFAULT_APP_DAILY_CAP_USD);
  vi.stubEnv('APP_ASSISTANT_DAILY_CAP_USD', '3');
  expect(dailyCapUsd('app')).toBe(3);
  const get = vi.fn(() => Promise.resolve('1.5'));
  expect(await readSpend({ get } as unknown as Redis, '2026-11-27', 'app')).toBe(1.5);
  expect(get).toHaveBeenCalledWith('appAsk:spend:2026-11-27');
  vi.unstubAllEnvs();
});

it('counts the day in UTC', () => {
  expect(spendDay(new Date('2026-11-21T23:59:59-08:00'))).toBe('2026-11-22');
});

describe('reserveSpend', () => {
  function counter(start: number) {
    let value = start;
    const redis = {
      multi: () => {
        const ops: number[] = [];
        const chain = {
          incrbyfloat: (_key: string, by: number) => (ops.push(by), chain),
          expire: () => chain,
          exec: async () => ops.map((by) => [null, String((value += by))]),
        };
        return chain;
      },
      incrbyfloat: async (_key: string, by: number) => String((value += by)),
    };
    return { redis: redis as unknown as Redis, total: () => value };
  }

  it('holds money while the spend before it is under the cap', async () => {
    const day = counter(4.9);
    expect(await reserveSpend(day.redis, 0.15, 5, '2026-11-21')).toBe(true);
    expect(day.total()).toBeCloseTo(5.05);
    await releaseSpend(day.redis, 0.15, '2026-11-21');
    expect(day.total()).toBeCloseTo(4.9);
  });

  it('refuses at the cap and gives the money back', async () => {
    const day = counter(5);
    expect(await reserveSpend(day.redis, 0.15, 5, '2026-11-21')).toBe(false);
    expect(day.total()).toBeCloseTo(5);
  });
});

describe('an account that refuses each call', () => {
  const refusal = (status: number, message: string) =>
    new Anthropic.APIError(status, { error: { type: 'error', message } }, message, new Headers());

  it.each([
    [400, 'Your credit balance is too low to access the Anthropic API.', true],
    [400, 'You have reached your specified workspace API usage limits.', true],
    [400, 'messages: at least one message is required', false],
    [401, 'invalid x-api-key', true],
    [402, 'Check your payment details', true],
    [403, 'Your API key does not have permission', true],
    [429, 'Number of request tokens has exceeded your rate limit', false],
    [529, 'Overloaded', false],
  ])('%i %s: %s', (status, message, refused) => {
    expect(accountRefused(refusal(status, message))).toBe(refused);
  });

  it('is no error of the connection or of the code', () => {
    expect(accountRefused(new Anthropic.APIConnectionError({ message: 'credit balance' }))).toBe(
      false
    );
    expect(accountRefused(new Error('credit balance'))).toBe(false);
  });
});
