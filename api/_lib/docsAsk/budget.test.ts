import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ askRests: vi.fn() }));

const spent = vi.hoisted(() => new Map<string, number>());

vi.mock('../rateLimit.js', () => {
  const add = (key: string, by: number): number => {
    spent.set(key, (spent.get(key) ?? 0) + by);
    return spent.get(key) ?? 0;
  };
  return {
    getRedis: () => ({
      get: (key: string) => Promise.resolve(spent.get(key) ?? null),
      incrbyfloat: (key: string, by: number) => Promise.resolve(add(key, by)),
      multi: () => {
        const replies: [null, number][] = [];
        const chain = {
          incrbyfloat: (key: string, by: number) => (replies.push([null, add(key, by)]), chain),
          expire: () => chain,
          exec: () => Promise.resolve(replies),
        };
        return chain;
      },
    }),
  };
});
vi.mock('./pace.js', () => ({ askRests: mocks.askRests, logSpendError: vi.fn() }));

import { openPool, quickReserveUsd, roundBudget } from './budget.js';
import { roundReserveUsd, spendDay } from './spend.js';

describe('the pool that pays for a call beside an answer', () => {
  let empty: string[];

  beforeEach(() => {
    empty = [];
    vi.stubEnv('ASK_AI_QUICK_SHARE', '50');
    mocks.askRests.mockImplementation((_redis: unknown, pool: string) =>
      Promise.resolve(empty.includes(pool))
    );
  });
  afterEach(() => vi.unstubAllEnvs());

  it("is the door's own, then Quick's for the app, then none", async () => {
    expect(await openPool('app', true)).toBe('app');
    empty = ['app', 'docs'];
    expect(await openPool('app', true)).toBe('quick');
    expect(await openPool('docs', true)).toBeNull();
    empty = ['app', 'quick'];
    expect(await openPool('app', true)).toBeNull();
  });

  it('is never that of Quick while Quick is off', async () => {
    vi.stubEnv('ASK_AI_QUICK_SHARE', '');
    empty = ['app'];
    expect(await openPool('app', true)).toBeNull();
  });
});

describe('the money held for a round of Quick', () => {
  it('covers a cold write and a full output, and takes the high prices of a long prompt', () => {
    // 60,000 tokens at $0.2 and 16,000 at $0.5 for each million.
    expect(quickReserveUsd(60_000)).toBeCloseTo(0.02);
    // Above 100,000 tokens: $1 and $2.5.
    expect(quickReserveUsd(150_000)).toBeCloseTo(0.19);
    expect(quickReserveUsd(150_000)).toBeLessThan(roundReserveUsd(150_000) / 5);
  });
});

describe.each([
  ['paid', 'ASK_AI_PAID_DAILY_CAP_USD'],
  ['spare', 'ASK_AI_SPARE_DAILY_CAP_USD'],
] as const)('the money apart from the free money: %s', (pool, cap) => {
  const key = `askAi:${pool}:${spendDay()}`;

  beforeEach(() => {
    spent.clear();
    vi.stubEnv(cap, '1');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('is apart from the free money and its month', async () => {
    const budget = roundBudget(pool, true);
    expect(await budget.reserve(0)).toBe(true);
    expect(spent.get(key)).toBe(roundReserveUsd(0));
    await budget.charge(0.2);
    await budget.release();
    expect(spent.get(key)).toBeCloseTo(0.2);
    expect([...spent.keys()]).toEqual([key]);
  });

  it('ends at its cap for the day, and holds nothing then', async () => {
    spent.set(key, 1);
    expect(await roundBudget(pool, true).reserve(0)).toBe(false);
    expect(spent.get(key)).toBe(1);
  });
});
