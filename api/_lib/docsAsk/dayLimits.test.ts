import type { VercelRequest } from '@vercel/node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  getRedis: vi.fn(),
  readOptionalSession: vi.fn(),
  resting: vi.fn(),
  spareOpen: vi.fn(),
}));

vi.mock('../rateLimit.js', () => ({
  getRedis: mocks.getRedis,
  getClientIP: (req: { headers: Record<string, string> }) => req.headers['x-forwarded-for'],
}));
vi.mock('../session.js', () => ({ readOptionalSession: mocks.readOptionalSession }));
vi.mock('./spare.js', () => ({
  poolRests: async (pool: string, paced: boolean) =>
    (await mocks.resting(pool, paced)) && !(await mocks.spareOpen()),
}));

import {
  ADDRESS_ACCOUNTS,
  admit,
  askStatus,
  dailyQuestions,
  freeLeft,
  levelAsk,
  openLevels,
  questionsADay,
  restBody,
  takeQuestion,
  takeStepUp,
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

  it('has five questions a day with AI_ECONOMY=v2, unless the environment sets another number', async () => {
    vi.stubEnv('AI_ECONOMY', 'v2');
    expect(dailyQuestions()).toBe(5);
    expect(restBody('DAILY_LIMIT')).toMatchObject({ limit: 5 });
    for (let n = 0; n < 5; n++) expect(await takeQuestion(from('1.1.1.1'))).not.toBeNull();
    expect(await takeQuestion(from('1.1.1.1'))).toBeNull();
    vi.stubEnv('APP_ASSISTANT_DAILY_QUESTIONS', '7');
    expect(dailyQuestions()).toBe(7);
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

  describe('with Quick', () => {
    const reader = from('1.1.1.1');
    const wants = (level: 'quick' | 'standard', stepUp?: true) =>
      levelAsk('app', { level, stepUp });

    beforeEach(() => {
      vi.stubEnv('ASK_AI_QUICK_SHARE', '50');
      vi.stubEnv('APP_ASSISTANT_DAILY_QUESTIONS', '1');
      vi.stubEnv('APP_ASSISTANT_QUICK_DAILY_QUESTIONS', '2');
    });

    it('reads a level only at the app door, from a panel that sends one, while Quick is on', () => {
      expect(wants('quick')).toEqual({ wanted: 'quick', stepUp: false });
      expect(wants('standard', true)).toEqual({ wanted: 'standard', stepUp: true });
      expect(levelAsk('docs', { level: 'quick' })).toBeNull();
      expect(levelAsk('app', {})).toBeNull();
      vi.stubEnv('ASK_AI_QUICK_SHARE', '');
      expect(wants('quick')).toBeNull();
    });

    it('counts Quick, Standard and a step up apart, then answers on the level with room', async () => {
      const ask = async (level: 'quick' | 'standard', stepUp?: true) => {
        const asked = wants(level, stepUp);
        return (await admit(reader, asked, await openLevels('app', asked, true)))?.level;
      };
      expect(await ask('quick')).toEqual({ on: 'quick' });
      expect(await ask('standard', true)).toEqual({ on: 'standard', stepUp: 'asked' });
      expect(await ask('standard')).toEqual({ on: 'standard' });
      // Standard is used up for this reader, so Quick answers; then Quick is used up too.
      expect(await ask('standard', true)).toBeUndefined();
      expect(await ask('standard')).toEqual({ on: 'quick' });
      expect(await ask('quick')).toBeUndefined();
      expect(await ask('standard', true)).toBeUndefined();
      expect(questionsADay(wants('quick'))).toBe(3);
      expect(questionsADay(wants('standard', true))).toBe(1);
    });

    it('counts a step up that the reader did not ask for in the same day, and fails to none', async () => {
      const giveBack = await takeStepUp(reader);
      expect(await takeStepUp(reader)).toBeNull();
      await giveBack?.();
      expect(await takeStepUp(reader)).not.toBeNull();
      // One that the reader presses for then takes a question on Standard.
      const pressed = wants('standard', true);
      expect((await admit(reader, pressed, ['standard']))?.level).toEqual({
        on: 'standard',
        stepUp: 'asked',
      });
      expect(await admit(reader, wants('standard'), ['standard'])).toBeNull();
      expect(await admit(reader, pressed, ['standard'])).toBeNull();
      expect(await takeStepUp(from('2.2.2.2'))).not.toBeNull();
      vi.stubEnv('VERCEL_ENV', 'production');
      mocks.getRedis.mockReturnValue(null);
      expect(await takeStepUp(from('3.3.3.3'))).toBeNull();
    });

    it('gives a question back to the level that took it', async () => {
      const asked = wants('quick');
      const first = await admit(reader, asked, ['quick']);
      await admit(reader, asked, ['quick']);
      expect(await admit(reader, asked, ['quick'])).toBeNull();
      await first?.giveBack?.();
      expect(await admit(reader, asked, ['quick'])).not.toBeNull();
    });

    it('leaves out a level with no money, and gives a step up no other level', async () => {
      mocks.resting.mockImplementation((pool: string) => Promise.resolve(pool === 'app'));
      expect(await openLevels('app', wants('standard'), true)).toEqual(['quick']);
      expect(await openLevels('app', wants('quick'), true)).toEqual(['quick']);
      expect(await openLevels('app', wants('standard', true), true)).toEqual([]);
      expect(await openLevels('app', null, true)).toEqual([]);
    });

    it('keeps each level and each door open on the spare account', async () => {
      mocks.resting.mockResolvedValue(true);
      mocks.spareOpen.mockResolvedValue(true);
      expect(await openLevels('app', wants('standard'), true)).toEqual(['standard', 'quick']);
      expect(await openLevels('app', wants('quick'), true)).toEqual(['quick', 'standard']);
      expect(await openLevels('app', null, true)).toEqual(['standard']);
      expect(await openLevels('docs', null, true)).toEqual(['standard']);
      expect(await askStatus('app', reader)).toMatchObject({
        resting: false,
        quick: { open: true },
      });
      mocks.spareOpen.mockResolvedValue(false);
      expect(await openLevels('app', wants('standard'), true)).toEqual([]);
      expect(await openLevels('docs', null, true)).toEqual([]);
    });

    it('counts what is left on both levels, for an account also what its address has', async () => {
      vi.stubEnv('APP_ASSISTANT_DAILY_QUESTIONS', '3');
      const until = '2026-12-09T00:00:00.000Z';
      expect(await freeLeft(reader)).toEqual({ standard: 3, quick: 2, until });
      const giveBack = await takeQuestion(reader);
      await takeQuestion(reader, 'quick');
      await takeQuestion(reader, 'stepUp');
      expect(await freeLeft(reader)).toEqual({ standard: 2, quick: 1, until });
      expect(await askStatus('app', reader)).toMatchObject({
        quick: { quickADay: 2, left: { standard: 2, quick: 1, until } },
      });
      await giveBack?.();
      expect(await freeLeft(reader)).toMatchObject({ standard: 3 });

      // The address has the questions of 4 accounts. The last ones are gone here for each of them.
      for (let account = 0; account < ADDRESS_ACCOUNTS; account++) {
        mocks.readOptionalSession.mockResolvedValue({ userId: `u${account}` });
        for (let i = 0; i < (account === 0 ? 2 : 3); i++) await takeQuestion(from('3.3.3.3'));
      }
      mocks.readOptionalSession.mockResolvedValue({ userId: 'new' });
      expect(await freeLeft(from('3.3.3.3'))).toEqual({ standard: 1, quick: 2, until });
      await takeQuestion(from('3.3.3.3'));
      // This account asked one question, so the panel must not say that it used all of its own.
      const network = { standard: 0, quick: 2, until, network: true };
      expect(await freeLeft(from('3.3.3.3'))).toEqual(network);
      expect(await askStatus('app', from('3.3.3.3'))).toMatchObject({ quick: { left: network } });
      mocks.readOptionalSession.mockResolvedValue({ userId: 'u1' });
      expect(await freeLeft(from('3.3.3.3'))).toEqual({ standard: 0, quick: 2, until });
    });

    it('counts nothing for staff, while Quick is off, and for a count that it cannot read', async () => {
      vi.stubEnv('APP_ASSISTANT_STAFF', 'u9');
      mocks.readOptionalSession.mockResolvedValue({ userId: 'u9' });
      expect(await freeLeft(reader)).toBeNull();
      expect((await askStatus('app', reader)).quick).not.toHaveProperty('left');
      mocks.readOptionalSession.mockResolvedValue(null);
      await takeQuestion(reader);
      await takeQuestion(reader);
      const { get } = redis;
      redis.get = () => Promise.reject(new Error('down'));
      // An unread count must not close the door, nor count down.
      expect(await freeLeft(reader)).toMatchObject({ standard: dailyQuestions() });
      redis.get = get;
      vi.stubEnv('ASK_AI_QUICK_SHARE', '');
      expect(await freeLeft(reader)).toBeNull();
      vi.stubEnv('ASK_AI_QUICK_SHARE', '50');
      mocks.getRedis.mockReturnValue(null);
      expect(await freeLeft(reader)).toBeNull();
    });

    it('reports Quick beside the fields that a panel without levels reads', async () => {
      await takeQuestion(reader);
      expect(await askStatus('app', reader)).toMatchObject({
        limited: true,
        limit: 1,
        quick: { share: 50, open: true, standardADay: 1 },
      });
      await takeQuestion(reader, 'quick');
      await takeQuestion(reader, 'quick');
      // With both levels used up, the limit is what the refusal of a question names.
      expect(await askStatus('app', reader)).toMatchObject({
        limit: 3,
        quick: { share: 50, open: false },
      });
      mocks.resting.mockImplementation((pool: string) => Promise.resolve(pool === 'app'));
      expect(await askStatus('app', from('2.2.2.2'))).toMatchObject({
        resting: true,
        quick: { open: true },
      });
      vi.stubEnv('DOCS_ASSISTANT_ENABLED', 'true');
      expect(await askStatus('docs', reader)).not.toHaveProperty('quick');
    });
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
