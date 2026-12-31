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
import handler from './docs-ask.js';

const mocks = vi.hoisted(() => ({
  runAgent: vi.fn(),
  condenseChat: vi.fn(),
  sendAskTrace: vi.fn(),
  sendAskRefusal: vi.fn(),
  session: { userId: 'u1' } as { userId: string } | null,
  balance: 0,
  passOf: vi.fn(),
  holds: new Map<string, number>(),
  answers: new Map<string, number>(),
  /** The question that took the free one on Deep. */
  trial: null as string | null,
  /** What happens at the same moment as the account takes its free question. */
  meanwhile: null as (() => void) | null,
  waitCredits: vi.fn(),
  redis: new Map<string, number>(),
  /** The free pools with no money left. */
  rests: new Set<string>(),
  settleFails: false,
  address: '203.0.113.1',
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

vi.mock('./_lib/credits/ledger.js', () => ({
  HOLD_MS: 900_000,
  readCredits: () => Promise.resolve(mocks.balance),
  passOf: mocks.passOf,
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
  mocks.rests.clear();
  mocks.holds.clear();
  mocks.answers.clear();
  mocks.trial = null;
  mocks.meanwhile = null;
  mocks.address = '203.0.113.1';
  mocks.session = { userId: 'u1' };
  mocks.balance = 25;
  mocks.settleFails = false;
  mocks.waitCredits.mockResolvedValue(undefined);
  mocks.passOf.mockResolvedValue(null);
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

describe('with the prices of AI_ECONOMY=v2', () => {
  const pass = { until: 1_800_000_000_000 };
  const status = async () => (await send('GET')).body as { credits?: Record<string, unknown> };

  beforeEach(() => vi.stubEnv('AI_ECONOMY', 'v2'));

  it.each([
    ['5 credits', null, 5, 20],
    ['3 credits with a pass', pass, 3, 22],
    ['3 credits with a pass, also when the panel showed 5', pass, 5, 22],
  ])('a Deep question uses %s', async (_name, held, credits, left) => {
    mocks.passOf.mockResolvedValue(held);
    const { last } = await ask({ level: 'deep', credits });
    expect(last).toMatchObject({ event: 'done', data: { paid: 25 - left } });
    expect(mocks.balance).toBe(left);
  });

  it.each([
    ['the old price', null, 2],
    ['the price of a pass that ended', null, 3],
    ['less than the price with a pass', pass, 2],
  ])('a Deep question asks no model for %s', async (_name, held, credits) => {
    mocks.passOf.mockResolvedValue(held);
    const { status: code, body } = await ask({ level: 'deep', credits });
    expect(code).toBe(402);
    expect(body).toMatchObject({ code: 'NO_CREDITS' });
    expect(mocks.runAgent).not.toHaveBeenCalled();
    expect(mocks.balance).toBe(25);
  });

  it('a Standard question uses 2 credits after the free ones, and none for the old price', async () => {
    await ask({ level: 'standard' });
    expect((await ask({ level: 'standard', credits: 1 })).status).toBe(429);
    expect(mocks.balance).toBe(25);
    const { last } = await ask({ level: 'standard', credits: 2 });
    expect(last?.data).toMatchObject({ paid: 2 });
    expect(mocks.balance).toBe(23);
  });

  it('tells the panel of a pass, also when no credit is left', async () => {
    expect((await status()).credits).toEqual({ onSale: false, left: 25, open: true });
    mocks.passOf.mockResolvedValue(pass);
    expect((await status()).credits).toEqual({ onSale: false, left: 25, open: true, pass });
    mocks.balance = 0;
    expect((await status()).credits).toEqual({ onSale: false, left: 0, open: true, pass });
    mocks.session = null;
    expect((await status()).credits).toBeUndefined();
  });

  it('reads no pass while the switch is off', async () => {
    vi.stubEnv('AI_ECONOMY', undefined);
    mocks.passOf.mockResolvedValue(pass);
    await askDeep();
    expect(mocks.balance).toBe(23);
    expect((await status()).credits).toEqual({ onSale: false, left: 23, open: true });
    expect(mocks.passOf).not.toHaveBeenCalled();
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
