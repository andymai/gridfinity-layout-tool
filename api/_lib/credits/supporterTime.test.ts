import type { Redis } from 'ioredis';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { kofiGiftWaits, sessionOnSale, sessionSupporter, supporterTime } from './supporterTime.js';

const mocks = vi.hoisted(() => ({
  claimKofiRewards: vi.fn(),
  kofiRewardWaits: vi.fn(),
  supporterOf: vi.fn(),
  error: vi.fn(),
  warn: vi.fn(),
  passSaleNow: vi.fn(),
  waitUntil: vi.fn(),
}));

vi.mock('./kofiRewards.js', () => ({
  claimKofiRewards: mocks.claimKofiRewards,
  kofiRewardWaits: mocks.kofiRewardWaits,
}));
vi.mock('./ledger.js', () => ({ supporterOf: mocks.supporterOf }));
vi.mock('../logger.js', () => ({ logger: { error: mocks.error, warn: mocks.warn } }));
vi.mock('./stripe.js', () => ({ passSaleNow: mocks.passSaleNow }));
vi.mock('@vercel/functions', () => ({ waitUntil: mocks.waitUntil }));

const NOW = Date.parse('2027-01-01T00:00:00.000Z');
const DAY = 24 * 60 * 60 * 1000;
const redis = {} as Redis;
const pass = { until: NOW + 30 * DAY, allowanceMicroUsd: 1_500_000, capMicroUsd: 1_500_000 };

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.stubEnv('AI_ECONOMY', 'v2');
  mocks.claimKofiRewards.mockResolvedValue(0);
  mocks.kofiRewardWaits.mockResolvedValue(false);
  mocks.supporterOf.mockResolvedValue(pass);
  mocks.passSaleNow.mockReturnValue({ onSale: true, reading: null });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('the time of a Supporter', () => {
  it('names the end, a member, and when a Ko-fi reward landed', () => {
    expect(supporterTime(pass, NOW)).toEqual({ until: '2027-01-31T00:00:00.000Z' });
    expect(supporterTime({ ...pass, member: true, kofiAt: NOW - DAY }, NOW)).toEqual({
      until: '2027-01-31T00:00:00.000Z',
      member: true,
      kofiAt: '2026-12-31T00:00:00.000Z',
    });
  });

  it('names the end of bought days apart, so that a member who buys days moves a time', () => {
    const both = {
      ...pass,
      until: NOW + 33 * DAY,
      member: true as const,
      boughtUntil: NOW + 7 * DAY,
    };
    expect(supporterTime(both, NOW)).toEqual({
      until: '2027-02-03T00:00:00.000Z',
      member: true,
      boughtUntil: '2027-01-08T00:00:00.000Z',
    });
  });

  it('gives a Supporter with no end a time that is always ahead', () => {
    const open = { ...pass, until: Infinity, noEnd: true as const };
    expect(supporterTime(open, NOW)).toEqual({ until: '2028-01-01T00:00:00.000Z', noEnd: true });
    expect(supporterTime(open, NOW + DAY).until).toBe('2028-01-02T00:00:00.000Z');
  });
});

describe('the time of a Supporter for a session', () => {
  it('lands a reward that waits before it reads the time', async () => {
    mocks.claimKofiRewards.mockImplementation(() => {
      expect(mocks.supporterOf).not.toHaveBeenCalled();
      return Promise.resolve(1);
    });
    expect(await sessionSupporter(redis, 'u1')).toEqual({ until: '2027-01-31T00:00:00.000Z' });
    expect(mocks.claimKofiRewards).toHaveBeenCalledWith(redis, 'u1');
    expect(mocks.supporterOf).toHaveBeenCalledWith(redis, 'u1');
  });

  it('is null for an account that is none', async () => {
    mocks.supporterOf.mockResolvedValue(null);
    expect(await sessionSupporter(redis, 'u1')).toBeNull();
  });

  it('reads nothing while the server still sells credits', async () => {
    vi.stubEnv('AI_ECONOMY', '');
    expect(await sessionSupporter(redis, 'u1')).toBeUndefined();
    expect(mocks.claimKofiRewards).not.toHaveBeenCalled();
    expect(mocks.supporterOf).not.toHaveBeenCalled();
  });

  it('still reads the time when the reward does not land', async () => {
    mocks.claimKofiRewards.mockRejectedValue(new Error('down'));
    expect(await sessionSupporter(redis, 'u1')).toEqual({ until: '2027-01-31T00:00:00.000Z' });
    expect(mocks.error).toHaveBeenCalledTimes(1);
  });

  it('is undefined when the time cannot be read, and tells no caller of the failure', async () => {
    mocks.supporterOf.mockRejectedValue(new Error('down'));
    expect(await sessionSupporter(redis, 'u1')).toBeUndefined();
    expect(mocks.error).toHaveBeenCalledTimes(1);
  });
});

describe('whether a session can buy a pass', () => {
  it('says what the sale says for the account', async () => {
    expect(await sessionOnSale('u1')).toBe(true);
    expect(mocks.passSaleNow).toHaveBeenCalledWith('u1');
    mocks.passSaleNow.mockReturnValue({ onSale: false, reading: null });
    expect(await sessionOnSale('u1')).toBe(false);
    expect(mocks.waitUntil).not.toHaveBeenCalled();
  });

  it('does not wait for Stripe: the host keeps the function for a price that is still read', async () => {
    const reading = new Promise<unknown>(() => undefined);
    mocks.passSaleNow.mockReturnValue({ onSale: true, reading });
    expect(await sessionOnSale('u1')).toBe(true);
    expect(mocks.waitUntil).toHaveBeenCalledExactlyOnceWith(reading);
  });

  it('answers all the same on a host that cannot keep the function', async () => {
    mocks.passSaleNow.mockReturnValue({ onSale: true, reading: Promise.resolve() });
    mocks.waitUntil.mockImplementation(() => {
      throw new Error('no host');
    });
    expect(await sessionOnSale('u1')).toBe(true);
    expect(mocks.warn).toHaveBeenCalledTimes(1);
  });

  it('says that nothing is on sale when the sale cannot be read', async () => {
    mocks.passSaleNow.mockImplementation(() => {
      throw new Error('down');
    });
    expect(await sessionOnSale('u1')).toBe(false);
    expect(mocks.error).toHaveBeenCalledTimes(1);
  });

  it('says nothing while the server still sells credits', async () => {
    vi.stubEnv('AI_ECONOMY', '');
    expect(await sessionOnSale('u1')).toBeUndefined();
    expect(mocks.passSaleNow).not.toHaveBeenCalled();
  });
});

describe('a Ko-fi gift that waits for a new sign-in', () => {
  it('says what the rewards say of the profile', async () => {
    expect(await kofiGiftWaits(redis, '{"userId":"u1"}')).toBe(false);
    mocks.kofiRewardWaits.mockResolvedValue(true);
    expect(await kofiGiftWaits(redis, '{"userId":"u1"}')).toBe(true);
    expect(mocks.kofiRewardWaits).toHaveBeenCalledWith(redis, '{"userId":"u1"}');
  });

  it('looks for none while the server still sells credits', async () => {
    vi.stubEnv('AI_ECONOMY', '');
    mocks.kofiRewardWaits.mockResolvedValue(true);
    expect(await kofiGiftWaits(redis, '{}')).toBe(false);
    expect(mocks.kofiRewardWaits).not.toHaveBeenCalled();
  });

  it('says none when it cannot look, and tells no caller of the failure', async () => {
    mocks.kofiRewardWaits.mockRejectedValue(new Error('down'));
    expect(await kofiGiftWaits(redis, '{}')).toBe(false);
    expect(mocks.error).toHaveBeenCalledTimes(1);
  });
});
