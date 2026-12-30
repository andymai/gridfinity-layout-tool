import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Redis } from 'ioredis';
import {
  DEFAULT_MONTHLY_BUDGET_USD,
  addAskSpend,
  askRests,
  dayShareUsd,
  daysLeftInMonth,
  monthlyBudgetUsd,
  periodOf,
  releaseAskSpend,
  reserveAskSpend,
  spendMonth,
} from './pace.js';

/** Amounts by key, with the commands that the pace sends. */
function fakeRedis(start: Record<string, number> = {}) {
  const values = new Map(Object.entries(start));
  const read = (key: string): string | null => {
    const value = values.get(key);
    return value === undefined ? null : String(value);
  };
  const add = (key: string, by: number): string => {
    values.set(key, (values.get(key) ?? 0) + by);
    return String(values.get(key));
  };
  const redis = {
    get: (key: string) => Promise.resolve(read(key)),
    multi() {
      const replies: [null, unknown][] = [];
      const chain = {
        incrbyfloat: (key: string, by: number) => (replies.push([null, add(key, by)]), chain),
        expire: () => (replies.push([null, 1]), chain),
        get: (key: string) => (replies.push([null, read(key)]), chain),
        exec: () => Promise.resolve(replies),
      };
      return chain;
    },
  };
  return { redis: redis as unknown as Redis, value: (key: string) => values.get(key) ?? 0 };
}

const NOW = new Date('2026-12-22T15:00:00Z');
const DAY = '2026-12-22';
const MONTH = 'askAi:spend:2026-12';

describe('the day share of the monthly budget', () => {
  it('counts the days left in a UTC month, today included', () => {
    expect(daysLeftInMonth(NOW)).toBe(10);
    expect(daysLeftInMonth(new Date('2026-12-31T23:59:59Z'))).toBe(1);
    expect(daysLeftInMonth(new Date('2027-01-01T00:00:00Z'))).toBe(31);
    expect(daysLeftInMonth(new Date('2027-02-01T12:00:00Z'))).toBe(28);
    expect(daysLeftInMonth(new Date('2028-02-01T12:00:00Z'))).toBe(29);
    expect(spendMonth(NOW)).toBe('2026-12');
  });

  it('gives a day twice an even share of what is left, and never more than is left', () => {
    expect(dayShareUsd(300, 0, 30)).toBeCloseTo(20);
    // A quiet month leaves more for each later day.
    expect(dayShareUsd(300, 100, 10)).toBeCloseTo(40);
    expect(dayShareUsd(300, 280, 1)).toBeCloseTo(20);
    expect(dayShareUsd(300, 280, 2)).toBeCloseTo(20);
    expect(dayShareUsd(300, 310, 5)).toBe(0);
    // The month key starts empty on a day that the doors already spent in.
    expect(dayShareUsd(300, -4, 10)).toBeCloseTo(60);
  });

  it('reads the budget from the environment, with a default for a value that is not a positive number', () => {
    vi.stubEnv('ASK_AI_MONTHLY_BUDGET_USD', '450');
    expect(monthlyBudgetUsd()).toBe(450);
    for (const value of ['', '0', '-5', 'many']) {
      vi.stubEnv('ASK_AI_MONTHLY_BUDGET_USD', value);
      expect(monthlyBudgetUsd()).toBe(DEFAULT_MONTHLY_BUDGET_USD);
    }
    vi.unstubAllEnvs();
  });
});

describe('the paced spend of Ask AI', () => {
  beforeEach(() => {
    vi.stubEnv('ASK_AI_MONTHLY_BUDGET_USD', '300');
    vi.stubEnv('APP_ASSISTANT_DAILY_CAP_USD', '20');
    vi.stubEnv('DOCS_ASSISTANT_DAILY_CAP_USD', '5');
  });
  afterEach(() => vi.unstubAllEnvs());

  // 10 days left and 200 spent before today: the day's share is 2 * 100 / 10 = 20.
  const busy = (app: number, docs: number) => ({
    [`appAsk:spend:${DAY}`]: app,
    [`docsAsk:spend:${DAY}`]: docs,
    [MONTH]: 200 + app + docs,
  });

  it("rests a paced asker at the day's share of both doors, and a staff account only at the door's cap", async () => {
    const day = fakeRedis(busy(16, 4));
    expect(await askRests(day.redis, 'app', true, NOW)).toBe(true);
    expect(await askRests(day.redis, 'docs', true, NOW)).toBe(true);
    expect(await askRests(day.redis, 'app', false, NOW)).toBe(false);
    const under = fakeRedis(busy(15.9, 4));
    expect(await askRests(under.redis, 'app', true, NOW)).toBe(false);
    // The docs door's own cap holds for staff too.
    const docs = fakeRedis(busy(0, 5));
    expect(await askRests(docs.redis, 'docs', false, NOW)).toBe(true);
    expect(await askRests(docs.redis, 'app', false, NOW)).toBe(false);
  });

  it('holds the money in the day and the month, and gives both back when the share is used', async () => {
    const day = fakeRedis(busy(15, 4));
    const held = await reserveAskSpend(day.redis, 1, 'app', true, NOW);
    expect(held).toEqual({ day: DAY, month: '2026-12', usd: 1 });
    expect(day.value(`appAsk:spend:${DAY}`)).toBeCloseTo(16);
    expect(day.value(MONTH)).toBeCloseTo(220);
    // Both doors now hold 20 of the 20 share.
    expect(await reserveAskSpend(day.redis, 0.5, 'docs', true, NOW)).toBeNull();
    expect(day.value(`docsAsk:spend:${DAY}`)).toBeCloseTo(4);
    expect(day.value(MONTH)).toBeCloseTo(220);
    expect(await reserveAskSpend(day.redis, 0.5, 'app', false, NOW)).not.toBeNull();
    expect(day.value(MONTH)).toBeCloseTo(220.5);
  });

  describe('with Quick', () => {
    beforeEach(() => vi.stubEnv('ASK_AI_QUICK_SHARE', '50'));

    it('ends Quick at its own cap, and for a paced asker with the month', async () => {
      const quick = (own: number, month: number) =>
        fakeRedis({ [`appAsk:quickSpend:${DAY}`]: own, [MONTH]: month }).redis;
      expect(await askRests(quick(4.9, 299), 'quick', true, NOW)).toBe(false);
      expect(await askRests(quick(5, 100), 'quick', false, NOW)).toBe(true);
      expect(await askRests(quick(1, 300), 'quick', true, NOW)).toBe(true);
      expect(await askRests(quick(1, 300), 'quick', false, NOW)).toBe(false);
      vi.stubEnv('APP_ASSISTANT_QUICK_DAILY_CAP_USD', '8');
      expect(await askRests(quick(5, 100), 'quick', true, NOW)).toBe(false);
    });

    it('keeps money for Quick on each day left, which the doors cannot spend', async () => {
      // 200 spent before today and 10 days left: Quick keeps 30, so the share is 2 * 70 / 10 = 14.
      expect(await askRests(fakeRedis(busy(13.9, 0)).redis, 'app', true, NOW)).toBe(false);
      expect(await askRests(fakeRedis(busy(14, 0)).redis, 'app', true, NOW)).toBe(true);
      expect(await askRests(fakeRedis(busy(14, 0)).redis, 'app', false, NOW)).toBe(false);
      vi.stubEnv('ASK_AI_QUICK_SHARE', '');
      expect(await askRests(fakeRedis(busy(14, 0)).redis, 'app', true, NOW)).toBe(false);
    });

    it('keeps no more for a day than Quick may spend in it', async () => {
      vi.stubEnv('APP_ASSISTANT_QUICK_DAILY_CAP_USD', '1');
      // Quick keeps 10 of the 100 left, so the share is 2 * 90 / 10 = 18.
      expect(await askRests(fakeRedis(busy(17.9, 0)).redis, 'app', true, NOW)).toBe(false);
      expect(await askRests(fakeRedis(busy(18, 0)).redis, 'app', true, NOW)).toBe(true);
    });

    it('ends every door with the month when Quick spent more than its kept part', async () => {
      const last = new Date('2026-12-31T10:00:00Z');
      const spent = (month: number) =>
        fakeRedis({
          'appAsk:quickSpend:2026-12-31': 5,
          'appAsk:spend:2026-12-31': 1,
          [MONTH]: month,
        }).redis;
      for (const pool of ['app', 'docs', 'quick'] as const) {
        expect(await askRests(spent(300), pool, false, last)).toBe(pool === 'quick');
        expect(await askRests(spent(300), pool, true, last)).toBe(true);
      }
      expect(await askRests(spent(299), 'app', true, last)).toBe(false);
    });

    it('leaves money for the doors on the first day of a month with a small budget', async () => {
      const first = new Date('2026-12-01T10:00:00Z');
      for (const budget of ['5', '50', '90']) {
        vi.stubEnv('ASK_AI_MONTHLY_BUDGET_USD', budget);
        expect(await askRests(fakeRedis({}).redis, 'app', true, first)).toBe(false);
        expect(await askRests(fakeRedis({}).redis, 'docs', true, first)).toBe(false);
      }
    });

    it("counts Quick's spend in the month, and not in the day's share of the doors", async () => {
      const day = fakeRedis({
        ...busy(13.9, 0),
        [`appAsk:quickSpend:${DAY}`]: 4,
        [MONTH]: 217.9,
      });
      expect(await askRests(day.redis, 'app', true, NOW)).toBe(false);
      expect(await reserveAskSpend(day.redis, 0.02, 'quick', true, NOW)).not.toBeNull();
      expect(day.value(`appAsk:quickSpend:${DAY}`)).toBeCloseTo(4.02);
      expect(day.value(`appAsk:spend:${DAY}`)).toBeCloseTo(13.9);
      expect(day.value(MONTH)).toBeCloseTo(217.92);
      expect(await reserveAskSpend(day.redis, 0.5, 'app', true, NOW)).not.toBeNull();
      expect(await reserveAskSpend(day.redis, 0.5, 'docs', true, NOW)).toBeNull();
    });
  });

  it("refuses at the door's cap for every asker", async () => {
    const day = fakeRedis({ [`appAsk:spend:${DAY}`]: 20, [MONTH]: 20 });
    expect(await reserveAskSpend(day.redis, 0.5, 'app', false, NOW)).toBeNull();
    expect(day.value(`appAsk:spend:${DAY}`)).toBe(20);
    expect(day.value(MONTH)).toBe(20);
  });

  it('charges the day and the month, and a call across midnight charges and releases in the period that held it', async () => {
    const day = fakeRedis();
    await addAskSpend(day.redis, 1.25, 'docs', periodOf(NOW));
    await addAskSpend(day.redis, 0, 'docs', periodOf(NOW));
    expect(day.value(`docsAsk:spend:${DAY}`)).toBeCloseTo(1.25);
    expect(day.value(MONTH)).toBeCloseTo(1.25);
    const late = new Date('2026-12-31T23:59:59Z');
    const held = await reserveAskSpend(day.redis, 0.5, 'docs', true, late);
    expect(held).toEqual({ day: '2026-12-31', month: '2026-12', usd: 0.5 });
    if (held === null) return;
    await addAskSpend(day.redis, 0.25, 'docs', held);
    await releaseAskSpend(day.redis, held, 'docs');
    expect(day.value('docsAsk:spend:2026-12-31')).toBeCloseTo(0.25);
    expect(day.value(MONTH)).toBeCloseTo(1.5);
    expect(day.value('docsAsk:spend:2027-01-01')).toBe(0);
    expect(day.value('askAi:spend:2027-01')).toBe(0);
  });

  it('throws when a charge or a release does not write, so the caller logs it', async () => {
    const failing = (reply: [Error | null, unknown][] | null): Redis => {
      const chain = {
        incrbyfloat: () => chain,
        expire: () => chain,
        get: () => chain,
        exec: () => Promise.resolve(reply),
      };
      return { multi: () => chain } as unknown as Redis;
    };
    const held = { day: DAY, month: '2026-12', usd: 0.5 };
    await expect(releaseAskSpend(failing(null), held, 'app')).rejects.toThrow('aborted');
    const readonly: [Error | null, unknown][] = [
      [null, '1'],
      [new Error('READONLY'), null],
    ];
    await expect(releaseAskSpend(failing(readonly), held, 'app')).rejects.toThrow('READONLY');
    await expect(addAskSpend(failing(readonly), 0.5, 'app', periodOf(NOW))).rejects.toThrow(
      'READONLY'
    );
  });

  it('still refuses when the release of a refused hold fails', async () => {
    const day = fakeRedis({ [`appAsk:spend:${DAY}`]: 20, [MONTH]: 20 });
    const multi = day.redis.multi.bind(day.redis);
    let calls = 0;
    vi.spyOn(day.redis, 'multi').mockImplementation(() => {
      calls += 1;
      if (calls === 1) return multi();
      const chain = { incrbyfloat: () => chain, exec: () => Promise.resolve(null) };
      return chain as unknown as ReturnType<Redis['multi']>;
    });
    expect(await reserveAskSpend(day.redis, 0.5, 'app', false, NOW)).toBeNull();
    expect(calls).toBe(2);
  });
});
