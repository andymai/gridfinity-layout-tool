/**
 * Questions that credits pay for, through the endpoint. The agent and the
 * ledger are stand-ins: `ledger.integration.test.ts` covers the ledger's scripts.
 */
import { jpegFile } from '../src/shared/photo/testing/photoFixtures.js';
import { randomUUID } from 'crypto';
import Anthropic from '@anthropic-ai/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { DEEP_MODEL } from './_lib/docsAsk/agent.js';
import type * as AgentModule from './_lib/docsAsk/agent.js';
import type { AgentOptions, AgentResult } from './_lib/docsAsk/agent.js';
import type * as Ledger from './_lib/credits/ledger.js';
import type * as Condense from './_lib/docsAsk/condense.js';
import { turnSignature } from './_lib/docsAsk/history.js';
import type { StoredTurn } from './_lib/docsAsk/history.js';
import { turnKey } from './_lib/docsAsk/keys.js';
import type * as Pace from './_lib/docsAsk/pace.js';
import { supporterSchema } from './_lib/agent/index.js';
import type { SupporterStatus } from './_lib/agent/index.js';
import handler from './docs-ask.js';

const mocks = vi.hoisted(() => ({
  runAgent: vi.fn(),
  condenseChat: vi.fn(),
  sendAskTrace: vi.fn(),
  sendAskRefusal: vi.fn(),
  session: { userId: 'u1' } as { userId: string } | null,
  balance: 0,
  /** What another request of the account takes of the allowance before this one does. */
  otherTakes: 0,
  holds: new Map<string, number>(),
  answers: new Map<string, number>(),
  /** The question that took the free one on Deep. */
  trial: null as string | null,
  /** What happens at the same moment as the account takes its free question. */
  meanwhile: null as (() => void) | null,
  waitCredits: vi.fn(),
  redis: new Map<string, number>(),
  deleted: [] as string[],
  /** The free pools with no money left. */
  rests: new Set<string>(),
  settleFails: false,
  address: '203.0.113.1',
  /** The pass of the account `u1`. */
  supporter: null as Ledger.Supporter | null,
}));

vi.mock('./_lib/rateLimit.js', () => {
  const add = (key: string, by: number): number => {
    mocks.redis.set(key, (mocks.redis.get(key) ?? 0) + by);
    return mocks.redis.get(key) ?? 0;
  };
  return {
    checkRateLimit: () => Promise.resolve({ allowed: true }),
    getClientIP: () => mocks.address,
    getRedis: () => ({
      set: () => Promise.resolve('OK'),
      del: (key: string) => Promise.resolve(mocks.deleted.push(key)),
      get: (key: string) => Promise.resolve(mocks.redis.get(key) ?? null),
      incrbyfloat: (key: string, by: number) => Promise.resolve(add(key, by)),
      multi: () => {
        const replies: [null, number][] = [];
        const chain = {
          incrby(key: string, by: number) {
            replies.push([null, add(key, by)]);
            return chain;
          },
          incrbyfloat(key: string, by: number) {
            replies.push([null, add(key, by)]);
            return chain;
          },
          expire: () => chain,
          exec: () => Promise.resolve(replies),
        };
        return chain;
      },
    }),
  };
});

vi.mock('./_lib/session.js', () => ({
  readOptionalSession: () => Promise.resolve(mocks.session),
}));

const moveAllowance = (by: number): number => {
  const { supporter } = mocks;
  if (supporter === null) return 0;
  const { allowanceMicroUsd: left, capMicroUsd: cap } = supporter;
  mocks.supporter = {
    ...supporter,
    allowanceMicroUsd: Math.min(cap, Math.max(0, left + by)),
  };
  return mocks.supporter.allowanceMicroUsd;
};

vi.mock('./_lib/credits/ledger.js', () => ({
  HOLD_MS: 900_000,
  supporterOf: (_redis: unknown, userId: string) =>
    Promise.resolve(userId === 'u1' ? mocks.supporter : null),
  takeAllowance: (_redis: unknown, _user: string, microUsd: number) => {
    moveAllowance(-mocks.otherTakes);
    mocks.otherTakes = 0;
    const covered = (mocks.supporter?.allowanceMicroUsd ?? 0) >= microUsd;
    if (covered) moveAllowance(-microUsd);
    return Promise.resolve(covered ? 0 : null);
  },
  spendAllowance: (_redis: unknown, _user: string, microUsd: number) =>
    Promise.resolve(moveAllowance(-microUsd)),
  addAllowance: (_redis: unknown, _user: string, microUsd: number) =>
    Promise.resolve(moveAllowance(microUsd)),
  readCredits: () => Promise.resolve(mocks.balance),
  holdCredits: (_redis: unknown, _user: string, hold: { id: string; credits: number }) => {
    if (mocks.balance < hold.credits) return Promise.resolve(false);
    mocks.balance -= hold.credits;
    mocks.holds.set(hold.id, hold.credits);
    return Promise.resolve(true);
  },
  settleCredits: (...[, , id, credits, free]: Parameters<typeof Ledger.settleCredits>) => {
    if (mocks.settleFails) return Promise.reject(new Error('down'));
    const held = mocks.holds.get(id);
    if (held === undefined) return Promise.resolve(0);
    const ends = free ? (mocks.redis.get(free.key) ?? 0) + 1 : 0;
    if (free) mocks.redis.set(free.key, ends);
    const used = free && ends <= free.limit ? 0 : credits;
    mocks.balance += held - used;
    mocks.holds.delete(id);
    if (used > 0) mocks.answers.set(id, used);
    return Promise.resolve(used);
  },
  waitCredits: mocks.waitCredits,
  hasTrial: () => Promise.resolve(mocks.trial === null),
  beginTrial: (...[, , id]: Parameters<typeof Ledger.beginTrial>) => {
    if (mocks.trial !== null) return Promise.resolve(false);
    mocks.trial = id;
    mocks.meanwhile?.();
    return Promise.resolve(true);
  },
  endTrial: (...[, , id, used, free]: Parameters<typeof Ledger.endTrial>) => {
    const ends = free ? (mocks.redis.get(free.key) ?? 0) + 1 : 0;
    if (free) mocks.redis.set(free.key, ends);
    const back = free ? ends <= free.limit : !used;
    const ended = back && mocks.trial === id;
    if (ended) mocks.trial = null;
    return Promise.resolve(ended);
  },
  giveBackAnswer: (...[, , id, times]: Parameters<typeof Ledger.giveBackAnswer>) => {
    const held = mocks.answers.get(id);
    if (held === undefined) return Promise.resolve(null);
    const count = mocks.redis.get(times.key) ?? 0;
    if (count >= times.limit) return Promise.resolve(0);
    mocks.redis.set(times.key, count + 1);
    mocks.answers.delete(id);
    mocks.balance += held;
    return Promise.resolve(held);
  },
}));

vi.mock('./_lib/docsAsk/traces.js', () => ({
  sendAskFeedback: vi.fn(),
  sendAskTrace: mocks.sendAskTrace,
  sendAskRefusal: mocks.sendAskRefusal,
}));

vi.mock('./_lib/docsAsk/agent.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AgentModule>()),
  runAgent: mocks.runAgent,
}));

vi.mock('./_lib/docsAsk/condense.js', async (importOriginal) => ({
  ...(await importOriginal<typeof Condense>()),
  condenseChat: mocks.condenseChat,
}));

vi.mock('./_lib/docsAsk/pace.js', async (importOriginal) => ({
  ...(await importOriginal<typeof Pace>()),
  askRests: (_redis: unknown, pool: string) => Promise.resolve(mocks.rests.has(pool)),
}));

vi.mock('./_lib/docsAsk/source.js', () => ({
  docsSource: () =>
    Promise.resolve({
      corpus: { version: 'test', map: '', pages: {} },
      english: {},
      labels: () => Promise.resolve({}),
      locale: (requested: string) => requested,
    }),
}));

type Events = { event: string; data: Record<string, unknown> }[];

/** `leave` in the agent's stand-in closes the response as a reader who presses Stop does. */
let leave = (): void => undefined;
let balanceAtEnd = 0;

async function send(method: string, body?: Record<string, unknown>) {
  const events: Events = [];
  const res = {
    headersSent: false,
    writableEnded: false,
    statusCode: 200,
    body: null as unknown,
    status: (code: number) => ((res.statusCode = code), res),
    json: (value: unknown) => ((res.body = value), res),
    setHeader: () => res,
    writeHead: () => ((res.headersSent = true), res),
    write(chunk: string) {
      const [, event, data] = /^event: (\w+)\ndata: (.*)\n\n$/s.exec(chunk) ?? [];
      if (event && data) events.push({ event, data: JSON.parse(data) as Record<string, unknown> });
      return true;
    },
    on: (_event: string, closed: () => void) => ((leave = closed), res),
    end: () => ((balanceAtEnd = mocks.balance), (res.writableEnded = true), res),
  };
  const req = {
    method,
    headers: { 'content-type': 'application/json' },
    query: { door: 'app' },
    body,
    on: vi.fn(),
  };
  await handler(req as unknown as VercelRequest, res as unknown as VercelResponse);
  const last = events.at(-1);
  return { status: res.statusCode, body: res.body, events, last };
}

const question = {
  op: 'ask',
  door: 'app',
  sessionId: 'abc12345-tab',
  question: 'Add a bin for M3 screws.',
  page: 'app/layout',
  locale: 'en',
  turns: [],
};
const ask = (more: Record<string, unknown>) => send('POST', { ...question, ...more });
const askDeep = () => ask({ level: 'deep', credits: 2 });

const result = (answer: string, more: Partial<AgentResult> = {}): AgentResult => ({
  answer,
  steps: [],
  links: [],
  generations: [],
  stopReason: 'end_turn',
  pending: null,
  ...more,
});
const apiError = (status: number, message = 'Refused') =>
  new Anthropic.APIError(status, { type: 'error', error: { message } }, undefined, new Headers());
const lastOptions = (): AgentOptions => mocks.runAgent.mock.calls.at(-1)?.[0] as AgentOptions;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.redis.clear();
  mocks.deleted.length = 0;
  mocks.rests.clear();
  mocks.holds.clear();
  mocks.answers.clear();
  mocks.trial = null;
  mocks.meanwhile = null;
  mocks.address = '203.0.113.1';
  mocks.session = { userId: 'u1' };
  mocks.balance = 25;
  mocks.settleFails = false;
  mocks.supporter = null;
  mocks.otherTakes = 0;
  mocks.waitCredits.mockResolvedValue(undefined);
  mocks.runAgent.mockImplementation((options: AgentOptions) => {
    // A turn without a model call gives its free question back.
    options.progress.generations.push({} as never);
    return Promise.resolve(result('Done.'));
  });
  vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
  vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
  vi.stubEnv('VERCEL_ENV', 'preview');
  vi.stubEnv('TOKEN_SALT', 'salt');
  vi.stubEnv('APP_ASSISTANT_DAILY_QUESTIONS', '1');
  vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_test');
});
afterEach(() => vi.unstubAllEnvs());

describe('a Deep question', () => {
  it('runs on the larger model for 2 credits', async () => {
    const { last } = await askDeep();
    expect(last).toMatchObject({ event: 'done', data: { level: { on: 'deep' }, paid: 2 } });
    expect(lastOptions()).toMatchObject({ model: DEEP_MODEL });
    expect(lastOptions().quick).toBeUndefined();
    expect(mocks.balance).toBe(23);
    expect(mocks.holds.size).toBe(0);
  });

  it('counts as Deep in the trace', async () => {
    mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
      // The loop writes the level of each round, and it does not know Deep.
      options.progress.level = { on: 'standard' };
      return Promise.resolve(result('Done.'));
    });
    await ask({ level: 'deep', credits: 2, analytics: true });
    expect(mocks.sendAskTrace).toHaveBeenCalledWith(
      expect.objectContaining({ level: { on: 'deep' }, credits: 2 })
    );
  });

  it('takes nothing from the free questions of the day', async () => {
    await askDeep();
    await ask({ level: 'standard' });
    expect(mocks.runAgent).toHaveBeenCalledTimes(2);
    expect(mocks.balance).toBe(23);
  });

  it.each([
    ['the reader did not agree to a price', { level: 'deep' }, 25, 'u1'],
    ['the reader saw a lower price', { level: 'deep', credits: 1 }, 25, 'u1'],
    ['the reader did not sign in', { level: 'deep', credits: 2 }, 25, null],
    ['the account has too few', { level: 'deep', credits: 2 }, 1, 'u1'],
  ])('asks no model when %s', async (_name, fields, balance, userId) => {
    mocks.balance = balance;
    mocks.session = userId === null ? null : { userId };
    const { status, body } = await ask(fields);
    expect(status).toBe(402);
    expect(body).toMatchObject({ code: 'NO_CREDITS' });
    expect(mocks.runAgent).not.toHaveBeenCalled();
    expect(mocks.balance).toBe(balance);
  });

  it('rests at the daily cap for paid questions, and keeps the credits', async () => {
    vi.stubEnv('ASK_AI_PAID_DAILY_CAP_USD', '0');
    const { status, body } = await askDeep();
    expect(status).toBe(429);
    expect(body).toMatchObject({ code: 'RESTING' });
    expect(mocks.balance).toBe(25);
  });

  it('runs while the free money rests', async () => {
    mocks.rests.add('app').add('quick');
    expect((await askDeep()).last?.event).toBe('done');
  });

  it.each([
    ['fails', () => Promise.reject(new Error('down')), 25],
    ['ends without an answer', () => Promise.resolve(result('')), 25],
    [
      'the model declines after some text',
      () => Promise.resolve(result('Here is', { stopReason: 'refusal' })),
      25,
    ],
    [
      'the daily cap ends between two rounds',
      (options: AgentOptions) => {
        options.send({ type: 'notice', code: 'resting' });
        return Promise.resolve(result('I read your layout first.', { stopReason: 'tool_use' }));
      },
      25,
    ],
    ['the model API refuses', () => Promise.reject(apiError(400)), 25],
    ['is stopped before its first word', () => (leave(), Promise.reject(new Error('aborted'))), 25],
    [
      'is stopped after its first word',
      (options: AgentOptions) => {
        options.send({ type: 'text', text: 'Here' });
        leave();
        return Promise.reject(new Error('aborted'));
      },
      23,
    ],
  ])('that %s leaves the right balance', async (_name, agent, left) => {
    mocks.runAgent.mockImplementationOnce(agent);
    await askDeep();
    expect(mocks.balance).toBe(left);
    // The panel reads the balance as soon as the response ends.
    expect(balanceAtEnd).toBe(left);
    expect(mocks.holds.size).toBe(0);
  });
});

describe('a Deep question that ends without an answer', () => {
  const stopped = () => (leave(), Promise.reject(new Error('aborted')));

  it('is free 3 times a day when the reader can cause it', async () => {
    mocks.runAgent.mockImplementation(stopped);
    for (let i = 0; i < 3; i++) await askDeep();
    expect(mocks.balance).toBe(25);
    await askDeep();
    expect(mocks.balance).toBe(23);
  });

  it('tells the reader when it was not free', async () => {
    mocks.runAgent.mockResolvedValue(result('Here is', { stopReason: 'refusal' }));
    for (let i = 0; i < 3; i++) expect((await askDeep()).last?.data).not.toHaveProperty('paid');
    expect((await askDeep()).last?.data).toMatchObject({ paid: 2 });
    expect(mocks.balance).toBe(23);
  });

  it('leaves the credits on hold, and names none, when the ledger fails', async () => {
    mocks.settleFails = true;
    mocks.runAgent.mockResolvedValue(result('Here is', { stopReason: 'refusal' }));
    expect((await askDeep()).last?.data).not.toHaveProperty('paid');
    expect([...mocks.holds.values()]).toEqual([2]);
  });

  it('is free each time when the server fails', async () => {
    mocks.runAgent.mockRejectedValue(new Error('down'));
    for (let i = 0; i < 5; i++) await askDeep();
    expect(mocks.balance).toBe(25);
  });
});

describe('a Standard question', () => {
  it('uses a free question first, and a credit only when the day is full', async () => {
    const standard = { level: 'standard', credits: 1 };
    expect((await ask(standard)).last?.data).not.toHaveProperty('paid');
    expect(mocks.balance).toBe(25);
    expect((await ask(standard)).last?.data).toMatchObject({ paid: 1 });
    expect(mocks.balance).toBe(24);
  });

  it('uses no credit that the reader did not agree to', async () => {
    await ask({ level: 'standard' });
    expect((await ask({ level: 'standard' })).status).toBe(429);
    expect(mocks.balance).toBe(25);
  });

  it('blames the free money, not the day of the maker, when that rests', async () => {
    mocks.rests.add('app');
    mocks.balance = 0;
    const { status, body } = await ask({ level: 'standard', credits: 1 });
    expect(status).toBe(429);
    expect(body).toMatchObject({ code: 'RESTING' });
  });

  it('pays before Quick answers in its place, and is free when Quick does', async () => {
    vi.stubEnv('ASK_AI_QUICK_SHARE', '100');
    await ask({ level: 'standard' });
    const { last } = await ask({ level: 'standard', credits: 1 });
    expect(last?.data).toMatchObject({ paid: 1 });
    expect(lastOptions().quick?.start).toEqual({ on: 'standard' });

    mocks.runAgent.mockResolvedValueOnce(result('Quick did.', { level: { on: 'quick' } }));
    await ask({ level: 'standard', credits: 1 });
    expect(mocks.balance).toBe(24);

    mocks.balance = 0;
    await ask({ level: 'standard', credits: 1 });
    expect(lastOptions().quick?.start).toEqual({ on: 'quick' });
  });

  it('hands out no paid trace of the photo when Quick stood in and the credit went back', async () => {
    vi.stubEnv('ASK_AI_QUICK_SHARE', '100');
    await ask({ level: 'standard' });
    const call = { id: 'toolu_b', name: 'read_photo_outlines', input: {} };
    mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
      options.progress.generations.push({} as never);
      options.send({ type: 'message', content: [{ type: 'tool_use', ...call }] } as never);
      return Promise.resolve(
        result('', { pending: { calls: [call], rounds: 1 }, level: { on: 'quick' } })
      );
    });
    const photo = {
      mediaType: 'image/jpeg',
      data: Buffer.from(jpegFile(640, 480)).toString('base64'),
    };
    const { events } = await ask({ level: 'standard', credits: 1, photo });
    const waits = events.find((e) => e.event === 'pending')?.data as {
      pending: Record<string, unknown>;
      photoTrace?: { paid: boolean };
    };
    expect(mocks.balance).toBe(25);
    expect(waits.pending).not.toHaveProperty('paid');
    // Quick gets no ticket at all, and never one that the paid budget would pay for.
    expect(waits.photoTrace?.paid ?? false).toBe(false);
  });

  it('never asks for a credit on Quick', async () => {
    vi.stubEnv('ASK_AI_QUICK_SHARE', '100');
    vi.stubEnv('APP_ASSISTANT_QUICK_DAILY_QUESTIONS', '1');
    for (let i = 0; i < 3; i++) await ask({ level: 'quick', credits: 1 });
    expect(mocks.balance).toBe(25);
  });
});

describe('credits that are left with AI_ECONOMY=v2', () => {
  beforeEach(() => {
    vi.stubEnv('AI_ECONOMY', 'v2');
    vi.stubEnv('ASK_AI_CREDITS_ENABLED', 'true');
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test');
    vi.stubEnv('STRIPE_CREDITS_PRICE_ID', 'price_test');
    vi.stubEnv('STRIPE_PASS_30_PRICE_ID', 'price_pass30');
  });

  it('pay the old prices', async () => {
    expect((await askDeep()).last?.data).toMatchObject({ paid: 2 });
    await ask({ level: 'standard' });
    const { last } = await ask({ level: 'standard', credits: 1 });
    expect(last?.data).toMatchObject({ paid: 1 });
    expect(mocks.balance).toBe(22);
  });

  it('are in the status, with no offer of more and no free question on Deep', async () => {
    expect((await send('GET')).body).toMatchObject({
      credits: { onSale: false, left: 25, open: true },
    });
    expect((await send('GET')).body).not.toHaveProperty('credits.trial');
    mocks.balance = 0;
    expect((await send('GET')).body).not.toHaveProperty('credits');
  });
});

describe('a question with AI_ECONOMY=v2', () => {
  const START = 1_500_000;
  const until = Date.now() + 30 * 24 * 60 * 60 * 1000;
  const pass = (allowanceMicroUsd = START): void => {
    mocks.supporter = { until, allowanceMicroUsd, capMicroUsd: START };
  };
  const left = (): number | undefined => mocks.supporter?.allowanceMicroUsd;
  const level = (sent: { events: Events }): unknown => sent.events[0]?.data.level;
  const costs = (usd: number, end?: Error) => async (options: AgentOptions) => {
    options.progress.generations.push({} as never);
    await options.budget.charge(usd);
    if (end) throw end;
    return result('Done.');
  };
  const statusOfPass = (value: unknown) =>
    supporterSchema.nullable().parse((value as { supporter?: unknown }).supporter);

  beforeEach(() => {
    vi.stubEnv('AI_ECONOMY', 'v2');
    vi.stubEnv('ASK_AI_QUICK_SHARE', '100');
    mocks.balance = 0;
  });

  it('is free on Standard as often as the day has questions, and then Quick answers', async () => {
    expect(level(await ask({ level: 'standard' }))).toEqual({ on: 'standard' });
    const second = await ask({ level: 'standard' });
    expect(level(second)).toEqual({ on: 'quick' });
    expect(second.last?.data.supporter).toBeNull();
  });

  it.each([
    ['is signed out', null, undefined],
    ['has no pass', 'u1', undefined],
    ['agreed to use credits, and has none', 'u1', 2],
  ])('has no Deep for a reader who %s', async (_name, userId, credits) => {
    mocks.session = userId === null ? null : { userId };
    const { status, body } = await ask({ level: 'deep', credits, analytics: true });
    expect(status).toBe(402);
    expect(body).toMatchObject({ code: 'SUPPORTERS_ONLY', supporter: null });
    expect(mocks.runAgent).not.toHaveBeenCalled();
    expect(mocks.sendAskRefusal).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'supportersOnly', level: 'deep' })
    );
  });

  describe('of a Supporter', () => {
    beforeEach(() => pass());

    const counted = (): string[] =>
      [...mocks.redis.keys()].filter((key) => key.startsWith('appAsk:'));
    const paidToday = (): unknown =>
      mocks.redis.get(`askAi:paid:${new Date().toISOString().slice(0, 10)}`);

    it('on Deep takes its cost from the allowance, and no free question', async () => {
      vi.stubEnv('ANTHROPIC_SPARE_API_KEY', 'spare-key');
      mocks.runAgent.mockImplementation(costs(0.16));
      for (let i = 1; i <= 3; i++) {
        const sent = await ask({ level: 'deep' });
        expect(level(sent)).toEqual({ on: 'deep' });
        expect(sent.last?.data).not.toHaveProperty('paid');
        expect(left()).toBeCloseTo(START - i * 160_000, -1);
      }
      expect(lastOptions().spare).toBeUndefined();
      expect(lastOptions().model).toBe(DEEP_MODEL);
      expect(counted()).toEqual([]);
      expect(paidToday()).toBeCloseTo(3 * 0.16);
    });

    it.each([0.05, 0.3])(
      'on Standard uses the free questions of the day first, then takes $%s from the allowance',
      async (usd) => {
        mocks.runAgent.mockImplementation(costs(usd));
        const free = await ask({ level: 'standard' });
        expect(level(free)).toEqual({ on: 'standard' });
        expect(free.events[0]?.data.left).toMatchObject({ standard: 0 });
        expect(left()).toBe(START);
        expect(counted()).not.toEqual([]);
        expect(paidToday()).toBeUndefined();
        for (let i = 1; i <= 2; i++) {
          const sent = await ask({ level: 'standard' });
          expect(level(sent)).toEqual({ on: 'standard' });
          expect(sent.last?.data).not.toHaveProperty('paid');
          expect(left()).toBeCloseTo(START - i * usd * 1_000_000, -1);
        }
        expect(lastOptions().model).toBeUndefined();
        expect(paidToday()).toBeCloseTo(2 * usd);
      }
    );

    it('gives a free question back to the day, and not to the allowance, when no call ran', async () => {
      mocks.runAgent.mockImplementationOnce(() => Promise.reject(apiError(500)));
      await ask({ level: 'standard' });
      expect(left()).toBe(START);
      expect((await ask({ level: 'standard' })).events[0]?.data.left).toMatchObject({
        standard: 0,
      });
      expect(left()).toBe(START);
    });

    it('answers a Quick question on Standard from the allowance when no free one is left', async () => {
      vi.stubEnv('APP_ASSISTANT_QUICK_DAILY_QUESTIONS', '1');
      mocks.runAgent.mockImplementation(costs(0.05));
      expect(level(await ask({ level: 'quick' }))).toEqual({ on: 'quick' });
      expect(level(await ask({ level: 'quick' }))).toEqual({ on: 'standard' });
      expect(left()).toBe(START);
      expect(level(await ask({ level: 'quick' }))).toEqual({ on: 'standard' });
      expect(left()).toBe(START - 50_000);
    });

    it.each([
      ['refused before it began', 0, START],
      ['that broke', 0.4, START - 400_000],
      ['that the reader stopped', 0.02, START - 20_000],
    ])('takes what the budget was charged for a call %s', async (_name, usd, expected) => {
      mocks.runAgent.mockImplementationOnce(
        usd === 0 ? () => Promise.reject(apiError(500)) : costs(usd, new Error('ended'))
      );
      await ask({ level: 'deep' });
      expect(left()).toBe(expected);
    });

    it('stays free on Quick, which counts as before', async () => {
      await ask({ level: 'quick' });
      expect(level(await ask({ level: 'quick' }))).toEqual({ on: 'quick' });
      expect(left()).toBe(START);
      expect([...mocks.redis.keys()].some((key) => key.startsWith('appAsk:person:'))).toBe(true);
    });

    it('runs while the free money rests, and on the free money while the paid one does', async () => {
      mocks.rests.add('app').add('quick');
      expect((await ask({ level: 'standard' })).last?.event).toBe('done');
      vi.stubEnv('ASK_AI_PAID_DAILY_CAP_USD', '0');
      expect((await ask({ level: 'standard' })).body).toMatchObject({ code: 'RESTING' });
      mocks.rests.clear();
      expect((await ask({ level: 'standard' })).last?.event).toBe('done');
      expect(left()).toBe(START);
    });

    it('goes on with Quick when the free questions and the allowance are used up, and says when more comes', async () => {
      pass(3);
      const first = await ask({ level: 'standard' });
      expect(level(first)).toEqual({ on: 'standard' });
      expect(statusOfPass(first.last?.data)).toMatchObject({
        until: new Date(until).toISOString(),
        allowance: { usedPercent: 99, left: 0, moreAt: expect.any(String) },
      });
      expect(level(await ask({ level: 'standard' }))).toEqual({ on: 'quick' });
      expect(left()).toBe(3);
    });

    it('does not blame the allowance for a Deep question that went lower while the paid money rests', async () => {
      pass();
      vi.stubEnv('ASK_AI_PAID_DAILY_CAP_USD', '0');
      expect(level(await ask({ level: 'deep' }))).toEqual({ on: 'standard' });
      expect(left()).toBe(START);
    });

    it('goes lower when the allowance does not cover Deep, and refuses only with no level left', async () => {
      vi.stubEnv('APP_ASSISTANT_QUICK_DAILY_QUESTIONS', '1');
      pass(100_000);
      mocks.runAgent.mockImplementation(costs(0.07));
      // 100,000 of the 200,000 that Deep needs are missing: 8 hours of the refill.
      const lowered = { from: 'deep', until: expect.any(String) };
      const asked = Date.now();
      // The round can end on another level than it began on, and the answer still says why.
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        options.progress.generations.push({} as never);
        return Promise.resolve({ ...result('Done.'), level: { on: 'quick' } });
      });
      const free = await ask({ level: 'deep' });
      expect(level(free)).toEqual({ on: 'standard', lowered });
      expect(free.last?.data.level).toEqual({ on: 'quick', lowered });
      const { until: deepAt } = (level(free) as { lowered: { until: string } }).lowered;
      expect((Date.parse(deepAt) - asked) / 3_600_000).toBeCloseTo(8, 1);
      expect(left()).toBe(100_000);
      // The allowance pays for this answer on Standard, so Deep is further away: 170,000 are missing.
      const paid = await ask({ level: 'deep' });
      expect(level(paid)).toEqual({ on: 'standard', lowered });
      const { until: later } = (level(paid) as { lowered: { until: string } }).lowered;
      expect((Date.parse(later) - Date.now()) / 3_600_000).toBeCloseTo(13.6, 1);
      expect(left()).toBe(30_000);
      expect(level(await ask({ level: 'deep' }))).toMatchObject({
        on: 'quick',
        lowered: { from: 'deep', until: expect.any(String) },
      });
      const { status, body } = await ask({ level: 'deep' });
      expect(status).toBe(429);
      expect(body).toMatchObject({ code: 'DAILY_LIMIT', limit: 2, backAt: expect.any(String) });
      expect(statusOfPass(body)?.allowance).toMatchObject({ usedPercent: 98, left: 0 });
      vi.stubEnv('ASK_AI_QUICK_SHARE', '');
      expect((await ask({ level: 'deep' })).body).toMatchObject({ limit: 1 });
    });

    it('names no time for Deep when no refill comes, as with the allowance of a gift', async () => {
      mocks.supporter = { until, allowanceMicroUsd: 100_000, capMicroUsd: START, refillUntil: 0 };
      expect(level(await ask({ level: 'deep' }))).toEqual({
        on: 'standard',
        lowered: { from: 'deep' },
      });
    });

    it('says nothing of Deep for a question that asked for Standard or got Deep', async () => {
      expect(level(await ask({ level: 'standard' }))).toEqual({ on: 'standard' });
      expect(level(await ask({ level: 'deep' }))).toEqual({ on: 'deep' });
    });

    it('says that a Deep question went lower while Quick is off, and still does not turn Quick on', async () => {
      vi.stubEnv('ASK_AI_QUICK_SHARE', '');
      pass(100_000);
      const lowered = { from: 'deep', until: expect.any(String) };
      const sent = await ask({ level: 'deep' });
      expect(level(sent)).toEqual({ on: 'standard', lowered });
      expect(sent.last?.data.level).toEqual({ on: 'standard', lowered });
      expect(lastOptions()).not.toHaveProperty('quick');
      expect(lastOptions()).not.toHaveProperty('model');
    });

    it('says that Deep went lower when another question took the allowance first', async () => {
      pass(300_000);
      mocks.otherTakes = 200_000;
      const answered = level(await ask({ level: 'deep' })) as { lowered: { until: string } };
      expect(answered).toEqual({
        on: 'standard',
        lowered: { from: 'deep', until: expect.any(String) },
      });
      // The time counts from what the other question left: 100,000 are missing.
      expect((Date.parse(answered.lowered.until) - Date.now()) / 3_600_000).toBeCloseTo(8, 1);
      expect(left()).toBe(100_000);
    });

    it('does not blame the allowance for a Deep question that went lower while the paid money rests', async () => {
      pass();
      vi.stubEnv('ASK_AI_PAID_DAILY_CAP_USD', '0');
      expect(level(await ask({ level: 'deep' }))).toEqual({ on: 'standard' });
      expect(left()).toBe(START);
    });

    it('does not turn Quick on for a Deep question that goes lower', async () => {
      vi.stubEnv('ASK_AI_QUICK_SHARE', '');
      pass(0);
      expect((await ask({ level: 'deep' })).last?.event).toBe('done');
      expect(lastOptions()).not.toHaveProperty('quick');
      expect(lastOptions()).not.toHaveProperty('model');
    });

    it('uses the credits of the account for Deep before it goes lower', async () => {
      pass(100_000);
      mocks.balance = 2;
      expect((await askDeep()).last?.data).toMatchObject({ paid: 2, level: { on: 'deep' } });
      expect(left()).toBe(100_000);
    });

    describe('that waits for the browser', () => {
      const call = { id: 'toolu_d', name: 'read_photo_outlines', input: {} };
      const photo = {
        mediaType: 'image/jpeg',
        data: Buffer.from(jpegFile(640, 480)).toString('base64'),
      };
      const waiting = async () => {
        mocks.runAgent.mockImplementationOnce(async (options: AgentOptions) => {
          options.send({ type: 'message', content: [{ type: 'tool_use', ...call }] } as never);
          await options.budget.charge(0.1);
          return result('', { pending: { calls: [call], rounds: 1 } });
        });
        return (await ask({ level: 'deep', photo })).last?.data as {
          pending: Record<string, unknown>;
          photoTrace: Record<string, unknown>;
        };
      };
      const resume = (pending: Record<string, unknown>) =>
        send('POST', {
          op: 'resume',
          door: 'app',
          sessionId: question.sessionId,
          turns: [],
          pending,
          photo,
          results: [{ callId: call.id, status: 'declined' }],
        });

      it('takes the cost of each request, and its photo trace names who pays', async () => {
        const { pending, photoTrace } = await waiting();
        expect(left()).toBe(START - 100_000);
        expect(pending.paid).toMatchObject({ credits: 0, allowance: true });
        expect(photoTrace).toMatchObject({
          paid: true,
          by: (pending.paid as { by: string }).by,
        });
        mocks.runAgent.mockImplementationOnce(costs(0.06));
        const { last } = await resume(pending);
        expect(last).toMatchObject({ event: 'done', data: { level: { on: 'deep' } } });
        expect(lastOptions()).toMatchObject({ model: DEEP_MODEL });
        expect(left()).toBe(START - 160_000);
      });

      it('goes on only as often as the allowance covers it, for many turns that wait at one time', async () => {
        const turns = [];
        for (let i = 0; i < 5; i++) turns.push((await waiting()).pending);
        pass(410_000);
        mocks.runAgent.mockClear();
        mocks.runAgent.mockImplementation(costs(0.2));
        const ends = await Promise.all(turns.map(resume));
        expect(mocks.runAgent).toHaveBeenCalledTimes(2);
        expect(left()).toBe(10_000);
        const refused = ends.filter(({ status }) => status === 429);
        expect(refused).toHaveLength(3);
        expect(refused[0]?.body).toMatchObject({
          code: 'ALLOWANCE_USED',
          backAt: expect.any(String),
          supporter: { allowance: { left: 0 } },
        });
        // The turn can go on once the allowance covers it again.
        expect(mocks.deleted.sort()).toEqual(
          turns
            .slice(2)
            .map(({ nonce }) => `docsAsk:resume:${String(nonce)}`)
            .sort()
        );
        pass();
        expect((await resume(turns[2] ?? {})).last?.event).toBe('done');
      });

      it('gives back what a request that goes on did not use of its hold', async () => {
        const { pending } = await waiting();
        pass(200_000);
        mocks.runAgent.mockImplementationOnce(costs(0.03));
        await resume(pending);
        expect(left()).toBe(170_000);
      });

      it.each([null, 'u2'])('does not go on for the account %s', async (userId) => {
        const { pending } = await waiting();
        mocks.session = userId === null ? null : { userId };
        const { status, body } = await resume(pending);
        expect(status).toBe(410);
        expect(body).toMatchObject({ code: 'EXPIRED' });
        expect(mocks.runAgent).toHaveBeenCalledTimes(1);
      });

      it('refuses an envelope that drops the allowance', async () => {
        const { pending } = await waiting();
        const { allowance: _allowance, ...paid } = pending.paid as Record<string, unknown>;
        expect((await resume({ ...pending, paid })).status).toBe(400);
      });
    });
  });

  it('has a status that names the pass, and does not rest a Supporter with the free questions', async () => {
    const status = async () => (await send('GET')).body as Record<string, unknown>;
    await ask({ level: 'standard' });
    expect(await status()).toMatchObject({ limited: true, limit: 1, supporter: null });
    pass();
    mocks.rests.add('app');
    const open = await status();
    expect(open).toMatchObject({ enabled: true, resting: false });
    expect(open).not.toHaveProperty('limited');
    expect(statusOfPass(open)).toEqual({ until: new Date(until).toISOString() });
    pass(0);
    expect(await status()).toMatchObject({ resting: true });
    vi.stubEnv('AI_ECONOMY', undefined);
    expect(await status()).not.toHaveProperty('supporter');
  });
});

describe('the count of refused questions', () => {
  const refusals = () => mocks.sendAskRefusal.mock.calls.map(([refusal]) => refusal as unknown);

  it('tells a question without the credits, on the level that it wanted', async () => {
    mocks.balance = 0;
    expect((await ask({ level: 'deep', credits: 2, analytics: true })).status).toBe(402);
    expect(refusals()).toEqual([{ code: 'noCredits', door: 'app', staff: false, level: 'deep' }]);
  });

  it('tells a full day from an empty budget', async () => {
    const standard = { level: 'standard', analytics: true };
    await ask(standard);
    expect(refusals()).toEqual([]);
    expect((await ask(standard)).body).toMatchObject({ code: 'DAILY_LIMIT' });
    mocks.rests.add('app');
    expect((await ask(standard)).body).toMatchObject({ code: 'RESTING' });
    const facts = { door: 'app', staff: false, level: 'standard' };
    expect(refusals()).toEqual([
      { code: 'dailyLimit', ...facts },
      { code: 'resting', ...facts },
    ]);
  });

  it('names no level for a panel that sent none', async () => {
    await ask({ analytics: true });
    expect((await ask({ analytics: true })).status).toBe(429);
    expect(refusals()).toEqual([{ code: 'dailyLimit', door: 'app', staff: false }]);
  });

  it('names the level that it wanted when the budget ends after the gates', async () => {
    mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
      options.send({ type: 'notice', code: 'resting' });
      return Promise.resolve(result(''));
    });
    await ask({ level: 'deep', credits: 2, analytics: true });
    expect(refusals()).toEqual([{ code: 'resting', door: 'app', staff: false, level: 'deep' }]);
  });
});

describe('a paid turn that waits for the browser', () => {
  const call = { id: 'toolu_b', name: 'read_my_layout', input: {} };

  async function waiting() {
    mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
      options.send({ type: 'message', content: [{ type: 'tool_use', ...call }] } as never);
      return Promise.resolve(result('', { pending: { calls: [call], rounds: 1 } }));
    });
    const { last } = await askDeep();
    return last?.data.pending as Record<string, unknown>;
  }

  const resume = (pending: Record<string, unknown>) =>
    send('POST', {
      op: 'resume',
      door: 'app',
      sessionId: question.sessionId,
      turns: [],
      pending,
      results: [{ callId: call.id, status: 'declined' }],
    });

  it('uses its credits once, over all of its requests', async () => {
    const pending = await waiting();
    expect(pending).toMatchObject({ paid: { credits: 2 }, level: { on: 'deep' } });
    expect(JSON.stringify(pending)).not.toContain('u1');
    expect(mocks.balance).toBe(23);
    const { last } = await resume(pending);
    expect(last).toMatchObject({ event: 'done', data: { paid: 2, level: { on: 'deep' } } });
    expect(lastOptions()).toMatchObject({ model: DEEP_MODEL });
    expect(mocks.balance).toBe(23);
  });

  it('gives them back when the server fails to go on', async () => {
    const pending = await waiting();
    mocks.runAgent.mockRejectedValueOnce(new Error('down'));
    await resume(pending);
    expect(mocks.balance).toBe(25);
  });

  it.each([
    ['400', apiError(400), 23],
    ['413', apiError(413), 23],
    ['422', apiError(422), 23],
    ['400 for its account', apiError(400, 'Your credit balance is too low'), 25],
    ['429', apiError(429), 25],
    ['500', apiError(500), 25],
    ['529', apiError(529), 25],
    ['nothing', new Anthropic.APIConnectionError({}), 25],
  ])('settles by the cause when the model API answers %s', async (_name, error, left) => {
    const pending = await waiting();
    mocks.runAgent.mockRejectedValueOnce(error);
    expect((await resume(pending)).last?.event).toBe('error');
    expect(mocks.balance).toBe(left);
    expect(balanceAtEnd).toBe(left);
    expect(mocks.holds.size).toBe(0);
  });

  it('gives them back one time when the ledger missed that it waits', async () => {
    mocks.waitCredits.mockRejectedValueOnce(new Error('down'));
    const pending = await waiting();
    mocks.runAgent.mockRejectedValueOnce(new Error('down'));
    await resume(pending);
    expect(mocks.balance).toBe(25);
    expect(mocks.holds.size).toBe(0);
  });

  it('gives them back to the account that paid, and to no other', async () => {
    const pending = await waiting();
    mocks.session = { userId: 'u2' };
    mocks.runAgent.mockRejectedValueOnce(new Error('down'));
    await resume(pending);
    expect(mocks.balance).toBe(23);
  });

  // The reader has the proposed change by then, and can cause each of these ends.
  it.each([
    ['the reader leaves', () => (leave(), Promise.reject(new Error('aborted')))],
    ['the results are too large', () => Promise.resolve(result('', { stopReason: null }))],
    ['the model declines', () => Promise.resolve(result('', { stopReason: 'refusal' }))],
  ])('keeps them when %s', async (_name, agent) => {
    const pending = await waiting();
    mocks.runAgent.mockImplementationOnce(agent);
    await resume(pending);
    expect(mocks.balance).toBe(23);
  });

  it('refuses an envelope whose price the browser changed', async () => {
    const pending = await waiting();
    const paid = pending.paid as { credits: number; by: string };
    expect((await resume({ ...pending, paid: { ...paid, credits: 9 } })).status).toBe(400);
    expect((await resume({ ...pending, paid: { ...paid, by: 'a'.repeat(64) } })).status).toBe(400);
    expect((await resume({ ...pending, paid: { ...paid, id: randomUUID() } })).status).toBe(400);
    const { paid: _paid, ...free } = pending;
    expect((await resume(free)).status).toBe(400);
  });
});

describe('the free question on Deep', () => {
  const free = () => ask({ level: 'deep' });
  const pending = { calls: [{ id: 'toolu_c', name: 'read_my_layout', input: {} }], rounds: 1 };
  const waits = (options: AgentOptions) => {
    const [call] = pending.calls;
    options.send({ type: 'message', content: [{ type: 'tool_use', ...call }] } as never);
    return Promise.resolve(result('', { pending }));
  };
  const resume = (first: { last: Events[number] | undefined }) =>
    send('POST', {
      op: 'resume',
      door: 'app',
      sessionId: question.sessionId,
      turns: [],
      pending: first.last?.data.pending,
      results: [{ callId: 'toolu_c', status: 'declined' }],
    });
  const spent = (): string[] => [...mocks.redis.keys()].filter((key) => /spend|paid/i.test(key));

  beforeEach(() => {
    mocks.balance = 0;
    vi.stubEnv('ASK_AI_CREDITS_ENABLED', 'true');
    vi.stubEnv('STRIPE_SECRET_KEY', 'sk_test');
    vi.stubEnv('STRIPE_CREDITS_PRICE_ID', 'price_test');
  });

  it('runs on the larger model one time, and the next one needs credits', async () => {
    const { last } = await free();
    expect(last).toMatchObject({ event: 'done', data: { level: { on: 'deep' } } });
    expect(last?.data).not.toHaveProperty('paid');
    expect(lastOptions()).toMatchObject({ model: DEEP_MODEL });
    expect((await free()).body).toMatchObject({ code: 'NO_CREDITS' });
    mocks.balance = 25;
    expect((await askDeep()).last?.data).toMatchObject({ paid: 2 });
    expect(mocks.balance).toBe(23);
  });

  it('goes before the credits of a reader who agreed to pay', async () => {
    mocks.balance = 25;
    await askDeep();
    expect(mocks.balance).toBe(25);
    await askDeep();
    expect(mocks.balance).toBe(23);
  });

  it('uses the money of the free questions', async () => {
    mocks.balance = 25;
    mocks.runAgent.mockImplementation(async (options: AgentOptions) => {
      await options.budget.charge(0.25);
      return result('Done.');
    });
    await askDeep();
    const first = spent();
    expect(first.length).toBeGreaterThan(0);
    expect(first.filter((key) => key.includes('paid'))).toEqual([]);
    await askDeep();
    expect(spent().filter((key) => key.includes('paid'))).not.toEqual([]);
  });

  it('runs on the spare account first, which pays for no question with credits', async () => {
    vi.stubEnv('ANTHROPIC_SPARE_API_KEY', 'spare-key');
    mocks.rests.add('app');
    mocks.balance = 25;
    await askDeep();
    expect(mocks.balance).toBe(25);
    expect(lastOptions()).toMatchObject({ model: DEEP_MODEL, spare: expect.anything() });
    await askDeep();
    expect(mocks.balance).toBe(23);
    expect(lastOptions().spare).toBeUndefined();
  });

  it.each([
    ['fails', () => Promise.reject(new Error('down')), true],
    ['ends without an answer', () => Promise.resolve(result('')), true],
    [
      'is stopped after its first word',
      (options: AgentOptions) => {
        options.send({ type: 'text', text: 'Here' });
        leave();
        return Promise.reject(new Error('aborted'));
      },
      false,
    ],
  ])('stays for later when it %s: %#', async (_name, agent, stays) => {
    mocks.runAgent.mockImplementationOnce(agent);
    await free();
    expect(mocks.trial === null).toBe(stays);
  });

  it('is used while it waits for the browser, and a failure of the server gives it back', async () => {
    mocks.runAgent.mockImplementationOnce(waits);
    const first = await free();
    expect(first.last?.data.pending).toMatchObject({ paid: { credits: 0 }, level: { on: 'deep' } });
    expect((await free()).status).toBe(402);
    mocks.runAgent.mockRejectedValueOnce(new Error('down'));
    expect((await resume(first)).last?.event).toBe('error');
    expect(mocks.trial).toBeNull();
    mocks.runAgent.mockImplementationOnce(waits);
    expect((await resume(await free())).last).toMatchObject({ event: 'done' });
    expect(lastOptions()).toMatchObject({ model: DEEP_MODEL });
    expect(mocks.trial).not.toBeNull();
  });

  it('is open for 10 questions a day, all accounts together', async () => {
    for (let i = 0; i < 10; i++) {
      mocks.address = `203.0.113.${i}`;
      expect((await free()).last?.event).toBe('done');
      mocks.trial = null;
    }
    mocks.address = '203.0.113.99';
    expect((await free()).body).toMatchObject({ code: 'NO_CREDITS' });
    expect(mocks.trial).toBeNull();
  });

  it('is open for 3 questions a day from one address, also for new accounts', async () => {
    const places = (): number[] =>
      [...mocks.redis].filter(([key]) => /^askAi:deepTrials:[\d-]+$/.test(key)).map(([, n]) => n);
    for (let i = 0; i < 3; i++) {
      mocks.session = { userId: `new${i}` };
      expect((await free()).last?.event).toBe('done');
      mocks.trial = null;
    }
    expect((await free()).body).toMatchObject({ code: 'NO_CREDITS' });
    expect((await send('GET')).body).not.toHaveProperty('credits.trial');
    expect(places()).toEqual([3]);
    mocks.address = '203.0.113.2';
    expect((await free()).last?.event).toBe('done');
    expect(places()).toEqual([4]);
  });

  it('uses no place of the day when the server fails', async () => {
    const counts = (): number[] =>
      [...mocks.redis].filter(([key]) => key.startsWith('askAi:deepTrials:')).map(([, n]) => n);
    mocks.runAgent.mockRejectedValueOnce(new Error('down'));
    await free();
    expect(counts()).toEqual([0, 0]);
    mocks.runAgent.mockImplementationOnce(waits);
    const first = await free();
    expect(counts()).toEqual([1, 1]);
    mocks.runAgent.mockRejectedValueOnce(new Error('down'));
    await resume(first);
    expect(counts()).toEqual([0, 0]);
    // The same end again finds nothing to give back.
    mocks.runAgent.mockRejectedValueOnce(new Error('down'));
    await resume(first);
    expect(counts()).toEqual([0, 0]);
    mocks.runAgent.mockImplementationOnce(() => Promise.resolve(result('')));
    await free();
    expect(counts()).toEqual([1, 1]);
  });

  it('uses one place of the day for parallel questions of one account', async () => {
    const all = await Promise.all(Array.from({ length: 5 }, free));
    expect(all.filter(({ last }) => last?.event === 'done')).toHaveLength(1);
    const day = [...mocks.redis].filter(([key]) => key.startsWith('askAi:deepTrials:'));
    expect(day.map(([, count]) => count)).toEqual([1, 1]);
  });

  it('stays for later when another account takes the last place of the day first', async () => {
    const day = new Date().toISOString().slice(0, 10);
    mocks.meanwhile = () => mocks.redis.set(`askAi:deepTrials:${day}`, 10);
    expect((await free()).body).toMatchObject({ code: 'NO_CREDITS' });
    expect(mocks.trial).toBeNull();
  });

  it('tells the panel when it is open, and to whom', async () => {
    const trial = async () => {
      const { body } = await send('GET');
      return (body as { credits?: { trial?: string } }).credits?.trial;
    };
    expect(await trial()).toBe('now');
    mocks.session = null;
    expect(await trial()).toBe('signIn');
    mocks.session = { userId: 'u1' };
    mocks.rests.add('app');
    expect(await trial()).toBeUndefined();
    mocks.rests.clear();
    await free();
    expect(await trial()).toBeUndefined();
    mocks.trial = null;
    vi.stubEnv('ASK_AI_CREDITS_ENABLED', 'false');
    mocks.balance = 1;
    expect(await trial()).toBeUndefined();
    expect((await free()).status).toBe(402);
  });
});

describe('a thumbs down', () => {
  const thumb = (traceId: unknown, more: Record<string, unknown> = {}) =>
    send('POST', {
      op: 'feedback',
      door: 'app',
      sessionId: question.sessionId,
      traceId,
      value: -1,
      ...more,
    });
  const traceOf = ({ events }: { events: Events }): unknown => events[0]?.data.traceId;

  it('gives the credits of its answer back, one time', async () => {
    const traceId = traceOf(await askDeep());
    expect(mocks.balance).toBe(23);
    expect(await thumb(traceId)).toMatchObject({ status: 200, body: { credits: 2 } });
    expect(mocks.balance).toBe(25);
    expect((await thumb(traceId)).status).toBe(204);
    expect(mocks.balance).toBe(25);
  });

  it('finds an answer that waited for the browser', async () => {
    const pending = { calls: [{ id: 'toolu_b', name: 'read_my_layout', input: {} }], rounds: 1 };
    mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
      const [call] = pending.calls;
      options.send({ type: 'message', content: [{ type: 'tool_use', ...call }] } as never);
      return Promise.resolve(result('', { pending }));
    });
    const first = await askDeep();
    expect((await thumb(traceOf(first))).status).toBe(204);
    const second = await send('POST', {
      op: 'resume',
      door: 'app',
      sessionId: question.sessionId,
      turns: [],
      pending: first.last?.data.pending,
      results: [{ callId: 'toolu_b', status: 'declined' }],
    });
    expect(traceOf(second)).toBe(traceOf(first));
    expect((await thumb(traceOf(second))).body).toEqual({ credits: 2 });
  });

  it('gives back what a question used without an answer', async () => {
    mocks.runAgent.mockImplementation(() =>
      Promise.resolve(result('Here is', { stopReason: 'refusal' }))
    );
    for (let i = 0; i < 3; i++) await askDeep();
    const fourth = await askDeep();
    expect(fourth.last?.data).toMatchObject({ paid: 2 });
    expect((await thumb(traceOf(fourth))).body).toEqual({ credits: 2 });
    expect(mocks.balance).toBe(25);
  });

  it('gives credits back 3 times a month, and then says that it does not', async () => {
    const bodies = [];
    for (let i = 0; i < 4; i++) bodies.push((await thumb(traceOf(await askDeep()))).body);
    expect(bodies).toEqual([{ credits: 2 }, { credits: 2 }, { credits: 2 }, { credits: 0 }]);
    expect(mocks.balance).toBe(23);
  });

  it.each([
    ['is a thumbs up', { value: 1 }, 'u1'],
    ['only tells the reason', { reason: 'wrong' }, 'u1'],
    ['comes from a reader who is signed out', {}, null],
  ])('gives nothing back when it %s', async (_name, more, userId) => {
    const traceId = traceOf(await askDeep());
    mocks.session = userId === null ? null : { userId };
    expect((await thumb(traceId, more)).status).toBe(204);
    expect(mocks.balance).toBe(23);
  });

  it('gives nothing back for a free question', async () => {
    const traceId = traceOf(await ask({ level: 'standard' }));
    expect((await thumb(traceId)).status).toBe(204);
    expect(mocks.balance).toBe(25);
  });
});

describe('beside the questions', () => {
  it('tells the panel of the sale and the balance', async () => {
    expect((await send('GET')).body).toMatchObject({
      credits: { onSale: false, left: 25, open: true },
    });
    mocks.balance = 0;
    expect((await send('GET')).body).not.toHaveProperty('credits');
    mocks.balance = 25;
    vi.stubEnv('STRIPE_WEBHOOK_SECRET', undefined);
    expect((await send('GET')).body).not.toHaveProperty('credits');
  });
});

describe('a chat that condenses while the free money rests', () => {
  const chat = (count: number): StoredTurn[] => {
    const turns: StoredTurn[] = [];
    for (let i = 0; i < count; i++) {
      const { question: text, page, locale } = question;
      const messages = [[{ type: 'text', text: 'Done.' }]];
      const fields = { question: text, page, locale, v: 2 as const, messages };
      const after = turns.at(-1)?.signature ?? question.sessionId;
      turns.push({ ...fields, signature: turnSignature(turnKey('app') ?? '', fields, after) });
    }
    return turns;
  };
  const condense = (count: number) =>
    send('POST', {
      op: 'compact',
      door: 'app',
      sessionId: question.sessionId,
      turns: chat(count),
    });

  beforeEach(() => {
    mocks.rests.add('app');
    mocks.condenseChat.mockResolvedValue({ ok: true, summary: {}, turns: [], used: 1 });
  });

  it('needs credits in the account, and uses none', async () => {
    expect((await condense(6)).status).toBe(200);
    expect(mocks.balance).toBe(25);
    mocks.balance = 0;
    expect((await condense(6)).body).toMatchObject({ code: 'RESTING' });
    mocks.balance = 25;
    mocks.session = null;
    expect((await condense(6)).body).toMatchObject({ code: 'RESTING' });
  });

  it('is open for a Supporter, whose allowance takes the cost', async () => {
    mocks.balance = 0;
    mocks.supporter = {
      until: Date.now() + 60_000,
      allowanceMicroUsd: 100_000,
      capMicroUsd: 1_500_000,
    };
    expect((await condense(6)).body).toMatchObject({ code: 'RESTING' });
    vi.stubEnv('AI_ECONOMY', 'v2');
    expect((await condense(6)).status).toBe(200);
    expect(mocks.supporter?.allowanceMicroUsd).toBe(100_000);
    mocks.condenseChat.mockImplementation(async (input: { accounts: AgentOptions[] }) => {
      await input.accounts[0]?.budget.charge(0.04);
      return { ok: true, summary: {}, turns: [], used: 1 };
    });
    // Only one of them fits, because each holds its cost before it starts.
    const both = await Promise.all([condense(6), condense(6)]);
    expect(both.map(({ status }) => status).sort()).toEqual([200, 429]);
    expect(mocks.supporter?.allowanceMicroUsd).toBe(60_000);
  });

  it('rests a Supporter only until the allowance covers a question again', async () => {
    vi.stubEnv('AI_ECONOMY', 'v2');
    mocks.balance = 0;
    mocks.rests.add('quick');
    const until = Date.now() + 30 * 24 * 60 * 60 * 1000;
    mocks.supporter = { until, allowanceMicroUsd: 69_000, capMicroUsd: 1_500_000 };
    const midnight = new Date(new Date().setUTCHours(24, 0, 0, 0)).toISOString();
    const replies = [await condense(6), await ask({ level: 'standard' }), await send('GET')].map(
      ({ body }) => body as { backAt: string; supporter: SupporterStatus }
    );
    for (const { backAt, supporter } of replies) {
      // 1,000 more at 300,000 a day is under 5 minutes away.
      expect(Date.parse(supporter.allowance?.moreAt ?? '') - Date.now()).toBeLessThan(300_000);
      expect(backAt).toBe([supporter.allowance?.moreAt, midnight].sort()[0]);
    }
    // The paid budget is what rests, and the refill does not bring that back.
    mocks.supporter = { until, allowanceMicroUsd: 80_000, capMicroUsd: 1_500_000 };
    vi.stubEnv('ASK_AI_PAID_DAILY_CAP_USD', '0');
    expect((await ask({ level: 'standard' })).body).toMatchObject({ backAt: midnight });
  });

  it('is open when the spare account turns out to have no credit', async () => {
    vi.stubEnv('ANTHROPIC_SPARE_API_KEY', 'spare-key');
    mocks.condenseChat.mockResolvedValueOnce({ ok: false, reason: 'resting' });
    expect((await condense(6)).status).toBe(200);
    const accounts = mocks.condenseChat.mock.calls.map(
      ([input]) => (input as { accounts: { failed?: unknown }[] }).accounts
    );
    expect(accounts.map((list) => list.map((account) => account.failed !== undefined))).toEqual([
      [true],
      [false],
    ]);
    mocks.balance = 0;
    mocks.condenseChat.mockResolvedValueOnce({ ok: false, reason: 'resting' });
    expect((await condense(6)).body).toMatchObject({ code: 'RESTING' });
    expect(mocks.condenseChat).toHaveBeenCalledTimes(3);
  });

  it('is open 5 times a day for each account', async () => {
    for (let i = 0; i < 5; i++) expect((await condense(6)).status).toBe(200);
    expect((await condense(6)).body).toMatchObject({ code: 'RESTING' });
    expect(mocks.condenseChat).toHaveBeenCalledTimes(5);
    mocks.session = { userId: 'u2' };
    expect((await condense(6)).status).toBe(200);
  });

  it('does not count when it has nothing to condense', async () => {
    for (let i = 0; i < 5; i++) {
      expect((await condense(1)).body).toMatchObject({ code: 'NOTHING_TO_CONDENSE' });
    }
    expect((await condense(6)).status).toBe(200);
  });
});
