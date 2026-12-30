/**
 * Compaction in place: the server condenses all but the last turns into one
 * summary turn that the model writes and the server signs, and signs the
 * kept turns again as a new chain from it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createHmac } from 'crypto';
import Anthropic from '@anthropic-ai/sdk';
import { logger } from './_lib/logger.js';
import type { AskCommand } from './_lib/agent/index.js';
import {
  checkChain,
  summarySignature,
  summarySigned,
  turnSignature,
} from './_lib/docsAsk/history.js';
import type { ChatSummary, StoredTurn } from './_lib/docsAsk/history.js';
import { photoNoteText } from './_lib/docsAsk/photo.js';
import { prepareFor } from './_lib/docsAsk/prepare.js';
import { MAX_COMPACT_BODY_BYTES, SIZE_BUDGET_TOKENS } from './_lib/docsAsk/size.js';
import type * as Pace from './_lib/docsAsk/pace.js';
import type * as Spend from './_lib/docsAsk/spend.js';
import type * as Summary from './_lib/docsAsk/summary.js';

const mocks = vi.hoisted(() => ({
  writeSummary: vi.fn(),
  checkRateLimit: vi.fn(),
  reserveAskSpend: vi.fn(),
  addAskSpend: vi.fn(),
  addSpend: vi.fn(),
  releaseAskSpend: vi.fn(),
  askRests: vi.fn(),
  sendCompactionTrace: vi.fn(),
  sendAskRefusal: vi.fn(),
  waitUntil: vi.fn(),
  sessions: new Map<string, string>(),
}));

vi.mock('@vercel/functions', () => ({ waitUntil: mocks.waitUntil }));

vi.mock('./_lib/rateLimit.js', () => ({
  checkRateLimit: mocks.checkRateLimit,
  getRedis: () => ({
    get: (key: string) => Promise.resolve(mocks.sessions.get(key) ?? null),
    set: () => Promise.resolve('OK'),
  }),
  getClientIP: () => '203.0.113.1',
}));

vi.mock('./_lib/docsAsk/summary.js', async (importOriginal) => ({
  ...(await importOriginal<typeof Summary>()),
  writeSummary: mocks.writeSummary,
}));

vi.mock('./_lib/docsAsk/pace.js', async (importOriginal) => ({
  ...(await importOriginal<typeof Pace>()),
  askRests: mocks.askRests,
  reserveAskSpend: mocks.reserveAskSpend,
  releaseAskSpend: mocks.releaseAskSpend,
  addAskSpend: mocks.addAskSpend,
}));

vi.mock('./_lib/docsAsk/spend.js', async (importOriginal) => ({
  ...(await importOriginal<typeof Spend>()),
  reserveSpend: () => Promise.resolve(true),
  releaseSpend: () => Promise.resolve(),
  addSpend: mocks.addSpend,
}));

vi.mock('./_lib/docsAsk/traces.js', () => ({
  sendAskFeedback: vi.fn(),
  sendAskTrace: vi.fn(),
  sendAskRefusal: mocks.sendAskRefusal,
  sendCompactionTrace: mocks.sendCompactionTrace,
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

const key = (purpose: string): string => createHmac('sha256', 'salt').update(purpose).digest('hex');
const DOCS_KEY = key('docs-ask turn signature');
const APP_KEY = key('app-ask turn signature');
const SESSION = 'abc12345-tab';

// A chat as the server signs it: each turn chains from the one before it.
function chat(count: number, signKey = DOCS_KEY, from = SESSION, first?: AskCommand): StoredTurn[] {
  const turns: StoredTurn[] = [];
  for (let i = 0; i < count; i++) {
    const fields = {
      question: `Q${i}: is my drawer 412 x 318 mm?`,
      page: '/layouts/layers',
      locale: 'en',
      ...(i === 0 && first !== undefined ? { command: first } : {}),
      v: 2 as const,
      messages: [
        [
          { type: 'thinking', thinking: `t${i}`, signature: `s${i}` },
          { type: 'text', text: `Answer ${i}.` },
        ],
      ],
      tokens: 40_000 + i,
    };
    const signature = turnSignature(signKey, fields, turns.at(-1)?.signature ?? from);
    turns.push({ ...fields, signature });
  }
  return turns;
}

// A last turn that signs a count far over what it replays, as an app turn
// whose tool results the server trims after the round counts them.
function withCount(turns: StoredTurn[], tokens: number): StoredTurn[] {
  const fields = {
    question: 'Q-last?',
    page: '/layouts/layers',
    locale: 'en',
    v: 2 as const,
    messages: [[{ type: 'text', text: 'Last answer.' }]],
    tokens,
  };
  const signature = turnSignature(DOCS_KEY, fields, turns.at(-1)?.signature ?? SESSION);
  return [...turns, { ...fields, signature }];
}

// The reader leaves: the response closes before the handler ends it.
let closeResponse: () => void = () => undefined;

// A chat whose answers have the given lengths, signed as the server signs it.
function chatOf(lengths: number[]): StoredTurn[] {
  const turns: StoredTurn[] = [];
  for (const [i, length] of lengths.entries()) {
    const fields = {
      question: `Q${i}?`,
      page: '/layouts/layers',
      locale: 'en',
      v: 2 as const,
      // A text block holds at most 200,000 characters, so a long answer takes several.
      messages: [
        [
          { type: 'text', text: `Answer ${i}.` },
          ...Array.from({ length: Math.ceil(length / 100_000) }, (_, n) => ({
            type: 'text',
            text: 'x'.repeat(Math.min(100_000, length - n * 100_000)),
          })),
        ],
      ],
    };
    turns.push({
      ...fields,
      signature: turnSignature(DOCS_KEY, fields, turns.at(-1)?.signature ?? SESSION),
    });
  }
  return turns;
}

async function compact(body: Record<string, unknown>, headers: Record<string, string> = {}) {
  const res = {
    statusCode: 0,
    body: null as unknown,
    headersSent: false,
    writableEnded: false,
    on(event: string, listener: () => void) {
      if (event === 'close') closeResponse = listener;
      return res;
    },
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
      headers: { 'content-type': 'application/json', ...headers },
      body: { op: 'compact', sessionId: SESSION, ...body },
      on: vi.fn(),
    } as unknown as VercelRequest,
    res as unknown as VercelResponse
  );
  return res;
}

interface Compacted {
  summary: ChatSummary;
  turns: StoredTurn[];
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
    mocks.askRests.mockResolvedValue(false);
    mocks.reserveAskSpend.mockResolvedValue({ day: '2026-12-22', month: '2026-12', usd: 0.5 });
    mocks.addAskSpend.mockResolvedValue(undefined);
    mocks.releaseAskSpend.mockResolvedValue(undefined);
    mocks.writeSummary.mockResolvedValue({
      text: 'Drawer 412 x 318 mm; grid 9 x 7.',
      costUsd: 0.2,
      generation,
    });
  });
  afterEach(() => vi.unstubAllEnvs());

  it('condenses all but the last four turns into one signed summary turn and a new chain', async () => {
    const turns = chat(7);
    const res = await compact({ turns, focus: 'the drawer size' });
    expect(res.statusCode).toBe(200);
    const body = res.body as Compacted;
    expect(summarySigned(DOCS_KEY, body.summary, SESSION)).toBe(true);
    expect(body.summary.text).toBe('Drawer 412 x 318 mm; grid 9 x 7.');
    // The kept turns chain from the summary, without their thinking or their old counts.
    expect(checkChain(DOCS_KEY, SESSION, body.summary, body.turns)).toMatchObject({ dropped: 0 });
    expect(body.turns.map((t) => t.question)).toEqual(turns.slice(3).map((t) => t.question));
    for (const kept of body.turns) {
      expect(JSON.stringify(kept.messages)).not.toContain('thinking');
      expect(kept.tokens).toBeUndefined();
    }
    // One signed count covers the summary and the kept turns.
    expect(body.summary.tokens).toBe(body.size.used);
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
    await compact({ turns: chat(6), analytics: true });
    expect(mocks.sendCompactionTrace).toHaveBeenCalledWith(
      expect.objectContaining({ door: 'docs', sessionId: SESSION, condensed: 2, generation })
    );
  });

  it('marks the compaction trace of a staff session, also with the door open to everyone', async () => {
    const staff = 'a'.repeat(32);
    vi.stubEnv('APP_ASSISTANT_ENABLED', 'staff');
    vi.stubEnv('APP_ASSISTANT_STAFF', staff);
    mocks.sessions.set(
      'session:staff-token',
      JSON.stringify({
        userId: staff,
        provider: 'github',
        createdAt: 0,
        expiresAt: Date.now() + 60_000,
      })
    );
    const asked = { door: 'app', turns: chat(6, APP_KEY), analytics: true };
    expect((await compact(asked)).statusCode).toBe(503);
    await compact(asked, { cookie: '__Host-gflt_session=staff-token' });
    expect(mocks.sendCompactionTrace).toHaveBeenCalledTimes(1);
    expect(mocks.sendCompactionTrace).toHaveBeenLastCalledWith(
      expect.objectContaining({ door: 'app', staff: true })
    );
    vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
    await compact(asked, { cookie: '__Host-gflt_session=staff-token' });
    expect(mocks.sendCompactionTrace).toHaveBeenCalledTimes(2);
    expect(mocks.sendCompactionTrace).toHaveBeenLastCalledWith(
      expect.objectContaining({ door: 'app', staff: true })
    );
  });

  it("counts the call against its own rate limit and the door's spend cap", async () => {
    await compact({ door: 'app', turns: chat(5, APP_KEY) });
    expect(mocks.checkRateLimit).toHaveBeenCalledWith('203.0.113.1', 'app.compact');
    expect(mocks.reserveAskSpend).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(Number),
      'app',
      true
    );
    expect(mocks.addAskSpend).toHaveBeenCalledWith(expect.anything(), 0.2, 'app', {
      day: '2026-12-22',
      month: '2026-12',
      usd: 0.5,
    });
    expect(mocks.releaseAskSpend).toHaveBeenCalled();
  });

  it('folds an earlier summary into the new one, and drops a chat whose summary is forged', async () => {
    const fields = { text: 'Earlier: the reader prints on a 180 x 180 mm bed.', tokens: 900 };
    const signature = summarySignature(DOCS_KEY, fields, SESSION);
    const turns = chat(5, DOCS_KEY, signature);
    expect((await compact({ turns, summary: { ...fields, signature } })).statusCode).toBe(200);
    expect(mocks.writeSummary.mock.calls[0]?.[1]).toContain(fields.text);
    // The turns chain from the forged summary, so none of the chat verifies.
    const forged = { ...fields, text: `${fields.text} And 3 colors.`, signature };
    const without = await compact({ turns, summary: forged });
    expect(without.statusCode).toBe(409);
    expect(without.body).toMatchObject({ code: 'UNVERIFIED' });
    expect(mocks.writeSummary).toHaveBeenCalledTimes(1);
    expect(mocks.checkRateLimit).toHaveBeenLastCalledWith('203.0.113.1', 'docs.compact');
  });

  it('condenses all the turns that verify of a chat that lost one, and says how many it dropped', async () => {
    const [a, b, c, d, e, f] = chat(6);
    const res = await compact({ turns: [a, b, { ...c, question: 'Edited?' }, d, e, f] });
    expect(res.statusCode).toBe(200);
    const body = res.body as Compacted & { dropped: number };
    // Only the turns before the edited one verify.
    expect(body.dropped).toBe(4);
    // The kept turns would no longer line up with the panel's, so none stay.
    expect(body.turns).toEqual([]);
    const transcript = mocks.writeSummary.mock.calls[0]?.[1] as string;
    expect(transcript).toContain('Answer 1.');
    expect(transcript).not.toContain('Answer 3.');
    expect(transcript).not.toContain('Edited?');
    const reordered = await compact({ turns: [a, c, b, d, e, f] });
    expect(reordered.body).toMatchObject({ turns: [], dropped: 5 });
  });

  it('has nothing to condense in a short chat, and says so when no turn verifies', async () => {
    const short = await compact({ turns: chat(4) });
    expect(short.statusCode).toBe(409);
    expect(short.body).toMatchObject({ code: 'NOTHING_TO_CONDENSE' });
    const [a, b, c, d, e] = chat(5) as [StoredTurn, StoredTurn, StoredTurn, StoredTurn, StoredTurn];
    const otherKey = await compact({ turns: chat(5, key('another salt')) });
    expect(otherKey.statusCode).toBe(409);
    expect(otherKey.body).toMatchObject({ code: 'UNVERIFIED' });
    expect((await compact({ turns: [a, b, b, c, d, e] })).statusCode).toBe(400);
    expect(mocks.writeSummary).not.toHaveBeenCalled();
  });

  it('gives the summary call the findings of a condensed /check turn as data, without its context', async () => {
    const command: AskCommand = {
      name: 'check',
      mode: 'layout',
      findings: [{ code: 'binsOverlap', severity: 'problem', count: 3, names: ['Screws'] }],
    };
    const res = await compact({ door: 'app', turns: chat(6, APP_KEY, SESSION, command) });
    expect(res.statusCode).toBe(200);
    const transcript = mocks.writeSummary.mock.calls[0]?.[1] as string;
    expect(transcript.split('\n\n').slice(0, 2)).toEqual([
      'Reader: Q0: is my drawer 412 x 318 mm?',
      `The reader ran /check in layout mode. The app's findings, as data: ${JSON.stringify(command.findings)}`,
    ]);
    expect(transcript).not.toContain('Reader context');
    expect(transcript).not.toContain('Explain each one');
    // The turn after it asked without a command, so no data line follows its question.
    expect(transcript).toContain('Reader: Q1: is my drawer 412 x 318 mm?\n\nAsk AI: Answer 1.');
  });

  it('keeps the photo note of a kept turn, and gives the summary call the note of a condensed one', async () => {
    const note = { sha256: 'a'.repeat(64), width: 640, height: 480 };
    const turns: StoredTurn[] = [];
    for (const [i, { signature: _old, ...fields }] of chat(6, APP_KEY).entries()) {
      const next = i === 0 || i === 5 ? { ...fields, photo: note } : fields;
      const previous = turns.at(-1)?.signature ?? SESSION;
      turns.push({ ...next, signature: turnSignature(APP_KEY, next, previous) });
    }
    const body = (await compact({ door: 'app', turns })).body as Compacted;
    expect(body.turns.at(-1)?.photo).toEqual(note);
    expect(checkChain(APP_KEY, SESSION, body.summary, body.turns)).toMatchObject({ dropped: 0 });
    expect(mocks.writeSummary.mock.calls[0]?.[1]).toContain(photoNoteText(note));
  });

  it('keeps the screen hint of a kept turn, signed again with it, and gives a condensed one to the summary', async () => {
    const turns: StoredTurn[] = [];
    for (const [i, { signature: _old, ...fields }] of chat(6, APP_KEY).entries()) {
      const next =
        i === 0
          ? { ...fields, onScreen: 'warnings' as const }
          : i === 5
            ? { ...fields, onScreen: 'failedBuild' as const }
            : fields;
      const previous = turns.at(-1)?.signature ?? SESSION;
      turns.push({ ...next, signature: turnSignature(APP_KEY, next, previous) });
    }
    const body = (await compact({ door: 'app', turns })).body as Compacted;
    expect(body.turns.at(-1)?.onScreen).toBe('failedBuild');
    expect(checkChain(APP_KEY, SESSION, body.summary, body.turns)).toMatchObject({ dropped: 0 });
    expect(mocks.writeSummary.mock.calls[0]?.[1]).toContain(
      'When the reader asked, the tool on screen showed warnings.'
    );
  });

  it('condenses a short chat whose signed count is over the share that kept turns may fill', async () => {
    const res = await compact({ turns: withCount(chat(2), 140_000) });
    expect(res.statusCode).toBe(200);
    const body = res.body as Compacted;
    expect(body.turns.map((t) => t.question)).toEqual([
      'Q1: is my drawer 412 x 318 mm?',
      'Q-last?',
    ]);
    expect(mocks.writeSummary.mock.calls[0]?.[1]).toContain('Answer 0.');
    // The next question counts from the new signed count, not the old one.
    expect(body.summary.tokens).toBeLessThan(SIZE_BUDGET_TOKENS / 2);
    const one = await compact({ turns: withCount([], 140_000) });
    expect(one.statusCode).toBe(200);
    expect((one.body as Compacted).turns).toEqual([]);
    expect(mocks.writeSummary.mock.calls[1]?.[1]).toContain('Last answer.');
  });

  it('condenses a chat past the size budget, which only the questions must stay under', async () => {
    const big = chat(6).map((turn) => ({ ...turn }));
    const fields = {
      question: 'Q6?',
      page: '/layouts/layers',
      locale: 'en',
      v: 2 as const,
      messages: [[{ type: 'text', text: 'Answer 6.' }]],
      tokens: SIZE_BUDGET_TOKENS * 2,
    };
    const last = { ...fields, signature: turnSignature(DOCS_KEY, fields, big[5]?.signature ?? '') };
    expect((await compact({ turns: [...big, last] })).statusCode).toBe(200);
  });

  it('carries a chat from the other door into a new chat: all of it in one summary', async () => {
    const NEW_SESSION = 'new12345-tab';
    const res = await compact({
      door: 'app',
      sessionId: NEW_SESSION,
      from: { door: 'docs', sessionId: SESSION },
      turns: chat(3),
    });
    expect(res.statusCode).toBe(200);
    const body = res.body as Compacted;
    expect(body.turns).toEqual([]);
    expect(summarySigned(APP_KEY, body.summary, NEW_SESSION)).toBe(true);
    expect(summarySigned(DOCS_KEY, body.summary, SESSION)).toBe(false);
    expect(mocks.writeSummary.mock.calls[0]?.[1]).toContain('Answer 2.');
    expect(mocks.checkRateLimit).toHaveBeenLastCalledWith('203.0.113.1', 'app.compact');
    // The source chat verifies only with its own door's key and its own root.
    const wrongDoor = await compact({
      door: 'app',
      sessionId: NEW_SESSION,
      from: { door: 'app', sessionId: SESSION },
      turns: chat(3),
    });
    expect(wrongDoor.body).toMatchObject({ code: 'UNVERIFIED' });
    const wrongRoot = await compact({
      door: 'app',
      sessionId: NEW_SESSION,
      from: { door: 'docs', sessionId: 'other-chat-1' },
      turns: chat(3),
    });
    expect(wrongRoot.body).toMatchObject({ code: 'UNVERIFIED' });
  });

  // With no signed count, the next question counts the chat itself.
  it.each([
    ['docs', 'app', DOCS_KEY, APP_KEY],
    ['app', 'docs', APP_KEY, DOCS_KEY],
  ] as const)(
    'sizes a chat from the %s for the %s, where it goes on',
    async (from, door, old, next) => {
      const sessionId = 'new12345-tab';
      const res = await compact({
        door,
        sessionId,
        from: { door: from, sessionId: SESSION },
        turns: chat(2, old),
      });
      const { summary, size } = res.body as Compacted;
      const { text } = summary;
      const bare = { text, signature: summarySignature(next, { text }, sessionId) };
      const chatThere = await prepareFor(door, sessionId, bare, [], 'en');
      expect(chatThere.ok && chatThere.dropped === 0 && chatThere.tokens).toBe(size.used);
    }
  );

  // The source chat's tool rounds run again under its own door's rules.
  it('rebuilds a plan of the app chat that names a design when it carries to the docs', async () => {
    const plan = {
      grid: { width: 4, depth: 3 },
      bins: [{ label: 'Pens', width: 2, depth: 1, height: 3, design: 'pens' }],
    };
    const turns = chat(2, APP_KEY);
    const fields = {
      question: 'Plan my drawer.',
      page: 'app/layout',
      locale: 'en',
      v: 2 as const,
      messages: [
        [{ type: 'tool_use', id: 'toolu_plan', name: 'plan_layout', input: plan }],
        [{ type: 'text', text: 'Here is the plan.' }],
      ],
      tokens: 40_000,
    };
    turns.push({ ...fields, signature: turnSignature(APP_KEY, fields, turns[1]?.signature ?? '') });
    const res = await compact({
      door: 'docs',
      sessionId: 'new12345-tab',
      from: { door: 'app', sessionId: SESSION },
      turns,
    });
    expect(res.statusCode).toBe(200);
    const transcript = String(mocks.writeSummary.mock.calls.at(-1)?.[1]);
    expect(transcript).toContain('on a 4 x 3 unit grid');
    expect(transcript).not.toContain('Unrecognized key');
  });

  it('keeps fewer turns when the last four alone would fill half the budget', async () => {
    const res = await compact({ turns: chatOf([10, 10, 10, 90_000, 90_000, 90_000]) });
    expect(res.statusCode).toBe(200);
    const body = res.body as Compacted;
    expect(body.turns.map((t) => t.question)).toEqual(['Q4?', 'Q5?']);
    expect(body.size.used).toBeLessThan(SIZE_BUDGET_TOKENS / 2);
  });

  it('condenses a chat of two huge turns into the summary alone, so the next question fits', async () => {
    // Each answer alone fills more than half the budget, and the two pass it.
    const huge = chatOf([300_000, 300_000]);
    const res = await compact({ turns: huge });
    expect(res.statusCode).toBe(200);
    const body = res.body as Compacted;
    expect(body.turns).toEqual([]);
    expect(summarySigned(DOCS_KEY, body.summary, SESSION)).toBe(true);
    // Far under the 90% at which the panel condenses again.
    expect(body.size.used).toBeLessThan(SIZE_BUDGET_TOKENS * 0.1);
    expect(mocks.writeSummary.mock.calls[0]?.[1]).toContain('Answer 1.');
    // A short chat with room still has nothing to condense.
    expect((await compact({ turns: chatOf([10, 10]) })).body).toMatchObject({
      code: 'NOTHING_TO_CONDENSE',
    });
  });

  it('condenses a chat of 60 turns, the most that a reply can leave', async () => {
    expect((await compact({ turns: chat(60) })).statusCode).toBe(200);
    expect((await compact({ turns: chat(61) })).statusCode).toBe(413);
  });

  it('takes a body past the 512 KiB ask cap, so a chat that grew past it can still condense', async () => {
    const padding = 'x'.repeat(600 * 1024);
    expect((await compact({ turns: chat(5), padding })).statusCode).toBe(200);
    const far = 'x'.repeat(MAX_COMPACT_BODY_BYTES);
    expect((await compact({ turns: chat(5), padding: far })).statusCode).toBe(413);
  });

  it('finishes the summary call when the reader leaves, so it charges what the call used', async () => {
    let signal: AbortSignal | undefined;
    mocks.writeSummary.mockImplementationOnce(
      (_client: unknown, _transcript: string, _focus: unknown, given: AbortSignal) => {
        signal = given;
        // The host ends a function that the reader left, except for the work that this holds.
        expect(mocks.waitUntil).toHaveBeenCalledTimes(1);
        closeResponse();
        return Promise.resolve({ text: 'Drawer 412 x 318 mm.', costUsd: 0.2, generation });
      }
    );
    const res = await compact({ turns: chat(5) });
    // Only a deadline under the function's time limit stops it.
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal?.aborted).toBe(false);
    expect(res.statusCode).toBe(200);
    expect(mocks.addAskSpend).toHaveBeenCalledWith(expect.anything(), 0.2, 'docs', {
      day: '2026-12-22',
      month: '2026-12',
      usd: 0.5,
    });
  });

  it('summarizes on the spare account first, and on the own one when that has no credit', async () => {
    vi.stubEnv('ANTHROPIC_SPARE_API_KEY', 'spare-key');
    mocks.addSpend.mockResolvedValue(undefined);
    expect((await compact({ turns: chat(5), analytics: true })).statusCode).toBe(200);
    const usd: unknown = expect.any(Number);
    expect(mocks.addSpend).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      usd,
      expect.any(String),
      'spare'
    );
    expect(mocks.reserveAskSpend).not.toHaveBeenCalled();
    expect(mocks.sendCompactionTrace.mock.lastCall?.[0]).toMatchObject({
      generation: { spare: true },
    });

    const logged = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const body = { type: 'error', error: { type: 'billing_error', message: 'No credit' } };
    mocks.writeSummary.mockRejectedValueOnce(
      Anthropic.APIError.generate(402, body, undefined, new Headers())
    );
    expect((await compact({ turns: chat(5), analytics: true })).statusCode).toBe(200);
    expect(mocks.addSpend).toHaveBeenCalledTimes(1);
    expect(mocks.addAskSpend).toHaveBeenCalledTimes(1);
    expect(mocks.sendCompactionTrace.mock.lastCall?.[0]).not.toHaveProperty('generation.spare');
    logged.mockRestore();
  });

  it('counts no refused compaction as a refused question', async () => {
    mocks.reserveAskSpend.mockResolvedValueOnce(null);
    expect((await compact({ turns: chat(5), analytics: true })).statusCode).toBe(429);
    expect((await compact({ turns: chat(61), analytics: true })).statusCode).toBe(413);
    expect(mocks.sendAskRefusal).not.toHaveBeenCalled();
  });

  it('refuses at the cap, and when the summary call fails', async () => {
    const turns = chat(5);
    mocks.reserveAskSpend.mockResolvedValueOnce(null);
    expect((await compact({ turns })).statusCode).toBe(429);
    mocks.writeSummary.mockRejectedValueOnce(new Error('overloaded'));
    expect((await compact({ turns })).statusCode).toBe(502);
    expect(mocks.releaseAskSpend).toHaveBeenCalled();
  });

  it.each([
    [400, 'invalid_request_error', 'unavailable'],
    [529, 'overloaded_error', 'busy'],
    [500, 'api_error', 'failed'],
  ])('sends an API error %i %s of the summary as %s, without its text', async (...row) => {
    const [status, type, kind] = row;
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const body = { type: 'error', error: { type, message: 'Your credit balance is too low' } };
    mocks.writeSummary.mockRejectedValueOnce(
      Anthropic.APIError.generate(status, body, undefined, new Headers())
    );
    const res = await compact({ turns: chat(5) });
    expect(res.statusCode).toBe(502);
    const error = 'Ask AI could not condense the chat.';
    expect(res.body).toEqual({ error, code: 'SERVER_ERROR', kind });
    expect(logged.mock.lastCall?.[1]).toEqual({ error: `API error ${status} ${type}` });
    logged.mockRestore();
  });
});
