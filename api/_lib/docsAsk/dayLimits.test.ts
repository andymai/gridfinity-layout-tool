import type { VercelRequest } from '@vercel/node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getRedis: vi.fn(),
  readOptionalSession: vi.fn(),
  resting: vi.fn(),
}));

vi.mock('../rateLimit.js', () => ({
  getRedis: mocks.getRedis,
  getClientIP: (req: { headers: Record<string, string> }) => req.headers['x-forwarded-for'],
}));
vi.mock('../session.js', () => ({ readOptionalSession: mocks.readOptionalSession }));
vi.mock('./budget.js', () => ({ resting: mocks.resting }));

import {
  ADDRESS_ACCOUNTS,
  addressGroup,
  askStatus,
  dailyQuestions,
  restBody,
  takeQuestion,
} from './dayLimits.js';
import { backAt } from './spend.js';

/** Counters by key, with the few commands that the limits use. */
function fakeRedis() {
  const counts = new Map<string, number>();
  const redis = {
    counts,
    get: (key: string) => Promise.resolve(counts.has(key) ? String(counts.get(key)) : null),
    multi() {
      const replies: [null, number][] = [];
      const chain = {
        incrby(key: string, by: number) {
          counts.set(key, (counts.get(key) ?? 0) + by);
          replies.push([null, counts.get(key) ?? 0]);
          return chain;
        },
        expire: () => chain,
        exec: () => Promise.resolve(replies),
      };
      return chain;
    },
  };
  return redis;
}

const from = (ip: string): VercelRequest =>
  ({ headers: { 'x-forwarded-for': ip }, query: {} }) as unknown as VercelRequest;

describe('the day limits of Ask AI', () => {
  let redis: ReturnType<typeof fakeRedis>;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-08T19:30:00Z'));
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
    vi.stubEnv('ANTHROPIC_API_KEY', 'key');
    redis = fakeRedis();
    mocks.getRedis.mockReturnValue(redis);
    mocks.readOptionalSession.mockResolvedValue(null);
    mocks.resting.mockResolvedValue(false);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('gives the next UTC midnight as the time when the day starts again', () => {
    expect(backAt()).toBe('2026-12-09T00:00:00.000Z');
    expect(backAt(new Date('2026-12-31T23:59:59Z'))).toBe('2027-01-01T00:00:00.000Z');
    expect(restBody('RESTING')).toMatchObject({
      code: 'RESTING',
      backAt: '2026-12-09T00:00:00.000Z',
    });
    expect(restBody('DAILY_LIMIT')).toMatchObject({ code: 'DAILY_LIMIT', limit: 15 });
  });

  it('reads the limit from the environment, and keeps the default for a value that is no count', () => {
    expect(dailyQuestions()).toBe(15);
    for (const [value, limit] of [
      ['40', 40],
      ['', 15],
      ['0', 15],
      ['-3', 15],
      ['many', 15],
      ['7.9', 7],
    ] as const) {
      vi.stubEnv('APP_ASSISTANT_DAILY_QUESTIONS', value);
      expect(dailyQuestions()).toBe(limit);
    }
  });

  it('takes fifteen questions a day from one address, and counts each address apart', async () => {
    for (let n = 0; n < 15; n++) expect(await takeQuestion(from('1.1.1.1'))).not.toBeNull();
    expect(await takeQuestion(from('1.1.1.1'))).toBeNull();
    expect(await takeQuestion(from('2.2.2.2'))).not.toBeNull();
    // No address is in a key.
    expect([...redis.counts.keys()].join(' ')).not.toMatch(/1\.1\.1\.1|2\.2\.2\.2/);
    vi.setSystemTime(new Date('2026-12-09T00:00:01Z'));
    expect(await takeQuestion(from('1.1.1.1'))).not.toBeNull();
  });

  it('keys each count with a code that the server salt changes, so a key does not give the address', async () => {
    const keysWith = async (salt: string): Promise<string[]> => {
      vi.stubEnv('TOKEN_SALT', salt);
      redis.counts.clear();
      await takeQuestion(from('1.1.1.1'));
      return [...redis.counts.keys()];
    };
    const first = await keysWith('salt-a');
    expect(first).toHaveLength(1);
    expect(await keysWith('salt-a')).toEqual(first);
    expect(await keysWith('salt-b')).not.toEqual(first);
  });

  it('counts a signed-in maker by the account, on any address', async () => {
    vi.stubEnv('APP_ASSISTANT_DAILY_QUESTIONS', '2');
    mocks.readOptionalSession.mockResolvedValue({ userId: 'u1' });
    expect(await takeQuestion(from('1.1.1.1'))).not.toBeNull();
    expect(await takeQuestion(from('3.3.3.3'))).not.toBeNull();
    expect(await takeQuestion(from('4.4.4.4'))).toBeNull();
    // A refusal leaves each count as it was.
    expect([...redis.counts.values()].toSorted()).toEqual([0, 1, 1, 2]);
  });

  it('gives each account its own day on a shared address, up to a ceiling for the address', async () => {
    vi.stubEnv('APP_ASSISTANT_DAILY_QUESTIONS', '2');
    const ask = (userId: string | null, ip = '1.1.1.1') => {
      mocks.readOptionalSession.mockResolvedValue(userId === null ? null : { userId });
      return takeQuestion(from(ip));
    };
    for (let account = 0; account < ADDRESS_ACCOUNTS; account++) {
      expect(await ask(`u${account}`)).not.toBeNull();
      expect(await ask(`u${account}`)).not.toBeNull();
      expect(await ask(`u${account}`)).toBeNull();
    }
    // One more account on that address gets no new day: the address is at its ceiling.
    expect(await ask('one-more')).toBeNull();
    expect(await ask('one-more', '5.5.5.5')).not.toBeNull();
    // Signed out, the address is one maker, and the accounts used its day.
    expect(await ask(null)).toBeNull();
  });

  it('gives no new day to a maker who signs in after the questions of the address', async () => {
    vi.stubEnv('APP_ASSISTANT_DAILY_QUESTIONS', '2');
    await takeQuestion(from('1.1.1.1'));
    await takeQuestion(from('1.1.1.1'));
    expect(await takeQuestion(from('1.1.1.1'))).toBeNull();
    // The account has its own day, and the address counts toward its ceiling.
    mocks.readOptionalSession.mockResolvedValue({ userId: 'u1' });
    expect(await takeQuestion(from('1.1.1.1'))).not.toBeNull();
    expect(await takeQuestion(from('1.1.1.1'))).not.toBeNull();
    expect(await takeQuestion(from('1.1.1.1'))).toBeNull();
    mocks.readOptionalSession.mockResolvedValue(null);
    expect(await takeQuestion(from('1.1.1.1'))).toBeNull();
  });

  it('counts the IPv6 addresses of one home as one address', async () => {
    expect(addressGroup('203.0.113.9')).toBe('203.0.113.9');
    expect(addressGroup('2001:db8:12:3400:a1b2:c3d4:e5f6:789')).toBe('2001:db8:12:3400::/64');
    expect(addressGroup('2001:0DB8:0012:3400::1')).toBe('2001:db8:12:3400::/64');
    expect(addressGroup('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(addressGroup('::1')).toBe('0:0:0:0::/64');
    expect(addressGroup('2001:db8:12:3401::1')).toBe('2001:db8:12:3401::/64');
    // An IPv4 address in IPv6 form is that IPv4 address.
    expect(addressGroup('::ffff:203.0.113.9')).toBe('203.0.113.9');
    vi.stubEnv('APP_ASSISTANT_DAILY_QUESTIONS', '1');
    expect(await takeQuestion(from('2001:db8:12:3400::1'))).not.toBeNull();
    expect(await takeQuestion(from('2001:db8:12:3400:ffff:ffff:ffff:ffff'))).toBeNull();
    expect(await takeQuestion(from('2001:db8:12:3401::1'))).not.toBeNull();
  });

  it('gives back each count that it took when one count fails', async () => {
    mocks.readOptionalSession.mockResolvedValue({ userId: 'u1' });
    const multi = redis.multi.bind(redis);
    let calls = 0;
    redis.multi = () => {
      calls += 1;
      // The second count of the question fails.
      if (calls === 2) {
        const failed = {
          incrby: () => failed,
          expire: () => failed,
          exec: () => Promise.reject(new Error('redis down')),
        };
        return failed;
      }
      return multi();
    };
    await expect(takeQuestion(from('1.1.1.1'))).rejects.toThrow('count failed');
    expect([...redis.counts.values()]).toEqual([0]);
  });

  it('gives a question back, so a failed answer does not use the day', async () => {
    vi.stubEnv('APP_ASSISTANT_DAILY_QUESTIONS', '1');
    const giveBack = await takeQuestion(from('1.1.1.1'));
    expect(await takeQuestion(from('1.1.1.1'))).toBeNull();
    await giveBack?.();
    expect(await takeQuestion(from('1.1.1.1'))).not.toBeNull();
  });

  it('gives a question back to the day that took it, when the answer fails after midnight', async () => {
    vi.setSystemTime(new Date('2026-12-08T23:59:59Z'));
    const giveBack = await takeQuestion(from('1.1.1.1'));
    vi.setSystemTime(new Date('2026-12-09T00:00:02Z'));
    await giveBack?.();
    expect([...redis.counts.values()]).toEqual([0]);
    // The new day starts at zero, so it holds a whole day of questions.
    for (let n = 0; n < 15; n++) expect(await takeQuestion(from('1.1.1.1'))).not.toBeNull();
    expect(await takeQuestion(from('1.1.1.1'))).toBeNull();
  });

  it('does not limit a staff account', async () => {
    vi.stubEnv('APP_ASSISTANT_DAILY_QUESTIONS', '1');
    vi.stubEnv('APP_ASSISTANT_STAFF', 'u9');
    mocks.readOptionalSession.mockResolvedValue({ userId: 'u9' });
    for (let n = 0; n < 4; n++) expect(await takeQuestion(from('1.1.1.1'))).not.toBeNull();
    expect(redis.counts.size).toBe(0);
    expect(await askStatus('app', from('1.1.1.1'))).toEqual({ enabled: true, resting: false });
    // Staff spend counts in the day, but the day's share of the month does not rest it.
    expect(mocks.resting).toHaveBeenLastCalledWith('app', false);
    mocks.readOptionalSession.mockResolvedValue({ userId: 'u1' });
    await askStatus('app', from('1.1.1.1'));
    expect(mocks.resting).toHaveBeenLastCalledWith('app', true);
  });

  it('fails in production when the count cannot be kept, and does not call that the limit', async () => {
    mocks.getRedis.mockReturnValue(null);
    await expect(takeQuestion(from('1.1.1.1'))).rejects.toThrow('count failed');
    vi.stubEnv('VERCEL_ENV', 'preview');
    expect(await takeQuestion(from('1.1.1.1'))).not.toBeNull();
  });

  it('reports the door, the rest and the maker who used the day, each with the time', async () => {
    vi.stubEnv('APP_ASSISTANT_DAILY_QUESTIONS', '1');
    const back = '2026-12-09T00:00:00.000Z';
    expect(await askStatus('app', from('1.1.1.1'))).toEqual({ enabled: true, resting: false });
    await takeQuestion(from('1.1.1.1'));
    expect(await askStatus('app', from('1.1.1.1'))).toEqual({
      enabled: true,
      resting: false,
      limited: true,
      limit: 1,
      backAt: back,
    });
    expect(await askStatus('app', from('2.2.2.2'))).toEqual({ enabled: true, resting: false });
    // An account on that address has its own day.
    mocks.readOptionalSession.mockResolvedValue({ userId: 'u1' });
    expect(await askStatus('app', from('1.1.1.1'))).toEqual({ enabled: true, resting: false });
    await takeQuestion(from('1.1.1.1'));
    expect(await askStatus('app', from('9.9.9.9'))).toMatchObject({ limited: true, limit: 1 });
    mocks.readOptionalSession.mockResolvedValue(null);
    mocks.resting.mockResolvedValue(true);
    expect(await askStatus('app', from('2.2.2.2'))).toEqual({
      enabled: true,
      resting: true,
      backAt: back,
    });
    // The docs door has no limit for one reader.
    vi.stubEnv('DOCS_ASSISTANT_ENABLED', 'true');
    mocks.resting.mockResolvedValue(false);
    expect(await askStatus('docs', from('1.1.1.1'))).toEqual({ enabled: true, resting: false });
    vi.stubEnv('APP_ASSISTANT_ENABLED', 'false');
    expect(await askStatus('app', from('1.1.1.1'))).toEqual({ enabled: false, resting: false });
    expect(mocks.resting).toHaveBeenCalledTimes(7);
  });
});
