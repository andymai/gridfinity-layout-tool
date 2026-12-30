import Anthropic from '@anthropic-ai/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const held = vi.hoisted(() => new Map<string, string>());
const mocks = vi.hoisted(() => ({ askRests: vi.fn(), set: vi.fn(), noRedis: false }));

vi.mock('../rateLimit.js', () => ({
  getRedis: () =>
    mocks.noRedis
      ? null
      : { get: (key: string) => Promise.resolve(held.get(key) ?? null), set: mocks.set },
}));
vi.mock('./pace.js', () => ({ askRests: mocks.askRests, logSpendError: vi.fn() }));

import { answerPool, spareFor, spareOpen, standardRests } from './spare.js';
import { DEFAULT_SPARE_DAILY_CAP_USD, spendDay } from './spend.js';

const apiError = (status: number, message: string): Anthropic.APIError =>
  new Anthropic.APIError(
    status,
    { type: 'error', error: { type: 'api_error', message } },
    undefined,
    new Headers()
  );

describe('the spare account of Ask AI', () => {
  let empty: string[];

  beforeEach(() => {
    held.clear();
    mocks.noRedis = false;
    mocks.set.mockReset().mockImplementation((key: string, value: string) => {
      held.set(key, value);
      return Promise.resolve('OK');
    });
    empty = ['app', 'docs'];
    mocks.askRests.mockImplementation((_redis: unknown, pool: string) =>
      Promise.resolve(empty.includes(pool))
    );
    vi.stubEnv('ASK_AI_QUICK_SHARE', '50');
    vi.stubEnv('ANTHROPIC_SPARE_API_KEY', 'test-key');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('answers for the app only, and only with a key', async () => {
    expect(await spareOpen('app')).toBe(true);
    expect(await spareOpen('docs')).toBe(false);
    expect(await spareFor('docs', true)).toBeNull();
    expect((await spareFor('app', true))?.client).toMatchObject({
      apiKey: 'test-key',
      maxRetries: 0,
    });
    vi.stubEnv('ANTHROPIC_SPARE_API_KEY', ' ');
    expect(await spareOpen('app')).toBe(false);
    expect(await spareFor('app', true)).toBeNull();
  });

  it('keeps Standard open when its own money is used up', async () => {
    expect(await standardRests('app', true)).toBe(false);
    expect(await standardRests('docs', true)).toBe(true);
    vi.stubEnv('ANTHROPIC_SPARE_API_KEY', '');
    expect(await standardRests('app', true)).toBe(true);
  });

  it('gives an answer that goes on the money of Standard before that of Quick', async () => {
    expect(await answerPool('app', true)).toBe('app');
    vi.stubEnv('ANTHROPIC_SPARE_API_KEY', '');
    expect(await answerPool('app', true)).toBe('quick');
    empty = ['app', 'quick'];
    expect(await answerPool('app', true)).toBeNull();
    vi.stubEnv('ANTHROPIC_SPARE_API_KEY', 'test-key');
    expect(await answerPool('app', true)).toBe('app');
  });

  it('rests at its own cap for the day', async () => {
    held.set(`askAi:spare:${spendDay()}`, String(DEFAULT_SPARE_DAILY_CAP_USD - 0.01));
    expect(await spareOpen('app')).toBe(true);
    held.set(`askAi:spare:${spendDay()}`, String(DEFAULT_SPARE_DAILY_CAP_USD));
    expect(await spareOpen('app')).toBe(false);
    vi.stubEnv('ASK_AI_SPARE_DAILY_CAP_USD', '20');
    expect(await spareOpen('app')).toBe(true);
  });

  it('rests for an hour once the account has no credit, and not after one failed call', async () => {
    const spare = await spareFor('app', true);
    await spare?.failed(apiError(529, 'Overloaded'));
    expect(await spareOpen('app')).toBe(true);
    await spare?.failed(apiError(400, 'Your credit balance is too low to access the API.'));
    expect(mocks.set).toHaveBeenCalledExactlyOnceWith('askAi:spareOut', '1', 'EX', 3600);
    expect(await spareOpen('app')).toBe(false);
  });

  it('takes no more rounds of an answer after one failed call, and opens for the next answer', async () => {
    mocks.noRedis = true;
    const spare = await spareFor('app', true);
    expect(await spare?.budget.reserve(1000)).toBe(true);
    await spare?.budget.release();
    await spare?.failed(apiError(529, 'Overloaded'));
    expect(await spare?.budget.reserve(1000)).toBe(false);
    expect(await (await spareFor('app', true))?.budget.reserve(1000)).toBe(true);
  });

  it('goes on when the mark cannot be written', async () => {
    mocks.set.mockRejectedValue(new Error('down'));
    const spare = await spareFor('app', true);
    await expect(spare?.failed(apiError(401, 'invalid key'))).resolves.toBeUndefined();
  });

  it('rests in production without Redis, which counts its spend', async () => {
    mocks.noRedis = true;
    expect(await spareOpen('app')).toBe(true);
    vi.stubEnv('VERCEL_ENV', 'production');
    expect(await spareOpen('app')).toBe(false);
  });
});
