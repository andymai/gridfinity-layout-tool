import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ askRests: vi.fn() }));

vi.mock('../rateLimit.js', () => ({ getRedis: () => ({}) }));
vi.mock('./pace.js', () => ({ askRests: mocks.askRests }));

import { openPool, quickReserveUsd } from './budget.js';
import { roundReserveUsd } from './spend.js';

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
