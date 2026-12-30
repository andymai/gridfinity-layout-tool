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

import { answerPool, freeAccounts, onAccounts, poolRests, spareFor, spareOpen } from './spare.js';
import type { Account } from './spare.js';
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
    vi.stubEnv('ANTHROPIC_API_KEY', 'own-key');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('is open only with a key', async () => {
    expect(await spareOpen()).toBe(true);
    expect((await spareFor(true))?.client).toMatchObject({ apiKey: 'test-key', maxRetries: 0 });
    vi.stubEnv('ANTHROPIC_SPARE_API_KEY', ' ');
    expect(await spareOpen()).toBe(false);
    expect(await spareFor(true)).toBeNull();
  });

  it.each(['app', 'docs', 'quick'] as const)(
    'keeps %s open when its own money is used up',
    async (pool) => {
      empty = ['app', 'docs', 'quick'];
      expect(await poolRests(pool, true)).toBe(false);
      vi.stubEnv('ANTHROPIC_SPARE_API_KEY', '');
      expect(await poolRests(pool, true)).toBe(true);
      empty = [];
      expect(await poolRests(pool, true)).toBe(false);
    }
  );

  it('gives an answer that goes on the money of Standard before that of Quick', async () => {
    expect(await answerPool('app', true)).toBe('app');
    vi.stubEnv('ANTHROPIC_SPARE_API_KEY', '');
    expect(await answerPool('app', true)).toBe('quick');
    empty = ['app', 'quick'];
    expect(await answerPool('app', true)).toBeNull();
    vi.stubEnv('ANTHROPIC_SPARE_API_KEY', 'test-key');
    expect(await answerPool('app', true)).toBe('app');
    expect(await answerPool('docs', true)).toBe('docs');
  });

  it('rests at its own cap for the day', async () => {
    held.set(`askAi:spare:${spendDay()}`, String(DEFAULT_SPARE_DAILY_CAP_USD - 0.01));
    expect(await spareOpen()).toBe(true);
    held.set(`askAi:spare:${spendDay()}`, String(DEFAULT_SPARE_DAILY_CAP_USD));
    expect(await spareOpen()).toBe(false);
    vi.stubEnv('ASK_AI_SPARE_DAILY_CAP_USD', '20');
    expect(await spareOpen()).toBe(true);
  });

  it('rests for an hour once the account has no credit, and not after one failed call', async () => {
    const spare = await spareFor(true);
    await spare?.failed(apiError(529, 'Overloaded'));
    expect(await spareOpen()).toBe(true);
    await spare?.failed(apiError(400, 'Your credit balance is too low to access the API.'));
    expect(mocks.set).toHaveBeenCalledExactlyOnceWith('askAi:spareOut', '1', 'EX', 3600);
    expect(await spareOpen()).toBe(false);
  });

  it('takes no more rounds of an answer after one failed call, and opens for the next answer', async () => {
    mocks.noRedis = true;
    const spare = await spareFor(true);
    expect(await spare?.budget.reserve(1000)).toBe(true);
    await spare?.budget.release();
    await spare?.failed(apiError(529, 'Overloaded'));
    expect(await spare?.budget.reserve(1000)).toBe(false);
    expect(await spare?.quickBudget.reserve(1000)).toBe(false);
    expect(await (await spareFor(true))?.budget.reserve(1000)).toBe(true);
  });

  it('goes on when the mark cannot be written', async () => {
    mocks.set.mockRejectedValue(new Error('down'));
    const spare = await spareFor(true);
    await expect(spare?.failed(apiError(401, 'invalid key'))).resolves.toBeUndefined();
  });

  it('rests in production without Redis, which counts its spend', async () => {
    mocks.noRedis = true;
    expect(await spareOpen()).toBe(true);
    vi.stubEnv('VERCEL_ENV', 'production');
    expect(await spareOpen()).toBe(false);
  });

  it('comes before the own money for a call beside an answer', async () => {
    empty = [];
    const accounts = await freeAccounts('docs', true);
    expect(accounts.map((account) => account.client.apiKey)).toEqual(['test-key', 'own-key']);
    expect(accounts.map((account) => account.failed !== undefined)).toEqual([true, false]);
    empty = ['docs'];
    expect(await freeAccounts('docs', true)).toHaveLength(1);
    vi.stubEnv('ANTHROPIC_SPARE_API_KEY', '');
    expect(await freeAccounts('docs', true)).toEqual([]);
  });
});

describe('a call on the first account that can pay', () => {
  const noCredit = apiError(400, 'Your credit balance is too low to access the API.');
  const busy = apiError(529, 'Overloaded');

  function accounts({ spareOpen: first = true, ownOpen = true } = {}) {
    const account = (open: boolean) => ({
      client: new Anthropic({ apiKey: 'test-key' }),
      budget: {
        reserve: vi.fn((_tokens?: number) => Promise.resolve(open)),
        charge: vi.fn((_usd: number) => Promise.resolve()),
        release: vi.fn(() => Promise.resolve()),
      },
    });
    const spare = { ...account(first), failed: vi.fn((_error: unknown) => Promise.resolve()) };
    return { spare, own: account(ownOpen) };
  }

  it('leaves the own account alone when the spare one answers', async () => {
    const { spare, own } = accounts();
    const call = vi.fn((account: Account) => Promise.resolve(account === spare));
    expect(await onAccounts([spare, own], 500, call)).toBe(true);
    expect(call).toHaveBeenCalledTimes(1);
    expect(spare.budget.reserve).toHaveBeenCalledWith(500);
    expect(spare.budget.release).toHaveBeenCalledTimes(1);
    expect(own.budget.reserve).not.toHaveBeenCalled();
  });

  it.each([noCredit, busy, new Anthropic.APIConnectionError({ message: 'reset' })])(
    'goes on to the own account after an error of the spare one: %s',
    async (error) => {
      const { spare, own } = accounts();
      const call = (account: Account) =>
        account === spare ? Promise.reject(error) : Promise.resolve('own');
      expect(await onAccounts([spare, own], 500, call)).toBe('own');
      expect(spare.failed).toHaveBeenCalledExactlyOnceWith(error);
      expect(spare.budget.release).toHaveBeenCalledTimes(1);
      expect(own.budget.release).toHaveBeenCalledTimes(1);
    }
  );

  it.each([new Error('No summary: empty'), new Anthropic.APIUserAbortError()])(
    'asks no second account for an answer of no use, or past the deadline: %s',
    async (error) => {
      const { spare, own } = accounts();
      const call = vi.fn(() => Promise.reject(error));
      await expect(onAccounts([spare, own], 500, call)).rejects.toBe(error);
      expect(call).toHaveBeenCalledTimes(1);
      expect(spare.failed).not.toHaveBeenCalled();
      expect(spare.budget.release).toHaveBeenCalledTimes(1);
    }
  );

  it('tells an account with no money from an error that can clear', async () => {
    const closed = accounts({ spareOpen: false, ownOpen: false });
    const call = vi.fn(() => Promise.reject(noCredit));
    expect(await onAccounts([closed.spare, closed.own], 500, call)).toBeNull();
    expect(call).not.toHaveBeenCalled();
    const { spare, own } = accounts({ ownOpen: false });
    expect(await onAccounts([spare, own], 500, call)).toBeNull();
    await expect(onAccounts([spare, own], 500, () => Promise.reject(busy))).rejects.toBe(busy);
  });
});
