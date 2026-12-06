import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ getRedis: vi.fn(), exec: vi.fn(), incrby: vi.fn() }));

vi.mock('./rateLimit.js', () => ({ getRedis: mocks.getRedis }));

import { capFromEnv, countToday } from './dailyCount.js';

function redisReplying() {
  const chain = { incrby: mocks.incrby, expire: () => chain, exec: mocks.exec };
  mocks.incrby.mockReturnValue(chain);
  return { multi: () => chain };
}

const key = (day: string) => `test:${day}`;

describe('countToday', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('VERCEL_ENV', 'production');
    mocks.getRedis.mockReturnValue(redisReplying());
  });

  afterEach(() => vi.unstubAllEnvs());

  it('counts the uses that it gets, and one when it gets none', async () => {
    mocks.exec.mockResolvedValue([[null, 9]]);
    await countToday(key, 'Test');
    await countToday(key, 'Test', 8);
    expect(mocks.incrby.mock.calls.map((call) => call[1])).toEqual([1, 8]);
  });

  it("returns the day's count", async () => {
    mocks.exec.mockResolvedValue([
      [null, 7],
      [null, 1],
    ]);
    expect(await countToday(key, 'Test')).toBe(7);
  });

  it('counts as over any cap in production when the INCR fails inside MULTI', async () => {
    mocks.exec.mockResolvedValue([[new Error('WRONGTYPE')], [null, 1]]);
    expect(await countToday(key, 'Test')).toBe(Number.POSITIVE_INFINITY);
  });

  it('counts as over any cap in production when Redis throws or is missing', async () => {
    mocks.exec.mockRejectedValueOnce(new Error('down'));
    expect(await countToday(key, 'Test')).toBe(Number.POSITIVE_INFINITY);
    mocks.getRedis.mockReturnValue(null);
    expect(await countToday(key, 'Test')).toBe(Number.POSITIVE_INFINITY);
  });

  it('stays open outside production', async () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    mocks.getRedis.mockReturnValue(null);
    expect(await countToday(key, 'Test')).toBe(1);
  });
});

describe('capFromEnv', () => {
  it('takes a positive number and falls back otherwise', () => {
    expect(capFromEnv('50', 9)).toBe(50);
    for (const value of [undefined, '', '0', '-3', 'many']) expect(capFromEnv(value, 9)).toBe(9);
  });
});
