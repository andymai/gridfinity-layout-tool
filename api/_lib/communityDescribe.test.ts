import type Anthropic from '@anthropic-ai/sdk';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCALE_NAMES } from './docsAsk/prompt.js';
import { costUsd } from './docsAsk/spend.js';
import { communityDescribeSpendKey } from './redisKeys.js';

const mocks = vi.hoisted(() => ({
  checkRateLimit: vi.fn(),
  getRedis: vi.fn(),
}));

vi.mock('./rateLimit.js', () => ({
  checkRateLimit: mocks.checkRateLimit,
  getRedis: mocks.getRedis,
  getClientIP: () => '203.0.113.1',
}));

import {
  DESCRIBE_LANGUAGES,
  DESCRIBE_MODEL,
  DESCRIBE_PROMPT,
  describeInput,
  handleDescribe,
} from './communityDescribe.js';

class FakeRedis {
  strings = new Map<string, number>();
  failGet = false;
  failExecAt = -1;
  failCommandAt = -1;
  execs = 0;

  async get(key: string): Promise<string | null> {
    if (this.failGet) throw new Error('redis down');
    const value = this.strings.get(key);
    return value === undefined ? null : String(value);
  }

  async incrbyfloat(key: string, by: number): Promise<string> {
    const next = (this.strings.get(key) ?? 0) + by;
    this.strings.set(key, next);
    return String(next);
  }

  multi() {
    const steps: Array<() => Promise<unknown>> = [];
    const chain = {
      incrbyfloat: (key: string, by: number) => {
        steps.push(() => this.incrbyfloat(key, by));
        return chain;
      },
      expire: () => {
        steps.push(async () => 1);
        return chain;
      },
      exec: async () => {
        const exec = this.execs++;
        if (exec === this.failExecAt) throw new Error('redis write failed');
        if (exec === this.failCommandAt)
          return steps.map((): [Error, null] => [new Error('OOM command not allowed'), null]);
        const results: Array<[null, unknown]> = [];
        for (const step of steps) results.push([null, await step()]);
        return results;
      },
    };
    return chain;
  }
}

const usage = { input_tokens: 300, output_tokens: 60 };
const GOOD =
  'Ein 2×3×6-Behälter mit Fächern für Inbusschlüssel. Jedes Fach hält eine Größe getrennt.';

function client(text: string = GOOD, stop = 'end_turn') {
  const create = vi.fn((_params: unknown, _options?: unknown) =>
    Promise.resolve({
      model: DESCRIBE_MODEL,
      stop_reason: stop,
      usage,
      content: [{ type: 'text', text }],
    })
  );
  return { create, fake: { messages: { create } } as unknown as Anthropic };
}

const body = {
  locale: 'de',
  holds: 'Inbusschlüssel',
  facts: {
    kind: 'bin',
    gridSize: '2×3×6',
    millimetres: '84 × 126 × 42 mm',
    techniques: ['compartments'],
  },
};

function response() {
  const res = {
    _status: 0,
    _body: undefined as unknown,
    headers: {} as Record<string, string>,
    status(code: number) {
      res._status = code;
      return res;
    },
    json(payload: unknown) {
      res._body = payload;
      return res;
    },
    setHeader(name: string, value: string) {
      res.headers[name] = value;
      return res;
    },
  };
  return res;
}

async function post(
  payload: unknown,
  fake: Anthropic,
  headers: Record<string, string> = {
    host: 'gridfinitylayouttool.com',
    'content-type': 'application/json',
  }
) {
  const res = response();
  const req = { method: 'POST', query: { describe: '1' }, headers, body: payload };
  await handleDescribe(
    req as unknown as VercelRequest,
    res as unknown as VercelResponse,
    () => fake
  );
  return res;
}

const day = new Date().toISOString().slice(0, 10);
let redis: FakeRedis;

beforeEach(() => {
  redis = new FakeRedis();
  mocks.getRedis.mockReturnValue(redis);
  mocks.checkRateLimit.mockResolvedValue({ allowed: true, remaining: 19, resetAt: 0 });
  process.env.COMMUNITY_DESCRIBE_ENABLED = 'true';
  process.env.ANTHROPIC_API_KEY = 'test-key';
  delete process.env.COMMUNITY_DESCRIBE_DAILY_CAP_USD;
});

afterEach(() => {
  delete process.env.COMMUNITY_DESCRIBE_ENABLED;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.COMMUNITY_DESCRIBE_DAILY_CAP_USD;
  vi.clearAllMocks();
});

describe('handleDescribe', () => {
  it('answers 503 while the switch is off or the key is missing', async () => {
    const { create, fake } = client();
    delete process.env.COMMUNITY_DESCRIBE_ENABLED;
    expect((await post(body, fake))._status).toBe(503);
    process.env.COMMUNITY_DESCRIBE_ENABLED = 'true';
    delete process.env.ANTHROPIC_API_KEY;
    expect((await post(body, fake))._status).toBe(503);
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses a request from another origin', async () => {
    const { create, fake } = client();
    const res = await post(body, fake, {
      host: 'gridfinitylayouttool.com',
      origin: 'https://evil.example',
      'content-type': 'application/json',
    });
    expect(res._status).toBe(403);
    expect(create).not.toHaveBeenCalled();
  });

  it('answers 415 for a body that is not JSON', async () => {
    const { create, fake } = client();
    const res = await post(body, fake, {
      host: 'gridfinitylayouttool.com',
      'content-type': 'text/plain',
    });
    expect(res._status).toBe(415);
    expect(create).not.toHaveBeenCalled();
  });

  it('answers 503 with no call when the spend counter cannot be read', async () => {
    redis.failGet = true;
    const { create, fake } = client();
    expect((await post(body, fake))._status).toBe(503);
    expect(create).not.toHaveBeenCalled();
  });

  it('keeps the reserve when writing the real cost fails', async () => {
    redis.failExecAt = 1;
    const res = await post(body, client().fake);
    expect(res._status).toBe(200);
    expect(redis.strings.get(communityDescribeSpendKey(day))).toBeGreaterThan(0);
  });

  it('keeps the reserve when the cost write resolves with a command error', async () => {
    redis.failCommandAt = 1;
    const res = await post(body, client().fake);
    expect(res._status).toBe(200);
    expect(redis.strings.get(communityDescribeSpendKey(day))).toBeGreaterThan(0);
  });

  it('keeps the reserve when the reported usage gives no finite cost', async () => {
    const create = vi.fn(() =>
      Promise.resolve({
        model: DESCRIBE_MODEL,
        stop_reason: 'end_turn',
        usage: { input_tokens: Number.NaN, output_tokens: 60 },
        content: [{ type: 'text', text: GOOD }],
      })
    );
    const res = await post(body, { messages: { create } } as unknown as Anthropic);
    expect(res._status).toBe(200);
    expect(redis.strings.get(communityDescribeSpendKey(day))).toBeGreaterThan(0);
  });

  it('answers 429 over the hourly limit', async () => {
    mocks.checkRateLimit.mockResolvedValue({ allowed: false, retryAfterSeconds: 30 });
    const { fake } = client();
    expect((await post(body, fake))._status).toBe(429);
    expect(mocks.checkRateLimit).toHaveBeenCalledWith('203.0.113.1', 'community.describe');
  });

  it.each([
    ['a holds line over 120 characters', { ...body, holds: 'x'.repeat(121) }],
    ['an unknown locale', { ...body, locale: 'xx' }],
    ['an unknown technique', { ...body, facts: { ...body.facts, techniques: ['laser'] } }],
    [
      'more than 12 techniques',
      { ...body, facts: { ...body.facts, techniques: Array(13).fill('compartments') } },
    ],
    ['a long grid size', { ...body, facts: { ...body.facts, gridSize: 'x'.repeat(21) } }],
    ['long millimetres', { ...body, facts: { ...body.facts, millimetres: 'x'.repeat(41) } }],
    ['an unknown kind', { ...body, facts: { ...body.facts, kind: 'drawer' } }],
    ['an extra field', { ...body, name: 'Allen keys' }],
    ['an extra fact', { ...body, facts: { ...body.facts, colour: 'red' } }],
  ])('answers 400 for %s', async (_label, payload) => {
    const { create, fake } = client();
    expect((await post(payload, fake))._status).toBe(400);
    expect(create).not.toHaveBeenCalled();
  });

  it('answers 429 RESTING with no call once the day reached its cap', async () => {
    redis.strings.set(communityDescribeSpendKey(day), 2);
    const { create, fake } = client();
    const res = await post(body, fake);
    expect(res._status).toBe(429);
    expect(res._body).toMatchObject({ code: 'RESTING' });
    expect(create).not.toHaveBeenCalled();
  });

  it('reads the cap from COMMUNITY_DESCRIBE_DAILY_CAP_USD', async () => {
    process.env.COMMUNITY_DESCRIBE_DAILY_CAP_USD = '5';
    redis.strings.set(communityDescribeSpendKey(day), 2);
    const { fake } = client();
    expect((await post(body, fake))._status).toBe(200);
  });

  it('returns the draft and adds what the call cost to the day', async () => {
    const { create, fake } = client(`  ${GOOD}\n`);
    const res = await post(body, fake);
    expect(res._status).toBe(200);
    expect(res._body).toEqual({ description: GOOD });
    expect(redis.strings.get(communityDescribeSpendKey(day))).toBeCloseTo(
      costUsd(DESCRIBE_MODEL, usage),
      12
    );
    const [params, options] = create.mock.calls[0] ?? [];
    expect(params).toMatchObject({ model: 'claude-haiku-5-5', system: DESCRIBE_PROMPT });
    expect(options).toMatchObject({ timeout: 15_000, maxRetries: 0 });
  });

  it('trims a long draft to 500 characters', async () => {
    const long = `${GOOD} ${'Noch ein Satz über die Fächer. '.repeat(30)}`;
    const res = await post(body, client(long).fake);
    expect(res._status).toBe(200);
    expect((res._body as { description: string }).description.length).toBeLessThanOrEqual(500);
  });

  it('answers 502 for a draft that fails the low-effort check', async () => {
    const res = await post(body, client('Bin.').fake);
    expect(res._status).toBe(502);
    expect(redis.strings.get(communityDescribeSpendKey(day))).toBeGreaterThan(0);
  });

  it('answers 502 for a draft that stopped at its token limit', async () => {
    expect((await post(body, client(GOOD, 'max_tokens').fake))._status).toBe(502);
  });

  it('answers 502 and charges the ceiling when the call fails', async () => {
    const create = vi.fn(() => Promise.reject(new Error('socket hang up')));
    const fake = { messages: { create } } as unknown as Anthropic;
    const res = await post(body, fake);
    expect(res._status).toBe(502);
    expect(redis.strings.get(communityDescribeSpendKey(day))).toBeGreaterThan(0);
  });
});

describe('describeInput', () => {
  it('names the language and holds the facts inside data tags', () => {
    const input = describeInput({
      locale: 'de',
      holds: 'Inbusschlüssel',
      facts: {
        kind: 'bin',
        gridSize: '2×3×6',
        millimetres: '84 × 126 × 42 mm',
        techniques: ['compartments'],
      },
    });
    expect(input).toContain('German');
    expect(input).toContain('<holds>\nInbusschlüssel\n</holds>');
    expect(input).toMatch(/<facts>[\s\S]*2×3×6[\s\S]*compartments[\s\S]*<\/facts>/);
  });

  it('strips control characters from the size facts', () => {
    const input = describeInput({
      locale: 'en',
      facts: {
        kind: 'bin',
        gridSize: '2×3\u0000×6',
        millimetres: '84 × 126\u0000 mm',
        techniques: [],
      },
    });
    expect(input).not.toContain('\u0000');
    expect(input).toContain('Grid size: 2×3×6');
  });

  it('leaves out the holds tag when the maker gave none', () => {
    const input = describeInput({
      locale: 'en',
      facts: { kind: 'assembly', gridSize: '4×2', millimetres: '168 × 84 mm', techniques: [] },
    });
    expect(input).not.toContain('<holds>');
  });

  it('knows every language of the app', () => {
    expect(DESCRIBE_LANGUAGES).toEqual(LOCALE_NAMES);
  });
});
