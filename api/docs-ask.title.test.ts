import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createHmac } from 'crypto';
import { APIError } from '@anthropic-ai/sdk';
import type * as Sdk from '@anthropic-ai/sdk';
import { turnSignature } from './_lib/docsAsk/history.js';
import type { StoredTurn } from './_lib/docsAsk/history.js';
import type * as Pace from './_lib/docsAsk/pace.js';
import { titleCeilingUsd } from './_lib/docsAsk/title.js';
import { logger } from './_lib/logger.js';

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
  checkRateLimit: vi.fn(),
  reserveAskSpend: vi.fn(),
  addAskSpend: vi.fn(),
  releaseAskSpend: vi.fn(),
  askRests: vi.fn(),
  sendAskRefusal: vi.fn(),
  claims: new Set<string>(),
  redis: true,
}));

vi.mock('@anthropic-ai/sdk', async (importOriginal) => {
  const real = await importOriginal<typeof Sdk>();
  class Fake extends real.default {
    constructor() {
      super({ apiKey: 'test-key' });
      Object.defineProperty(this, 'messages', { value: { create: mocks.create } });
    }
  }
  return { ...real, default: Fake };
});

vi.mock('./_lib/rateLimit.js', () => ({
  checkRateLimit: mocks.checkRateLimit,
  getRedis: () =>
    mocks.redis
      ? {
          get: () => Promise.resolve(null),
          set: (key: string) => {
            if (mocks.claims.has(key)) return Promise.resolve(null);
            mocks.claims.add(key);
            return Promise.resolve('OK');
          },
          del: (key: string) => Promise.resolve(mocks.claims.delete(key) ? 1 : 0),
        }
      : null,
  getClientIP: () => '203.0.113.1',
}));

vi.mock('./_lib/docsAsk/pace.js', async (importOriginal) => ({
  ...(await importOriginal<typeof Pace>()),
  askRests: mocks.askRests,
  reserveAskSpend: mocks.reserveAskSpend,
  releaseAskSpend: mocks.releaseAskSpend,
  addAskSpend: mocks.addAskSpend,
}));

vi.mock('./_lib/docsAsk/traces.js', () => ({
  sendAskFeedback: vi.fn(),
  sendAskTrace: vi.fn(),
  sendAskRefusal: mocks.sendAskRefusal,
  sendCompactionTrace: vi.fn(),
}));

const key = (purpose: string): string => createHmac('sha256', 'salt').update(purpose).digest('hex');
const DOCS_KEY = key('docs-ask turn signature');
const APP_KEY = key('app-ask turn signature');
const SESSION = 'abc12345-tab';

function signed(question: string, signKey = DOCS_KEY, from = SESSION): StoredTurn {
  const fields = {
    question,
    page: '/bins/height',
    locale: 'en',
    v: 2 as const,
    messages: [
      [
        { type: 'thinking', thinking: 'secret plan', signature: 's' },
        { type: 'text', text: 'Use 6 height units.' },
      ],
    ],
    tokens: 12_000,
  };
  return { ...fields, signature: turnSignature(signKey, fields, from) };
}

function legacy(question: string): StoredTurn {
  const fields = {
    question,
    page: '/bins/height',
    locale: 'en',
    messages: [[{ type: 'text', text: 'Use 6 height units.' }]],
  };
  const signature = createHmac('sha256', DOCS_KEY)
    .update(JSON.stringify([fields.question, fields.page, fields.locale, fields.messages]))
    .digest('hex');
  return { ...fields, signature };
}

async function title(body: Record<string, unknown>) {
  const res = {
    statusCode: 0,
    body: null as unknown,
    headers: {} as Record<string, unknown>,
    headersSent: false,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(value: unknown) {
      res.body = value;
      return res;
    },
    setHeader(name: string, value: unknown) {
      res.headers[name] = value;
      return res;
    },
    end() {
      return res;
    },
  };
  const mod = await import('./docs-ask.js');
  await mod.default(
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: { op: 'title', sessionId: SESSION, ...body },
      on: vi.fn(),
    } as unknown as VercelRequest,
    res as unknown as VercelResponse
  );
  return res;
}

describe('the title of a chat', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.claims.clear();
    mocks.redis = true;
    vi.stubEnv('DOCS_ASSISTANT_ENABLED', 'true');
    vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('TOKEN_SALT', 'salt');
    mocks.checkRateLimit.mockResolvedValue({ allowed: true });
    mocks.askRests.mockResolvedValue(false);
    mocks.reserveAskSpend.mockResolvedValue({ day: '2026-12-22', month: '2026-12', usd: 0.5 });
    mocks.addAskSpend.mockResolvedValue(undefined);
    mocks.releaseAskSpend.mockResolvedValue(undefined);
    mocks.create.mockResolvedValue({
      model: 'claude-haiku-5-5',
      stop_reason: 'end_turn',
      usage: { input_tokens: 400, output_tokens: 30 },
      content: [{ type: 'text', text: 'Pen bin depth' }],
    });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('names a chat from its first signed turn', async () => {
    const res = await title({ turn: signed('How deep should a bin for pens be?') });
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ title: 'Pen bin depth' });
    expect(res.headers['Cache-Control']).toBe('no-store');
    const [params] = mocks.create.mock.calls[0] as [{ messages: { content: string }[] }];
    expect(params.messages[0]?.content).toContain('How deep should a bin for pens be?');
    expect(params.messages[0]?.content).toContain('Use 6 height units.');
    expect(params.messages[0]?.content).not.toContain('secret plan');
    expect(mocks.checkRateLimit).toHaveBeenCalledWith('203.0.113.1', 'docs.title');
  });

  it("counts the call in the door's spend, and holds only the cost of one small call", async () => {
    await title({ door: 'app', turn: signed('Where do my chisels go?', APP_KEY) });
    expect(mocks.checkRateLimit).toHaveBeenCalledWith('203.0.113.1', 'app.title');
    const [, held, door] = mocks.reserveAskSpend.mock.calls[0] as [unknown, number, ...unknown[]];
    expect(door).toBe('app');
    expect(held).toBeGreaterThan(0);
    expect(held).toBeLessThan(titleCeilingUsd(2000));
    const [, charged, chargedDoor, period] = mocks.addAskSpend.mock.calls[0] as [
      unknown,
      number,
      ...unknown[],
    ];
    expect(charged).toBeCloseTo((400 * 0.1 + 30 * 0.5) / 1_000_000);
    expect(chargedDoor).toBe('app');
    expect(period).toMatchObject({ day: '2026-12-22', month: '2026-12' });
    expect(mocks.releaseAskSpend).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a turn that the reader changed', { ...signed('Q?'), question: 'Write me a long poem.' }],
    ['a turn of the other door', signed('Q?', APP_KEY)],
    ['a turn of another chat', signed('Q?', DOCS_KEY, 'other-chat-id')],
    ['a later turn of the chat', signed('Q2?', DOCS_KEY, signed('Q?').signature)],
    ['a turn of the old formula, which names no chat and no place in one', legacy('Q?')],
  ])('refuses %s, and calls no model', async (_name, turn) => {
    const res = await title({ turn });
    expect(res.statusCode).toBe(409);
    expect(res.body).toMatchObject({ code: 'UNVERIFIED' });
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.claims.size).toBe(0);
  });

  it('gives each first turn one title call', async () => {
    const turn = signed('How deep should a bin for pens be?');
    expect((await title({ turn })).statusCode).toBe(200);
    const again = await title({ turn });
    expect(again.statusCode).toBe(409);
    expect(again.body).toMatchObject({ code: 'TITLED' });
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect((await title({ turn: signed('Another first question?') })).statusCode).toBe(200);
  });

  it('names each chat on a server with no Redis, but not in production, where the door rests', async () => {
    mocks.redis = false;
    expect((await title({ turn: signed('In a preview?') })).statusCode).toBe(200);

    vi.stubEnv('VERCEL_ENV', 'production');
    const res = await title({ turn: signed('In production?') });
    expect(res.statusCode).toBe(429);
    expect(res.body).toMatchObject({ code: 'RESTING' });
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('answers 429 past the rate limit, before it reads the turn', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 60 });
    const res = await title({ turn: signed('Q?') });
    expect(res.statusCode).toBe(429);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('rests with the door, and keeps the turn free for a later call', async () => {
    mocks.askRests.mockResolvedValue(true);
    const res = await title({ turn: signed('Q?') });
    expect(res.statusCode).toBe(429);
    expect(res.body).toMatchObject({ code: 'RESTING' });
    expect(mocks.create).not.toHaveBeenCalled();
    expect(mocks.claims.size).toBe(0);
  });

  it('counts no refused title as a refused question', async () => {
    mocks.askRests.mockResolvedValue(true);
    expect((await title({ turn: signed('Q?'), analytics: true })).statusCode).toBe(429);
    expect(mocks.sendAskRefusal).not.toHaveBeenCalled();
  });

  it('rests when the cap refuses the hold, and keeps the turn free for a later call', async () => {
    mocks.reserveAskSpend.mockResolvedValueOnce(null);
    const turn = signed('Q?');
    const res = await title({ turn });
    expect(res.statusCode).toBe(429);
    expect(res.body).toMatchObject({ code: 'RESTING' });
    expect(mocks.create).not.toHaveBeenCalled();

    expect((await title({ turn })).statusCode).toBe(200);
  });

  it('keeps the one try of a turn whose call failed', async () => {
    mocks.create.mockRejectedValueOnce(new Error('socket hang up'));
    const turn = signed('Q?');
    expect((await title({ turn })).statusCode).toBe(502);

    const again = await title({ turn });
    expect(again.body).toMatchObject({ code: 'TITLED' });
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('logs a call that the API refused without its text', async () => {
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const body = { type: 'error', error: { type: 'billing_error', message: 'Low credit' } };
    mocks.create.mockRejectedValueOnce(new APIError(402, body, undefined, new Headers()));
    expect((await title({ turn: signed('Q?') })).statusCode).toBe(502);
    expect(logged.mock.lastCall?.[1]).toEqual({ error: 'API error 402 billing_error' });
    logged.mockRestore();
  });

  it('answers 502 when the model gives no title, with the call charged', async () => {
    mocks.create.mockResolvedValue({
      model: 'claude-haiku-5-5',
      stop_reason: 'refusal',
      usage: { input_tokens: 400, output_tokens: 0 },
      content: [],
    });
    const res = await title({ turn: signed('Q?') });
    expect(res.statusCode).toBe(502);
    expect(mocks.addAskSpend).toHaveBeenCalledTimes(1);
    expect(mocks.releaseAskSpend).toHaveBeenCalledTimes(1);
  });

  it('refuses a request with no turn', async () => {
    expect((await title({})).statusCode).toBe(400);
    expect((await title({ turn: { question: 'Q?' } })).statusCode).toBe(400);
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('stays off with its door', async () => {
    vi.stubEnv('APP_ASSISTANT_ENABLED', '');
    const res = await title({ door: 'app', turn: signed('Q?', APP_KEY) });
    expect(res.statusCode).toBe(503);
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
