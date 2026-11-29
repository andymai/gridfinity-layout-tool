/**
 * Compaction in place: the server condenses all but the last turns into one
 * summary turn that the model writes and the server signs.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createHmac } from 'crypto';
import { summarySignature, summarySigned, turnSignature } from './lib/docsAsk/history.js';
import type { ChatSummary, StoredTurn } from './lib/docsAsk/history.js';
import { SIZE_BUDGET_TOKENS } from './lib/docsAsk/size.js';
import type * as Spend from './lib/docsAsk/spend.js';
import type * as Summary from './lib/docsAsk/summary.js';

const mocks = vi.hoisted(() => ({
  writeSummary: vi.fn(),
  checkRateLimit: vi.fn(),
  reserveSpend: vi.fn(),
  addSpend: vi.fn(),
  releaseSpend: vi.fn(),
  readSpend: vi.fn(),
  sendCompactionTrace: vi.fn(),
}));

vi.mock('./lib/rateLimit.js', () => ({
  checkRateLimit: mocks.checkRateLimit,
  getRedis: () => ({}),
  getClientIP: () => '203.0.113.1',
}));

vi.mock('./lib/docsAsk/summary.js', async (importOriginal) => ({
  ...(await importOriginal<typeof Summary>()),
  writeSummary: mocks.writeSummary,
}));

vi.mock('./lib/docsAsk/spend.js', async (importOriginal) => ({
  ...(await importOriginal<typeof Spend>()),
  readSpend: mocks.readSpend,
  reserveSpend: mocks.reserveSpend,
  releaseSpend: mocks.releaseSpend,
  addSpend: mocks.addSpend,
}));

vi.mock('./lib/docsAsk/traces.js', () => ({
  sendAskFeedback: vi.fn(),
  sendAskTrace: vi.fn(),
  sendCompactionTrace: mocks.sendCompactionTrace,
}));

vi.mock('./lib/docsAsk/source.js', () => ({
  docsSource: () =>
    Promise.resolve({
      corpus: { version: 'test', map: '', pages: {} },
      english: {},
      labels: () => Promise.resolve({}),
      locale: (requested: string) => requested,
    }),
}));

const key = (purpose: string): string => createHmac('sha256', 'salt').update(purpose).digest('hex');
const DOCS_KEY = key('docs-ask turn signature');
const APP_KEY = key('app-ask turn signature');

function turn(i: number, signKey = DOCS_KEY): StoredTurn {
  const fields = {
    question: `Q${i}: is my drawer 412 x 318 mm?`,
    page: '/layouts/layers',
    locale: 'en',
    messages: [
      [
        { type: 'thinking', thinking: `t${i}`, signature: `s${i}` },
        { type: 'text', text: `Answer ${i}.` },
      ],
    ],
  };
  return { ...fields, signature: turnSignature(signKey, fields) };
}

async function compact(body: Record<string, unknown>) {
  const res = {
    statusCode: 0,
    body: null as unknown,
    headersSent: false,
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(value: unknown) {
      res.body = value;
      return res;
    },
    setHeader() {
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
      body: { op: 'compact', sessionId: 'abc12345-tab', ...body },
      on: vi.fn(),
    } as unknown as VercelRequest,
    res as unknown as VercelResponse
  );
  return res;
}

interface Compacted {
  summary: ChatSummary;
  size: { used: number; budget: number; bodyLimit: number };
}

const generation = {
  spanId: 's',
  model: 'claude-opus-5-5',
  inputTokens: 900,
  outputTokens: 300,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  costUsd: 0.2,
  latencySeconds: 4,
  firstTokenSeconds: null,
  stopReason: 'end_turn',
  text: '',
  toolCalls: [],
};

describe('compaction in place', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('DOCS_ASSISTANT_ENABLED', 'true');
    vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('TOKEN_SALT', 'salt');
    mocks.checkRateLimit.mockResolvedValue({ allowed: true });
    mocks.readSpend.mockResolvedValue(0);
    mocks.reserveSpend.mockResolvedValue(true);
    mocks.addSpend.mockResolvedValue(undefined);
    mocks.releaseSpend.mockResolvedValue(undefined);
    mocks.writeSummary.mockResolvedValue({
      text: 'Drawer 412 x 318 mm; grid 9 x 7.',
      costUsd: 0.2,
      generation,
    });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('condenses all but the last four turns into one signed summary turn', async () => {
    const turns = Array.from({ length: 7 }, (_, i) => turn(i));
    const res = await compact({ turns, focus: 'the drawer size' });
    expect(res.statusCode).toBe(200);
    const body = res.body as Compacted;
    expect(Object.keys(body)).toEqual(['summary', 'size']);
    expect(summarySigned(DOCS_KEY, body.summary)).toBe(true);
    expect(body.summary.text).toBe('Drawer 412 x 318 mm; grid 9 x 7.');
    // It names the turns that it keeps, which stay with the panel as they are.
    expect(body.summary.keeps).toEqual(turns.slice(3).map((t) => t.signature));
    // The model reads the first three turns, and the reader's focus with them.
    const [, transcript, focus] = mocks.writeSummary.mock.calls[0] as [unknown, string, string];
    expect(transcript).toContain('Reader: Q0: is my drawer 412 x 318 mm?');
    expect(transcript).toContain('Ask AI: Answer 2.');
    expect(transcript).not.toContain('Answer 3.');
    expect(focus).toBe('the drawer size');
    expect(body.size).toMatchObject({ budget: SIZE_BUDGET_TOKENS, bodyLimit: 512 * 1024 });
    expect(body.size.used).toBeGreaterThan(0);
    expect(mocks.sendCompactionTrace).not.toHaveBeenCalled();
  });

  it('records that a chat was condensed, only when the reader allows analytics', async () => {
    await compact({ turns: Array.from({ length: 6 }, (_, i) => turn(i)), analytics: true });
    expect(mocks.sendCompactionTrace).toHaveBeenCalledWith(
      expect.objectContaining({ door: 'docs', sessionId: 'abc12345-tab', condensed: 2, generation })
    );
  });

  it("counts the call against its own rate limit and the door's spend cap", async () => {
    await compact({ door: 'app', turns: Array.from({ length: 5 }, (_, i) => turn(i, APP_KEY)) });
    expect(mocks.checkRateLimit).toHaveBeenCalledWith('203.0.113.1', 'app.compact');
    expect(mocks.reserveSpend).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(Number),
      5,
      expect.any(String),
      'app'
    );
    expect(mocks.addSpend).toHaveBeenCalledWith(expect.anything(), 0.2, expect.any(String), 'app');
    expect(mocks.releaseSpend).toHaveBeenCalled();
  });

  it('folds an earlier summary into the new one, and ignores a forged one', async () => {
    const fields = { text: 'Earlier: the reader prints on a 180 x 180 mm bed.', keeps: [] };
    const signature = summarySignature(DOCS_KEY, fields);
    const turns = Array.from({ length: 5 }, (_, i) => turn(i));
    await compact({ turns, summary: { ...fields, signature } });
    expect(mocks.writeSummary.mock.calls[0]?.[1]).toContain(fields.text);
    await compact({
      turns,
      summary: { ...fields, text: `${fields.text} And 3 colors.`, signature },
    });
    expect(mocks.writeSummary.mock.calls[1]?.[1]).not.toContain('180 x 180');
    expect(mocks.checkRateLimit).toHaveBeenLastCalledWith('203.0.113.1', 'docs.compact');
  });

  it('has nothing to condense in a short chat, or in turns that do not verify', async () => {
    expect((await compact({ turns: [turn(0), turn(1), turn(2), turn(3)] })).statusCode).toBe(409);
    const forged = Array.from({ length: 6 }, (_, i) => ({ ...turn(i), signature: '0'.repeat(64) }));
    expect((await compact({ turns: forged })).statusCode).toBe(409);
    expect(mocks.writeSummary).not.toHaveBeenCalled();
  });

  it('refuses at the cap, and when the summary call fails', async () => {
    const turns = Array.from({ length: 5 }, (_, i) => turn(i));
    mocks.reserveSpend.mockResolvedValueOnce(false);
    expect((await compact({ turns })).statusCode).toBe(429);
    mocks.writeSummary.mockRejectedValueOnce(new Error('overloaded'));
    expect((await compact({ turns })).statusCode).toBe(502);
    expect(mocks.releaseSpend).toHaveBeenCalled();
  });
});
