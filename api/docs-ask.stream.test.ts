/**
 * The streamed answer: the agent is a stand-in, so these tests cover what the
 * handler does with its result, the turn signature, the trace and a failed
 * spend reservation.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import { createHash, createHmac } from 'crypto';
import Anthropic from '@anthropic-ai/sdk';
import { logger } from './_lib/logger.js';
import { requestParams } from './_lib/docsAsk/agent.js';
import type * as AgentModule from './_lib/docsAsk/agent.js';
import type { AgentOptions, AgentResult } from './_lib/docsAsk/agent.js';
import type { AskCorpus } from './_lib/docsAsk/corpus.js';
import { checkChain, summarySignature, turnSignature, turnSigned } from './_lib/docsAsk/history.js';
import type { StoredTurn } from './_lib/docsAsk/history.js';
import type * as Pace from './_lib/docsAsk/pace.js';
import type * as ClientToolsModule from './_lib/docsAsk/clientTools.js';
import { SKIPPED_CONTENT } from './_lib/docsAsk/clientTools.js';
import { pendingSignature } from './_lib/docsAsk/pending.js';
import { SYSTEM_PROMPT } from './_lib/docsAsk/prompt.js';
import { SIZE_BUDGET_TOKENS } from './_lib/docsAsk/size.js';
import { photoTokens } from './_lib/docsAsk/photo.js';
import { checkTicket } from './_lib/photoTrace/ticket.js';
import type { TraceTicket } from './_lib/photoTrace/ticket.js';
import { PREPARE_FAILED, PREPARE_FAILED_GENERAL } from '../src/agent/contract/prepareFailure.js';
import { jpegFile, pngFile } from '../src/shared/photo/testing/photoFixtures.js';

const mocks = vi.hoisted(() => {
  const held = new Set<string>();
  const pages: AskCorpus['pages'] = {};
  return {
    /** The docs pages of the corpus. */
    pages,
    runAgent: vi.fn(),
    reserveAskSpend: vi.fn(),
    sendAskTrace: vi.fn(),
    sendAskRefusal: vi.fn(),
    held,
    sessions: new Map<string, string>(),
    counts: new Map<string, number>(),
    /** The pools with no money left. */
    rests: new Set<string>(),
    set: (key: string) => {
      if (held.has(key)) return Promise.resolve(null);
      held.add(key);
      return Promise.resolve('OK');
    },
  };
});

vi.mock('./_lib/rateLimit.js', () => ({
  checkRateLimit: () => Promise.resolve({ allowed: true }),
  getRedis: () => ({
    set: mocks.set,
    get: (key: string) =>
      Promise.resolve(mocks.sessions.get(key) ?? mocks.counts.get(key)?.toString() ?? null),
    multi: () => {
      const replies: [null, number][] = [];
      const chain = {
        incrby(key: string, by: number) {
          mocks.counts.set(key, (mocks.counts.get(key) ?? 0) + by);
          replies.push([null, mocks.counts.get(key) ?? 0]);
          return chain;
        },
        expire: () => chain,
        exec: () => Promise.resolve(replies),
      };
      return chain;
    },
  }),
  getClientIP: () => '203.0.113.1',
}));

vi.mock('./_lib/docsAsk/clientTools.js', async (importOriginal) => {
  const actual = await importOriginal<typeof ClientToolsModule>();
  const { z } = await import('zod');
  const layoutTool: ClientToolsModule.ClientTool = {
    kind: 'read',
    label: () => 'Reading your layout',
    step: { key: 'readLayout' },
    output: z.object({ name: z.string() }).strict(),
    format: (data) => `The layout is ${(data as { name: string }).name}.`,
  };
  const look = actual.APP_CLIENT_TOOLS.get('see_preview');
  const tools = new Map([
    ['read_my_layout', layoutTool],
    [
      'propose_changes',
      {
        ...layoutTool,
        kind: 'change' as const,
        output: z
          .object({
            name: z.string(),
            outcome: z.string().optional(),
            reason: z.string().optional(),
          })
          .strict(),
      },
    ],
    ...(look === undefined ? [] : [['see_preview', look] as const]),
  ]);
  return {
    ...actual,
    CLIENT_TOOLS: tools,
    clientToolsFor: () => tools,
  };
});

vi.mock('./_lib/docsAsk/traces.js', () => ({
  sendAskFeedback: vi.fn(),
  sendAskTrace: mocks.sendAskTrace,
  sendAskRefusal: mocks.sendAskRefusal,
}));

vi.mock('./_lib/docsAsk/agent.js', async (importOriginal) => ({
  ...(await importOriginal<typeof AgentModule>()),
  runAgent: mocks.runAgent,
}));

vi.mock('./_lib/docsAsk/pace.js', async (importOriginal) => ({
  ...(await importOriginal<typeof Pace>()),
  askRests: (_redis: unknown, pool: string) => Promise.resolve(mocks.rests.has(pool)),
  reserveAskSpend: mocks.reserveAskSpend,
  releaseAskSpend: () => Promise.resolve(),
  addAskSpend: () => Promise.resolve(),
}));

vi.mock('./_lib/docsAsk/source.js', () => ({
  docsSource: () =>
    Promise.resolve({
      corpus: { version: 'test', map: '', pages: mocks.pages },
      english: {},
      labels: () => Promise.resolve({}),
      locale: (requested: string) => requested,
    }),
}));

function streamResponse() {
  const events: { event: string; data: Record<string, unknown> }[] = [];
  const chunks: string[] = [];
  const res = {
    headersSent: false,
    writableEnded: false,
    statusCode: 200,
    body: null as unknown,
    /** The counted questions at the moment that the last event goes out. */
    countsAtEnd: [] as number[],
    status(code: number) {
      res.statusCode = code;
      return res;
    },
    json(body: unknown) {
      res.body = body;
      return res;
    },
    setHeader() {
      return res;
    },
    writeHead() {
      res.headersSent = true;
      return res;
    },
    write(chunk: string) {
      chunks.push(chunk);
      const [, event, data] = /^event: (\w+)\ndata: (.*)\n\n$/s.exec(chunk) ?? [];
      if (event && data) events.push({ event, data: JSON.parse(data) as Record<string, unknown> });
      res.countsAtEnd = [...mocks.counts.values()];
      return true;
    },
    on() {
      return res;
    },
    end() {
      res.writableEnded = true;
      return res;
    },
  };
  return { res: res as unknown as VercelResponse, events, chunks, sent: res };
}

async function post(body: Record<string, unknown>, headers: Record<string, string> = {}) {
  const { res, events, sent } = streamResponse();
  const mod = await import('./docs-ask.js');
  await mod.default(
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body,
      on: vi.fn(),
    } as unknown as VercelRequest,
    res
  );
  return { events, status: sent.statusCode, body: sent.body, countsAtEnd: sent.countsAtEnd };
}

async function ask(analytics = false) {
  const { res, events } = streamResponse();
  const mod = await import('./docs-ask.js');
  const body = {
    op: 'ask',
    sessionId: 'abc12345-tab',
    question: 'How do layers work?',
    page: '/layouts/layers',
    locale: 'en',
    turns: [],
    analytics,
  };
  await mod.default(
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      on: vi.fn(),
    } as unknown as VercelRequest,
    res
  );
  return events;
}

const result = (answer: string): AgentResult => ({
  answer,
  steps: ['Reading Layouts › Work in layers'],
  links: ['/layouts/layers'],
  generations: [],
  stopReason: 'end_turn',
  pending: null,
});

const key = (purpose: string): string => createHmac('sha256', 'salt').update(purpose).digest('hex');
const SESSION = 'abc12345-tab';
const questionFor = (door: string) => ({
  door,
  sessionId: 'abc12345-tab',
  question: 'Add a bin for M3 screws.',
  page: door === 'app' ? 'app/layout' : '/layouts/layers',
  locale: 'en',
  turns: [],
});
const browserCall = { type: 'tool_use', id: 'toolu_b', name: 'read_my_layout', input: {} };
const generation = {
  spanId: 's',
  model: 'claude-opus-5-5',
  inputTokens: 100,
  outputTokens: 400,
  cacheReadTokens: 0,
  cacheWriteTokens: 400,
  costUsd: 0,
  latencySeconds: 1,
  firstTokenSeconds: null,
  stopReason: 'tool_use',
  text: '',
  toolCalls: [{ name: 'read_my_layout', input: {} }],
};

describe('docs-ask streaming', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.counts.clear();
    mocks.rests.clear();
    vi.stubEnv('DOCS_ASSISTANT_ENABLED', 'true');
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('TOKEN_SALT', 'salt');
  });
  afterEach(() => vi.unstubAllEnvs());

  it('escapes line and paragraph separators, so each event stays on its data line', async () => {
    const content = [{ type: 'text', text: 'Fach A\u2028Fach B\u2029Fach C' }];
    mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
      options.send({ type: 'message', content } as never);
      return Promise.resolve(result('Fach A'));
    });
    const { res, chunks } = streamResponse();
    const mod = await import('./docs-ask.js');
    await mod.default(
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: { ...questionFor('docs'), op: 'ask' },
        on: vi.fn(),
      } as unknown as VercelRequest,
      res
    );
    const message = chunks.find((chunk) => chunk.startsWith('event: message\n'));
    expect(message).not.toMatch(/[\u2028\u2029]/);
    const data = /^data: (.*)$/m.exec(message ?? '')?.[1] ?? '';
    expect(JSON.parse(data)).toMatchObject({ content });
  });

  it('signs a turn over the messages that it streamed, and not a turn without an answer', async () => {
    const content = [{ type: 'text', text: 'Layers stack bins.' }];
    mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
      options.send({ type: 'message', content } as never);
      return Promise.resolve(result('Layers stack bins.'));
    });
    const events = await ask();
    expect(events.find((e) => e.event === 'message')?.data).toMatchObject({ content });
    const turn = events.find((e) => e.event === 'done')?.data.turn as StoredTurn;
    const key = createHmac('sha256', 'salt').update('docs-ask turn signature').digest('hex');
    expect(turnSigned(key, { ...turn, messages: [content] }, SESSION)).toBe(true);
    expect(
      turnSigned(key, { ...turn, messages: [[{ type: 'text', text: 'Changed.' }]] }, SESSION)
    ).toBe(false);

    mocks.runAgent.mockResolvedValueOnce(result(''));
    const empty = (await ask()).find((e) => e.event === 'done');
    expect(empty?.data.turn).toMatchObject({ signature: null });
  });

  it('ends a turn that calls a browser tool with a signed pending envelope and no done', async () => {
    mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
      options.send({ type: 'message', content: [browserCall] } as never);
      return Promise.resolve({
        ...result(''),
        generations: [{ ...generation, cacheReadTokens: 30_000 }],
        pending: { calls: [{ id: 'toolu_b', name: 'read_my_layout', input: {} }], rounds: 1 },
      });
    });
    const { events } = await post({
      op: 'ask',
      sessionId: 'abc12345-tab',
      question: 'What is in my drawer?',
      page: '/layouts/layers',
      locale: 'en',
      turns: [],
    });
    expect(events.map((e) => e.event)).toEqual(['start', 'message', 'pending']);
    const { pending, calls } = events[2]?.data as {
      pending: Record<string, unknown> & { signature: string };
      calls: unknown[];
    };
    expect(calls).toEqual([{ id: 'toolu_b', name: 'read_my_layout', input: {} }]);
    // The running total of the rounds so far: what the last round read and wrote.
    expect(pending).toMatchObject({
      messages: [[browserCall]],
      results: [],
      rounds: 1,
      tokens: 30_900,
    });
    const { signature, ...fields } = pending;
    expect(signature).toBe(
      pendingSignature(key('docs-ask pending signature'), fields as never, SESSION)
    );
  });

  /** A request that does part of the work of a question, then calls a browser tool. */
  function waitsForBrowser(part: { costUsd: number; step: string; link: string }) {
    mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
      options.send({ type: 'message', content: [browserCall] } as never);
      const spent = { ...generation, costUsd: part.costUsd };
      options.progress.generations.push(spent);
      options.progress.steps.push(part.step);
      options.progress.links.push(part.link);
      return Promise.resolve({
        ...result(''),
        generations: [spent],
        pending: { calls: [{ id: 'toolu_b', name: 'read_my_layout', input: {} }], rounds: 1 },
      });
    });
  }
  type Signed = Record<string, unknown> & {
    signature: string;
    trace: { id: string; seconds: number; costUsd: number; steps: string[]; links: string[] };
  };
  const signedEnvelope = (events: { event: string; data: Record<string, unknown> }[]) => {
    const pending = (events.find((e) => e.event === 'pending')?.data as { pending: Signed })
      .pending;
    const { signature, ...fields } = pending;
    expect(signature).toBe(
      pendingSignature(key('docs-ask pending signature'), fields as never, SESSION)
    );
    return pending;
  };
  const startTrace = (events: { event: string; data: Record<string, unknown> }[]) =>
    events.find((e) => e.event === 'start')?.data.traceId;

  it('signs the trace of the question into the envelope, under the trace id of its start', async () => {
    waitsForBrowser({ costUsd: 0.25, step: 'Reading your layout', link: '/layouts/layers' });
    const { events } = await post({
      op: 'ask',
      sessionId: 'abc12345-tab',
      question: 'What is in my drawer?',
      page: '/layouts/layers',
      locale: 'en',
      turns: [],
    });
    const { trace } = signedEnvelope(events);
    expect(trace).toMatchObject({
      id: startTrace(events),
      costUsd: 0.25,
      steps: ['Reading your layout'],
      links: ['/layouts/layers'],
    });
    expect(trace.seconds).toBeGreaterThanOrEqual(0);
  });

  describe('resume', () => {
    const shared = { callId: 'toolu_b', status: 'shared', data: { name: 'Desk' } };
    function envelope(overrides: Record<string, unknown> = {}) {
      const fields = {
        question: 'What is in my drawer?',
        page: '/layouts/layers',
        locale: 'en',
        messages: [[browserCall]],
        results: [],
        rounds: 1,
        tokens: 1_000,
        issuedAt: Date.now(),
        nonce: crypto.randomUUID(),
        ...overrides,
      };
      return {
        ...fields,
        signature: pendingSignature(key('docs-ask pending signature'), fields, SESSION),
      };
    }
    const resume = (pending: unknown, results: unknown[] = [shared]) =>
      post({ op: 'resume', sessionId: 'abc12345-tab', pending, results, turns: [] });

    it('answers the browser call with its result, goes on, and signs the whole turn', async () => {
      const final = [{ type: 'text', text: 'Your Desk layout.' }];
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        expect(options.firstRound).toBe(1);
        expect(options.messages.at(-1)).toEqual({
          role: 'user',
          content: [
            { type: 'tool_result', tool_use_id: 'toolu_b', content: 'The layout is Desk.' },
          ],
        });
        options.send({ type: 'message', content: final } as never);
        return Promise.resolve(result('Your Desk layout.'));
      });
      const { events } = await resume(envelope());
      const turn = events.find((e) => e.event === 'done')?.data.turn as StoredTurn;
      expect(turn.results).toEqual([shared]);
      expect(
        turnSigned(
          key('docs-ask turn signature'),
          { ...turn, messages: [[browserCall], final] },
          SESSION
        )
      ).toBe(true);
    });

    const changeCall = (id: string) => ({ ...browserCall, id, name: 'propose_changes' });
    const changed = (callId: string, outcome: string) => ({
      callId,
      status: 'shared',
      data: { name: 'Desk', outcome },
    });
    it.each([
      {
        after: 'an applied change',
        calls: [changeCall('a')],
        results: [changed('a', 'applied')],
        applied: true,
      },
      {
        after: 'an applied change beside a read',
        calls: [browserCall, changeCall('a')],
        results: [shared, changed('a', 'applied')],
        applied: true,
      },
      { after: 'a read', calls: [browserCall], results: [shared], applied: false },
      {
        after: 'a refused change',
        calls: [changeCall('a')],
        results: [changed('a', 'refused')],
        applied: false,
      },
      {
        after: 'a declined change',
        calls: [changeCall('a')],
        results: [{ callId: 'a', status: 'declined' }],
        applied: false,
      },
      {
        after: 'one applied and one refused change',
        calls: [changeCall('a'), changeCall('b')],
        results: [changed('a', 'applied'), changed('b', 'refused')],
        applied: false,
      },
    ])('tells the agent after $after: $applied', async ({ calls, results, applied }) => {
      mocks.runAgent.mockResolvedValueOnce(result('Done.'));
      expect((await resume(envelope({ messages: [calls] }), results)).status).toBe(200);
      expect(mocks.runAgent.mock.calls[0]?.[0]).toMatchObject({ changesApplied: applied });
    });

    it('does not count a change that an earlier request of the turn applied', async () => {
      mocks.runAgent.mockResolvedValueOnce(result('Done.'));
      const pending = envelope({
        messages: [[changeCall('a')], [browserCall]],
        results: [changed('a', 'applied')],
        rounds: 2,
      });
      expect((await resume(pending)).status).toBe(200);
      expect(mocks.runAgent.mock.calls[0]?.[0]).toMatchObject({ changesApplied: false });
    });

    it('keeps the trace id of the first request and adds the second to its totals', async () => {
      waitsForBrowser({ costUsd: 0.25, step: 'Reading your layout', link: '/layouts/layers' });
      const asked = await post({
        op: 'ask',
        sessionId: 'abc12345-tab',
        question: 'What is in my drawer?',
        page: '/layouts/layers',
        locale: 'en',
        turns: [],
      });
      const first = signedEnvelope(asked.events);

      waitsForBrowser({ costUsd: 0.5, step: 'Reading your layout again', link: '/bins' });
      const resumed = await resume(first);
      expect(resumed.status).toBe(200);
      const { trace } = signedEnvelope(resumed.events);
      expect(startTrace(resumed.events)).toBe(first.trace.id);
      expect(trace).toMatchObject({
        id: first.trace.id,
        costUsd: 0.75,
        steps: ['Reading your layout', 'Reading your layout again'],
        links: ['/layouts/layers', '/bins'],
      });
      expect(trace.seconds).toBeGreaterThanOrEqual(first.trace.seconds);
    });

    it('carries one trace id through an ask and its resume', async () => {
      mocks.sendAskTrace.mockClear();
      waitsForBrowser({ costUsd: 0.25, step: 'Reading your layout', link: '/layouts/layers' });
      const asked = await post({
        op: 'ask',
        sessionId: 'abc12345-tab',
        question: 'What is in my drawer?',
        page: '/layouts/layers',
        locale: 'en',
        turns: [],
        analytics: true,
      });
      const first = signedEnvelope(asked.events);
      const id = startTrace(asked.events);
      expect(asked.events.find((e) => e.event === 'pending')?.data.traceId).toBe(id);
      mocks.runAgent.mockImplementationOnce(() => Promise.resolve(result('Your Desk layout.')));
      const resumed = await post({
        op: 'resume',
        sessionId: 'abc12345-tab',
        pending: first,
        results: [shared],
        turns: [],
        analytics: true,
      });
      expect(resumed.status).toBe(200);
      expect(startTrace(resumed.events)).toBe(id);
      expect(resumed.events.find((e) => e.event === 'done')?.data.traceId).toBe(id);
      const sent = mocks.sendAskTrace.mock.calls.map(([trace]) => trace as Record<string, unknown>);
      expect(sent.map((trace) => trace.traceId)).toEqual([id, id]);
      expect(sent[0]).toMatchObject({ waitsFor: ['read_my_layout'] });
      expect(sent[0]?.earlier).toBeUndefined();
      expect(sent[1]).toMatchObject({ earlier: first.trace });
      expect(sent[1]?.waitsFor).toBeUndefined();
    });

    it('goes on from an envelope without a trace, and starts its trace at this request', async () => {
      waitsForBrowser({ costUsd: 0.5, step: 'Reading your layout', link: '/bins' });
      const { events, status } = await resume(envelope());
      expect(status).toBe(200);
      const { trace } = signedEnvelope(events);
      expect(trace).toMatchObject({
        id: startTrace(events),
        costUsd: 0.5,
        steps: ['Reading your layout'],
      });
    });

    it('checks a resume against the running total that the envelope signed', async () => {
      let floor = -1;
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        floor = options.sizeFloor ?? -1;
        return Promise.resolve(result('Fine.'));
      });
      await resume(envelope({ tokens: 120_000 }));
      expect(floor).toBeGreaterThan(120_000);
    });

    // The text before a call is narration, so it never becomes the answer in history.
    it('ends a turn that the size check stops with the notice, and keeps no turn', async () => {
      const lead = { type: 'text', text: 'I will read your layout first.' };
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        options.send({ type: 'notice', code: 'tooLong' });
        return Promise.resolve(result(''));
      });
      const { events } = await resume(
        envelope({ messages: [[lead, browserCall]], tokens: SIZE_BUDGET_TOKENS })
      );
      expect(events.map((e) => e.event)).toEqual(['start', 'notice', 'done']);
      expect((events.at(-1)?.data.turn as StoredTurn).signature).toBeNull();
    });

    it('puts the code of the notice in the trace', async () => {
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        options.send({ type: 'notice', code: 'tooLong' });
        return Promise.resolve(result(''));
      });
      await ask(true);
      expect(mocks.sendAskTrace).toHaveBeenCalledWith(
        expect.objectContaining({ answer: '', notice: 'tooLong' })
      );
    });

    it('puts the size limit that the question reached in the trace', async () => {
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        options.progress.sizeLimit = true;
        return Promise.resolve(result('Fine.'));
      });
      await ask(true);
      expect(mocks.sendAskTrace).toHaveBeenCalledWith(
        expect.objectContaining({ answer: 'Fine.', notice: undefined, sizeLimit: true })
      );
    });

    it('counts a turn that comes back to no budget, only with analytics on', async () => {
      mocks.rests.add('docs');
      const body = { op: 'resume', sessionId: SESSION, results: [shared], turns: [] };
      expect((await post({ ...body, pending: envelope() })).status).toBe(429);
      expect(mocks.sendAskRefusal).not.toHaveBeenCalled();
      const { status, body: refusal } = await post({
        ...body,
        pending: envelope(),
        analytics: true,
      });
      expect(status).toBe(429);
      expect(refusal).toMatchObject({ code: 'RESTING' });
      expect(mocks.sendAskRefusal.mock.calls).toEqual([
        [{ code: 'resting', door: 'docs', staff: false, resumed: true }],
      ]);
    });

    it('counts a question that finds the budget gone before its first model call', async () => {
      mocks.runAgent.mockImplementation((options: AgentOptions) => {
        options.send({ type: 'notice', code: 'resting' });
        return Promise.resolve(result(''));
      });
      const back = { op: 'resume', sessionId: SESSION, results: [shared], turns: [] };
      await ask(false);
      await post({ ...back, pending: envelope() });
      expect(mocks.sendAskRefusal).not.toHaveBeenCalled();
      await ask(true);
      await post({ ...back, pending: envelope(), analytics: true });
      const refusal = { code: 'resting', door: 'docs', staff: false };
      expect(mocks.sendAskRefusal.mock.calls).toEqual([[refusal], [{ ...refusal, resumed: true }]]);
    });

    it('counts no refusal once a model call started, or for another notice', async () => {
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        options.progress.level = { on: 'standard' };
        options.send({ type: 'notice', code: 'resting' });
        return Promise.resolve(result(''));
      });
      await ask(true);
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        options.send({ type: 'notice', code: 'refusal' });
        return Promise.resolve(result(''));
      });
      await ask(true);
      expect(mocks.sendAskTrace).toHaveBeenCalledTimes(2);
      expect(mocks.sendAskRefusal).not.toHaveBeenCalled();
    });

    it('runs one envelope once', async () => {
      mocks.runAgent.mockResolvedValue(result('Once.'));
      const pending = envelope();
      expect((await resume(pending)).status).toBe(200);
      const again = await resume(pending);
      expect(again.status).toBe(409);
      expect(mocks.runAgent).toHaveBeenCalledTimes(1);
    });

    it('refuses an edited, expired or unmatched envelope before it claims the nonce', async () => {
      const pending = envelope();
      expect((await resume({ ...pending, rounds: 0 })).status).toBe(400);
      expect((await resume({ ...pending, question: 'Other?' })).status).toBe(400);
      expect((await resume(envelope({ issuedAt: Date.now() - 16 * 60 * 1000 }))).status).toBe(410);
      expect((await resume(pending, [{ ...shared, callId: 'toolu_x' }])).status).toBe(400);
      expect((await resume(pending, [shared, shared])).status).toBe(400);
      expect(
        (await resume(pending, [shared, { callId: 'toolu_x', status: 'declined' }])).status
      ).toBe(400);
      expect(
        (await resume(pending, [{ callId: 'toolu_b', status: 'shared', data: { name: 7 } }])).status
      ).toBe(400);
      expect(mocks.runAgent).not.toHaveBeenCalled();
      mocks.runAgent.mockResolvedValueOnce(result('Now.'));
      expect((await resume(pending)).status).toBe(200);
    });
  });

  describe('a request that the reader passed with a new question', () => {
    const turnKey = key('docs-ask turn signature');
    function passedEnvelope(head = SESSION) {
      const fields = {
        question: 'What is in my drawer?',
        page: '/layouts/layers',
        locale: 'en',
        messages: [[browserCall]],
        results: [],
        rounds: 1,
        tokens: 1_000,
        issuedAt: Date.now(),
        nonce: crypto.randomUUID(),
      };
      return {
        ...fields,
        signature: pendingSignature(key('docs-ask pending signature'), fields, head),
      };
    }
    const answered = [{ type: 'text', text: 'Sure.' }];
    function answers(): AgentOptions['messages'][] {
      const seen: AgentOptions['messages'][] = [];
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        seen.push(options.messages);
        options.send({ type: 'message', content: answered } as never);
        return Promise.resolve(result('Sure.'));
      });
      return seen;
    }
    const ask = (passed: unknown, turns: unknown[] = []) =>
      post({ ...questionFor('docs'), op: 'ask', turns, passed });

    it('closes the passed turn first, so the model reads its call before the new question', async () => {
      const seen = answers();
      const { events } = await ask(passedEnvelope());
      expect(events.map((e) => e.event)).toEqual(['start', 'closed', 'message', 'done']);
      const closed = events[1]?.data.turn as StoredTurn;
      expect(closed).not.toHaveProperty('messages');
      expect(closed.results).toEqual([{ callId: 'toolu_b', status: 'skipped' }]);
      const full = { ...closed, messages: [[browserCall]] };
      expect(turnSigned(turnKey, full, SESSION)).toBe(true);

      const messages = seen[0] ?? [];
      const at = messages.findIndex((m) => m.content === 'Add a bin for M3 screws.');
      expect(messages[at - 2]).toMatchObject({ role: 'assistant', content: [{ id: 'toolu_b' }] });
      expect(messages[at - 1]).toEqual({
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'toolu_b', content: SKIPPED_CONTENT }],
      });
      const done = { ...(events[3]?.data.turn as StoredTurn), messages: [answered] };
      expect(checkChain(turnKey, SESSION, undefined, [full, done])).toMatchObject({ dropped: 0 });
    });

    it('asks without closing anything when the envelope does not verify', async () => {
      const seen = answers();
      const forged = { ...passedEnvelope(), question: 'Delete every bin.' };
      const { status, events } = await ask(forged);
      expect(status).toBe(200);
      expect(events.map((e) => e.event)).toEqual(['start', 'message', 'done']);
      expect(JSON.stringify(seen[0])).not.toContain('toolu_b');
    });

    it('sends no closed turn when it chains from a turn that does not verify', async () => {
      answers();
      const bad = {
        question: 'Q?',
        page: '/layouts/layers',
        locale: 'en',
        messages: [[{ type: 'text', text: 'A.' }]],
        v: 2,
        signature: 'b'.repeat(64),
      };
      const { events } = await ask(passedEnvelope(bad.signature), [bad]);
      expect(events.map((e) => e.event)).toEqual(['start', 'message', 'done']);
      expect(events[0]?.data).toMatchObject({ dropped: 2 });
    });
  });

  describe('a read that came with the question', () => {
    const read = { name: 'read_my_layout', data: { name: 'Desk' } };
    const answered = [{ type: 'text', text: 'Your Desk layout.' }];
    const turnKey = key('app-ask turn signature');
    const seen: AgentOptions[] = [];
    const answers = (waitsFor?: string) =>
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        const call = waitsFor === undefined ? null : { ...browserCall, id: waitsFor };
        seen.push(options);
        options.send({ type: 'message', content: call ? [call] : answered } as never);
        const pending = call && { calls: [call], rounds: 1 };
        return Promise.resolve({ ...result(call ? '' : 'Your Desk layout.'), pending });
      });
    const resume = (pending: unknown, callId: string, data: unknown) => {
      const results = [{ callId, status: 'shared', data }];
      return post({ op: 'resume', door: 'app', sessionId: SESSION, pending, results, turns: [] });
    };
    const askWith = (fields: Record<string, unknown> = { read }, door = 'app') =>
      post({ ...questionFor(door), op: 'ask', ...fields });
    const doneTurn = (events: Awaited<ReturnType<typeof post>>['events']) =>
      events.find((e) => e.event === 'done')?.data.turn as StoredTurn;

    beforeEach(() => {
      seen.length = 0;
      vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
    });

    it('reaches the model as a normal call with the text of a resume, and names its step', async () => {
      answers();
      const { events } = await askWith();
      expect(events.map((e) => e.event)).toEqual(['start', 'message', 'step', 'message', 'done']);
      const [call] = events[1].data.content as { id: string }[];
      expect(call).toEqual({ ...browserCall, id: call.id });
      const label = 'Reading your layout';
      expect(events[2].data).toMatchObject({ id: call.id, state: 'done', label });
      const options = seen[0];
      expect(options?.messages.map((m) => m.role)).toEqual(['user', 'system', 'assistant', 'user']);
      expect(options).toMatchObject({ firstRound: 0, clientResults: 1 });
      expect(options?.progress.steps).toEqual([label]);

      answers(call.id);
      const { pending } = (await askWith({})).events.at(-1)?.data ?? {};
      expect(options?.sizeFloor).toBeGreaterThan(seen[1]?.sizeFloor ?? Infinity);
      answers();
      await resume(pending, call.id, read.data);
      expect(seen[2]?.messages).toEqual(options?.messages);
    });

    it('is part of the signed turn, which a second question sends back', async () => {
      answers();
      const first = await askWith();
      const turn = doneTurn(first.events);
      expect(turn.messages).toEqual([first.events[1]?.data.content, answered]);
      expect(turn.results).toMatchObject([{ status: 'shared', data: read.data }]);
      expect(turnSigned(turnKey, turn, SESSION)).toBe(true);
      answers();
      const next = await askWith({ turns: [turn] });
      expect(next.events[0]?.data).not.toHaveProperty('dropped');
      expect(seen[1]?.messages.slice(0, 4)).toEqual(seen[0]?.messages);
    });

    it('goes on after a resume of a later call, and signs both reads', async () => {
      answers('toolu_b');
      const { events } = await askWith();
      const { pending } = events.at(-1)?.data ?? {};
      expect(pending).toMatchObject({ rounds: 1, results: [{ data: read.data }] });
      answers();
      const resumed = await resume(pending, 'toolu_b', { name: 'Shelf' });
      expect(resumed.events.map((e) => e.event)).toEqual(['start', 'message', 'done']);
      expect(seen[1]).toMatchObject({ firstRound: 1, clientResults: 2 });
      expect(seen[1]?.messages.slice(0, 4)).toEqual(seen[0]?.messages);
      const turn = doneTurn(resumed.events);
      expect(turn.messages).toHaveLength(3);
      expect(turn.results).toHaveLength(2);
      expect(turnSigned(turnKey, turn, SESSION)).toBe(true);
    });

    it.each([
      ['a name that is not one of the reads', { ...read, name: 'propose_changes' }, 'app'],
      ['data that does not fit the read', { ...read, data: { title: 'Desk' } }, 'app'],
      ['the docs door', read, 'docs'],
    ])('is refused with a 400 for %s', async (_case, sent, door) => {
      expect((await askWith({ read: sent }, door)).status).toBe(400);
      expect(mocks.runAgent).not.toHaveBeenCalled();
      expect(mocks.counts.size).toBe(0);
    });
  });

  it('answers a failed spend reservation with an error, not the resting notice', async () => {
    mocks.reserveAskSpend.mockRejectedValue(new Error('redis down'));
    mocks.runAgent.mockImplementation(async (options: AgentOptions) => {
      await options.budget.reserve();
      return result('never');
    });
    const events = await ask();
    expect(events.map((e) => e.event)).toEqual(['start', 'error']);
    expect(events[1]?.data).toEqual({ code: 'failed' });
  });

  it.each([
    [400, 'invalid_request_error', 'unavailable'],
    [529, 'overloaded_error', 'busy'],
  ])('sends an API error %i %s as %s, and its text nowhere', async (status, type, code) => {
    const secret = 'Your credit balance is too low';
    const logged = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const body = { type: 'error', error: { type, message: secret } };
    mocks.runAgent.mockRejectedValue(
      Anthropic.APIError.generate(status, body, undefined, new Headers())
    );
    const events = await ask(true);
    expect(events.map((e) => e.event)).toEqual(['start', 'error']);
    expect(events[1]?.data).toEqual({ code });
    const sent = [events, logged.mock.calls, mocks.sendAskTrace.mock.calls];
    logged.mockRestore();
    expect(sent[1]).toHaveLength(1);
    expect(sent[2]).toHaveLength(1);
    expect(JSON.stringify(sent)).not.toContain(secret);
  });

  it('sends a trace with the pages read only when the reader allows analytics', async () => {
    mocks.runAgent.mockImplementation((options: AgentOptions) => {
      options.progress.links.push('/layouts/layers');
      return Promise.resolve(result('Layers stack bins.'));
    });
    await ask(false);
    expect(mocks.sendAskTrace).not.toHaveBeenCalled();
    await ask(true);
    expect(mocks.sendAskTrace).toHaveBeenCalledWith(
      expect.objectContaining({ links: ['/layouts/layers'], answer: 'Layers stack bins.' })
    );
  });

  it("gives the trace the panel's facts, and answers a question whose facts do not parse", async () => {
    mocks.runAgent.mockResolvedValue(result('Layers stack bins.'));
    const body = {
      op: 'ask',
      sessionId: 'abc12345-tab',
      question: 'How do layers work?',
      page: '/layouts/layers',
      locale: 'en',
      turns: [],
      analytics: true,
    };
    const client = { load: 'load-0001', retry: true, shown: 2, stored: 2 };
    expect((await post({ ...body, client })).status).toBe(200);
    expect(mocks.sendAskTrace).toHaveBeenLastCalledWith(
      expect.objectContaining({ chat: { sent: 0, dropped: 0, client } })
    );
    const { events } = await post({ ...body, client: { ...client, stored: -1 } });
    expect(events.map((e) => e.event)).toContain('done');
    expect(mocks.sendAskTrace).toHaveBeenLastCalledWith(
      expect.objectContaining({ chat: { sent: 0, dropped: 0 } })
    );
  });

  // The model sees the system prompt with the page map, the tools and the
  // messages; runAgent builds its request from these alone. The hash pins the
  // docs request: only a change to the docs door's own prompt or tools may
  // move it, never work on the app door.
  it('sends the model the docs request of main, byte for byte, while the app door is off', async () => {
    let seen: AgentOptions | null = null;
    mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
      seen = options;
      return Promise.resolve(result('Fine.'));
    });
    expect((await post({ ...questionFor('docs'), op: 'ask' })).status).toBe(200);
    const options = seen as AgentOptions | null;
    const request = JSON.stringify({
      system: SYSTEM_PROMPT,
      map: options?.corpus.map,
      tools: options?.tools,
      messages: options?.messages,
    });
    expect(createHash('sha256').update(request).digest('hex')).toBe(
      'cbbbb74486b20c7ce93c7032fe75d013355c61f962132ca60e5d73e11767c92e'
    );
  });

  describe('the app door', () => {
    it('stays off until its own switch is on, apart from the docs switch', async () => {
      const off = await post({ ...questionFor('app'), op: 'ask' });
      expect(off.status).toBe(503);
      vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
      vi.stubEnv('DOCS_ASSISTANT_ENABLED', 'false');
      mocks.runAgent.mockResolvedValueOnce(result('Done.'));
      expect((await post({ ...questionFor('app'), op: 'ask' })).status).toBe(200);
      expect((await post({ ...questionFor('docs'), op: 'ask' })).status).toBe(503);
    });

    it('takes the questions of one day from an asker, then refuses with the time, and counts no other request', async () => {
      vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
      vi.stubEnv('APP_ASSISTANT_DAILY_QUESTIONS', '2');
      mocks.runAgent.mockImplementation((options: AgentOptions) => {
        options.progress?.generations.push(generation);
        return Promise.resolve(result('Done.'));
      });
      const app = { ...questionFor('app'), op: 'ask' };
      // A question that another gate refuses does not use the day.
      expect((await post({ ...app, turns: 'nope' })).status).toBe(400);
      expect((await post(app)).status).toBe(200);
      expect((await post(app)).status).toBe(200);
      const refused = await post(app);
      expect(refused.status).toBe(429);
      expect(refused.body).toMatchObject({
        code: 'DAILY_LIMIT',
        limit: 2,
        backAt: expect.stringMatching(/T00:00:00\.000Z$/) as unknown,
      });
      expect(mocks.runAgent).toHaveBeenCalledTimes(2);
      // The docs door has no limit for one reader.
      for (let n = 0; n < 3; n++) {
        expect((await post({ ...questionFor('docs'), op: 'ask' })).status).toBe(200);
      }
      expect([...mocks.counts.values()]).toEqual([2]);
    });

    describe('with Quick', () => {
      const app = { ...questionFor('app'), op: 'ask' };
      const quickOf = (call: number) =>
        (mocks.runAgent.mock.calls[call]?.[0] as AgentOptions | undefined)?.quick;

      const signKey = createHmac('sha256', 'salt')
        .update('app-ask pending signature')
        .digest('hex');
      const envelope = (on: 'quick' | 'standard') => {
        const fields = {
          question: 'Add a bin for M3 screws.',
          page: 'app/layout',
          locale: 'en',
          messages: [[{ ...browserCall, name: 'propose_changes' }]],
          results: [],
          rounds: 1,
          tokens: 1_000,
          level: { on },
          issuedAt: Date.now(),
          nonce: crypto.randomUUID(),
        };
        return { ...fields, signature: pendingSignature(signKey, fields, SESSION) };
      };
      const resume = (on: 'quick' | 'standard', outcome: string, reason?: string) =>
        post({
          op: 'resume',
          door: 'app',
          sessionId: SESSION,
          pending: envelope(on),
          results: [
            { callId: 'toolu_b', status: 'shared', data: { name: 'Desk', outcome, reason } },
          ],
          turns: [],
        });

      beforeEach(() => {
        vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
        vi.stubEnv('ASK_AI_QUICK_SHARE', '50');
        mocks.runAgent.mockResolvedValue(result('Done.'));
      });

      it('answers on the level that the panel sends, and tells it at the start', async () => {
        const { events } = await post({ ...app, level: 'quick' });
        expect(quickOf(0)?.start).toEqual({ on: 'quick' });
        expect(events[0]).toMatchObject({ event: 'start', data: { level: { on: 'quick' } } });
        await post({ ...app, level: 'standard', stepUp: true });
        expect(quickOf(1)?.start).toEqual({ on: 'standard', stepUp: 'asked' });
      });

      describe('after an answer from a docs page', () => {
        const read = {
          type: 'tool_use',
          id: 'toolu_p',
          name: 'read_page',
          input: { link: '/cutouts/arranging' },
        };
        const earlier = {
          question: 'How do I move a row of cutouts?',
          page: 'app/designer/cutouts',
          locale: 'en',
          v: 2 as const,
          messages: [[read], [{ type: 'text', text: 'Group them with Ctrl+G.' }]],
          compact: true as const,
          tokens: 1_000,
        };
        const turns = [
          {
            ...earlier,
            signature: turnSignature(key('app-ask turn signature'), earlier, SESSION),
          },
        ];
        // The earlier turn: the question, its context, the read, its result and the answer.
        const history = (call: number) =>
          (mocks.runAgent.mock.calls[call]?.[0] as AgentOptions).messages.slice(0, 5);

        beforeEach(() => {
          mocks.pages = {
            '/cutouts/arranging': {
              group: 'Cutouts',
              title: 'Arrange cutouts',
              url: 'https://x.test/docs/cutouts/arranging',
              // Past the size that an earlier turn keeps whole.
              markdown: `# Arrange cutouts {#arranging}\n\n${'Move them. '.repeat(200)}\n\nPress Ctrl+G to group them.`,
              labels: [],
            },
          };
        });
        afterEach(() => {
          mocks.pages = {};
        });

        it('gives Quick the text of the page, and Standard its outline', async () => {
          await post({ ...app, turns, level: 'quick' });
          await post({ ...app, turns, level: 'standard' });
          // Standard has no money, so Quick answers a question that wanted Standard.
          mocks.rests.add('app');
          await post({ ...app, turns, level: 'standard' });
          expect(quickOf(2)?.start).toEqual({ on: 'quick' });
          const holdsText = [0, 1, 2].map((call) =>
            JSON.stringify(history(call)).includes('Press Ctrl+G to group them.')
          );
          expect(holdsText).toEqual([true, false, true]);
        });

        it('goes on with the same chat after a browser call, also on Standard', async () => {
          const change = { ...browserCall, name: 'propose_changes' };
          mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
            options.send({ type: 'message', content: [change] } as never);
            return Promise.resolve({
              ...result(''),
              level: { on: 'quick' },
              pending: { calls: [change], rounds: 1 },
            });
          });
          const { events } = await post({ ...app, turns, level: 'quick' });
          const { pending } = events.find((e) => e.event === 'pending')?.data as {
            pending: Record<string, unknown>;
          };
          expect(pending.wholeDocs).toBe(true);
          const refused = { name: 'Desk', outcome: 'refused' };
          const { status } = await post({
            op: 'resume',
            door: 'app',
            sessionId: SESSION,
            pending,
            results: [{ callId: 'toolu_b', status: 'shared', data: refused }],
            turns,
          });
          expect(status).toBe(200);
          expect(quickOf(1)?.start).toEqual({
            on: 'standard',
            stepUp: 'refused',
          });
          expect(history(1)).toEqual(history(0));
        });
      });

      it('tells at the start what the asker has left after this question, and not again after a resume', async () => {
        vi.stubEnv('APP_ASSISTANT_DAILY_QUESTIONS', '3');
        vi.stubEnv('APP_ASSISTANT_QUICK_DAILY_QUESTIONS', '5');
        // A turn without a model call gives its question back.
        mocks.runAgent.mockImplementation((options: AgentOptions) => {
          options.progress?.generations.push(generation);
          return Promise.resolve(result('Done.'));
        });
        const left = async (level: string) =>
          (await post({ ...app, level })).events[0]?.data.left as Record<string, unknown>;
        expect(await left('standard')).toMatchObject({ standard: 2, quick: 5 });
        expect(await left('quick')).toMatchObject({ standard: 2, quick: 4 });
        await left('standard');
        expect(await left('standard')).toMatchObject({ standard: 0, quick: 4 });
        // Quick answers in place of Standard now, and uses one of its own.
        expect(await left('standard')).toMatchObject({ standard: 0, quick: 3 });
        const resumed = await post({
          op: 'resume',
          door: 'app',
          sessionId: SESSION,
          pending: envelope('quick'),
          results: [{ callId: 'toolu_b', status: 'shared', data: { name: 'Desk' } }],
          turns: [],
        });
        expect(resumed.events[0]).toMatchObject({ event: 'start' });
        expect(resumed.events[0]?.data).not.toHaveProperty('left');
        const docs = await post({ ...questionFor('docs'), op: 'ask' });
        expect(docs.events[0]).toMatchObject({ event: 'start' });
        expect(docs.events[0]?.data).not.toHaveProperty('left');
      });

      it('leaves the question as it was without a level, at the docs door, and while Quick is off', async () => {
        const plain = await post(app);
        expect(plain.events[0]?.data).not.toHaveProperty('level');
        await post({ ...questionFor('docs'), op: 'ask', level: 'quick' });
        vi.stubEnv('ASK_AI_QUICK_SHARE', '');
        await post({ ...app, level: 'quick' });
        expect([0, 1, 2].map(quickOf)).toEqual([undefined, undefined, undefined]);
      });

      it('goes on with Standard after the app refused a change of Quick, and only while the day has a step up', async () => {
        vi.stubEnv('APP_ASSISTANT_DAILY_QUESTIONS', '1');
        // Standard has no money: Quick goes on, and the step up stays for later.
        mocks.rests.add('app');
        await resume('quick', 'refused');
        mocks.rests.clear();
        expect(quickOf(0)?.start).toEqual({ on: 'quick' });
        expect((await resume('quick', 'refused')).status).toBe(200);
        await resume('quick', 'applied');
        await resume('standard', 'refused');
        // A client could report a refusal for each question, so a step up has a count.
        await resume('quick', 'refused');
        expect([1, 2, 3, 4].map((call) => quickOf(call)?.start)).toEqual([
          { on: 'standard', stepUp: 'refused' },
          { on: 'quick' },
          { on: 'standard' },
          { on: 'quick' },
        ]);
        // Quick was turned off while the turn waited: Standard alone goes on.
        const waiting = envelope('quick');
        vi.stubEnv('ASK_AI_QUICK_SHARE', '');
        await post({
          op: 'resume',
          door: 'app',
          sessionId: SESSION,
          pending: waiting,
          results: [{ callId: 'toolu_b', status: 'shared', data: { name: 'Desk' } }],
          turns: [],
        });
        expect(mocks.runAgent).toHaveBeenCalledTimes(6);
        expect(quickOf(5)).toBeUndefined();
      });

      it('stays on Quick, and keeps the step up, when the app had an error with the change', async () => {
        vi.stubEnv('APP_ASSISTANT_DAILY_QUESTIONS', '1');
        await resume('quick', 'refused', PREPARE_FAILED);
        await resume('quick', 'refused', PREPARE_FAILED_GENERAL);
        await resume('quick', 'refused', 'The bin overlaps another bin.');
        expect([0, 1, 2].map((call) => quickOf(call)?.start)).toEqual([
          { on: 'quick' },
          { on: 'quick' },
          { on: 'standard', stepUp: 'refused' },
        ]);
      });
    });

    it('gives the question back when the answer fails before a model call ends', async () => {
      vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
      vi.stubEnv('APP_ASSISTANT_DAILY_QUESTIONS', '1');
      const app = { ...questionFor('app'), op: 'ask' };
      mocks.runAgent.mockRejectedValueOnce(new Error('overloaded'));
      const { events, countsAtEnd } = await post(app);
      expect(events.map((e) => e.event)).toEqual(['start', 'error']);
      // The panel can read the count again as soon as it has the error.
      expect(countsAtEnd).toEqual([0]);
      // A failure after a model call cost its tokens, so that question stays counted.
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        options.progress?.generations.push(generation);
        return Promise.reject(new Error('overloaded'));
      });
      expect((await post(app)).events.map((e) => e.event)).toEqual(['start', 'error']);
      expect((await post(app)).status).toBe(429);
    });

    it('gives the question back when no model call answered it, such as when the budget refuses the first call', async () => {
      vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
      vi.stubEnv('APP_ASSISTANT_DAILY_QUESTIONS', '1');
      const app = { ...questionFor('app'), op: 'ask' };
      // The agent ends the turn with its notice, and records no model call.
      mocks.runAgent.mockResolvedValueOnce({ ...result(''), stopReason: null });
      const { events, countsAtEnd } = await post(app);
      expect(events.at(-1)?.event).toBe('done');
      expect(countsAtEnd).toEqual([0]);
      expect([...mocks.counts.values()]).toEqual([0]);
    });

    it('lists propose_changes on the docs door only while the app door is on', async () => {
      const listed = async (): Promise<string[]> => {
        let names: string[] = [];
        mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
          names = options.tools.map((tool) => ('name' in tool ? tool.name : ''));
          return Promise.resolve(result('Fine.'));
        });
        await post({ ...questionFor('docs'), op: 'ask' });
        return names;
      };
      const off = await listed();
      expect(off).toContain('read_my_layout');
      expect(off).not.toContain('propose_changes');
      vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
      expect(await listed()).toContain('propose_changes');
    });

    const staffCookie = { cookie: '__Host-gflt_session=staff-token' };
    function staffMode(): void {
      const staff = 'a'.repeat(32);
      vi.stubEnv('APP_ASSISTANT_ENABLED', 'staff');
      vi.stubEnv('APP_ASSISTANT_STAFF', staff);
      mocks.sessions.set(
        'session:staff-token',
        JSON.stringify({
          userId: staff,
          provider: 'google',
          createdAt: 0,
          expiresAt: Date.now() + 60_000,
        })
      );
    }

    it('marks the trace of a staff turn at each door, and keeps the docs door as it is with the app door off', async () => {
      staffMode();
      const cookie = staffCookie;
      let names: string[] = [];
      const listTools = (options: AgentOptions) => {
        names = options.tools.map((tool) => ('name' in tool ? tool.name : ''));
        return Promise.resolve(result('Done.'));
      };
      mocks.runAgent
        .mockImplementationOnce(listTools)
        .mockImplementationOnce(listTools)
        .mockImplementationOnce(listTools);
      const asked = { ...questionFor('app'), op: 'ask', analytics: true };
      expect((await post(asked)).status).toBe(503);
      expect(mocks.sendAskTrace).not.toHaveBeenCalled();
      expect((await post(asked, cookie)).status).toBe(200);
      expect(mocks.sendAskTrace).toHaveBeenLastCalledWith(
        expect.objectContaining({ door: 'app', staff: true })
      );
      expect(names).toContain('propose_changes');
      await post({ ...questionFor('docs'), op: 'ask', analytics: true }, cookie);
      expect(mocks.sendAskTrace).toHaveBeenLastCalledWith(
        expect.objectContaining({ door: 'docs', staff: true })
      );
      expect(names).not.toContain('propose_changes');
      vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
      expect((await post(asked)).status).toBe(200);
      expect(mocks.sendAskTrace).toHaveBeenLastCalledWith(
        expect.objectContaining({ door: 'app', staff: false })
      );
    });

    it('marks the trace of each request of a staff turn that waits for the browser', async () => {
      staffMode();
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        options.send({ type: 'message', content: [browserCall] } as never);
        return Promise.resolve({
          ...result(''),
          pending: { calls: [{ id: 'toolu_b', name: 'read_my_layout', input: {} }], rounds: 1 },
        });
      });
      const asked = { ...questionFor('app'), op: 'ask', analytics: true };
      const { events } = await post(asked, staffCookie);
      const { pending } = events.find((e) => e.event === 'pending')?.data as { pending: unknown };
      const resumed = {
        op: 'resume',
        door: 'app',
        sessionId: SESSION,
        pending,
        results: [{ callId: 'toolu_b', status: 'shared', data: { name: 'Desk' } }],
        turns: [],
        analytics: true,
      };
      expect((await post(resumed)).status).toBe(503);
      mocks.runAgent.mockResolvedValueOnce(result('Your Desk layout.'));
      expect((await post(resumed, staffCookie)).status).toBe(200);
      expect(mocks.sendAskTrace).toHaveBeenCalledTimes(2);
      for (const [trace] of mocks.sendAskTrace.mock.calls) {
        expect(trace).toMatchObject({ door: 'app', staff: true });
      }
    });

    it('asks and resumes an app turn at one effort, so the resume reads the cache of its ask', async () => {
      vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
      const efforts: unknown[] = [];
      const seen = ({ corpus, door, tools, messages, model, effort }: AgentOptions) =>
        efforts.push(
          requestParams(corpus, door, tools, messages, false, model, effort).output_config?.effort
        );
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        seen(options);
        return Promise.resolve(result('Fine.'));
      });
      await post({ ...questionFor('docs'), op: 'ask' });
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        seen(options);
        options.send({ type: 'message', content: [browserCall] } as never);
        return Promise.resolve({
          ...result(''),
          pending: { calls: [{ id: 'toolu_b', name: 'read_my_layout', input: {} }], rounds: 1 },
        });
      });
      const { events } = await post({ ...questionFor('app'), op: 'ask' });
      const { pending } = events.find((e) => e.event === 'pending')?.data as { pending: unknown };
      for (let i = 0; i < 2; i++) {
        mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
          seen(options);
          return Promise.resolve(result('Fine.'));
        });
      }
      await post({
        op: 'resume',
        door: 'app',
        sessionId: SESSION,
        pending,
        results: [{ callId: 'toolu_b', status: 'shared', data: { name: 'Desk' } }],
        turns: [],
      });
      await post({ ...questionFor('app'), op: 'ask', command: { name: 'smooth' } });
      expect(efforts).toEqual(['medium', 'medium', 'medium', 'medium']);
    });

    it('lists propose_changes, runs the browser tools, and signs with its own keys', async () => {
      vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
      const content = [{ type: 'text', text: 'Added.' }];
      let seen: AgentOptions | null = null;
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        seen = options;
        options.send({ type: 'message', content } as never);
        return Promise.resolve(result('Added.'));
      });
      const { events } = await post({ ...questionFor('app'), op: 'ask' });
      const options = seen as AgentOptions | null;
      expect(options?.tools.map((tool) => ('name' in tool ? tool.name : ''))).toContain(
        'propose_changes'
      );
      expect(options?.clientTools?.has('propose_changes')).toBe(true);
      expect(JSON.stringify(options?.messages.at(-1))).toContain('The reader is in the app');
      const turn = events.find((e) => e.event === 'done')?.data.turn as StoredTurn;
      const signed = { ...turn, messages: [content] };
      expect(turnSigned(key('app-ask turn signature'), signed, SESSION)).toBe(true);
      expect(turnSigned(key('docs-ask turn signature'), signed, SESSION)).toBe(false);
    });

    it('drops a docs turn from an app chat, and says so in start', async () => {
      vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
      const content = [{ type: 'text', text: 'Layers stack bins.' }];
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        options.send({ type: 'message', content } as never);
        return Promise.resolve(result('Layers stack bins.'));
      });
      const docsTurn = (await ask()).find((e) => e.event === 'done')?.data.turn as StoredTurn;
      let length = -1;
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        length = options.messages.length;
        return Promise.resolve(result('Fresh.'));
      });
      const replay = { ...docsTurn, messages: [content] };
      const crossed = await post({ ...questionFor('app'), op: 'ask', turns: [replay] });
      expect(crossed.status).toBe(200);
      expect(length).toBe(2);
      expect(crossed.events[0]?.data).toMatchObject({ dropped: 1 });
    });

    it('signs a compact copy and sends its messages, which the panel keeps', async () => {
      vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
      const think = { type: 'thinking', thinking: 'plan', signature: 'sig' };
      const final = [think, { type: 'text', text: 'Added.' }];
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        options.send({ type: 'message', content: final } as never);
        return Promise.resolve(result('Added.'));
      });
      const { events } = await post({ ...questionFor('app'), op: 'ask' });
      const turn = events.find((e) => e.event === 'done')?.data.turn as StoredTurn;
      expect(turn).toMatchObject({ compact: true, messages: [final] });
      expect(turnSigned(key('app-ask turn signature'), turn, SESSION)).toBe(true);
      expect(
        turnSigned(key('app-ask turn signature'), { ...turn, compact: undefined }, SESSION)
      ).toBe(false);
    });
  });

  describe('a photo', () => {
    const jpeg = jpegFile(640, 480);
    const photo = { mediaType: 'image/jpeg', data: Buffer.from(jpeg).toString('base64') };
    const note = {
      sha256: createHash('sha256').update(jpeg).digest('hex'),
      width: 640,
      height: 480,
    };
    const image = {
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: photo.data },
    };
    const asked = { ...questionFor('app'), op: 'ask', photo };
    beforeEach(() => vi.stubEnv('APP_ASSISTANT_ENABLED', 'true'));

    it('goes to the model with its question, counts by its pixels, and leaves only its note', async () => {
      const content = [{ type: 'text', text: 'A caliper.' }];
      let seen: AgentOptions | null = null;
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        seen = options;
        options.send({ type: 'message', content } as never);
        return Promise.resolve(result('A caliper.'));
      });
      const { events } = await post({ ...asked, analytics: true });
      const options = seen as AgentOptions | null;
      expect(options?.messages.at(-2)).toEqual({
        role: 'user',
        content: [image, { type: 'text', text: 'Add a bin for M3 screws.' }],
      });
      expect(options?.sizeFloor).toBeGreaterThan(photoTokens(note));
      const turn = events.find((e) => e.event === 'done')?.data.turn as StoredTurn;
      expect(turn.photo).toEqual(note);
      expect(turnSigned(key('app-ask turn signature'), turn, SESSION)).toBe(true);
      expect(
        turnSigned(key('app-ask turn signature'), { ...turn, photo: undefined }, SESSION)
      ).toBe(false);
      expect(JSON.stringify(events)).not.toContain(photo.data);
      const trace = mocks.sendAskTrace.mock.calls[0]?.[0] as Record<string, unknown>;
      expect(trace.photo).toBe(true);
      expect(JSON.stringify(trace)).not.toContain(note.sha256);
    });

    it('refuses a photo on the docs door, and one that is not a JPEG within the limits', async () => {
      vi.stubEnv('APP_ASSISTANT_ENABLED', 'false');
      const docs = await post({ ...questionFor('docs'), op: 'ask', photo });
      expect(docs.status).toBe(400);
      vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
      const png = Buffer.from(pngFile(4, 4, () => [0, 0, 0])).toString('base64');
      expect((await post({ ...asked, photo: { ...photo, data: png } })).status).toBe(400);
      const wide = Buffer.from(jpegFile(1600, 100)).toString('base64');
      expect((await post({ ...asked, photo: { ...photo, data: wide } })).status).toBe(400);
      expect((await post({ ...asked, photo: { ...photo, mediaType: 'image/png' } })).status).toBe(
        400
      );
      expect(mocks.runAgent).not.toHaveBeenCalled();
    });

    it('hands a ticket to trace the photo to a turn that waits to read its outlines, and to no other', async () => {
      const waitsFor = (name: string) =>
        mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
          options.send({ type: 'message', content: [{ ...browserCall, name }] } as never);
          return Promise.resolve({
            ...result(''),
            pending: { calls: [{ id: 'toolu_b', name, input: {} }], rounds: 1 },
          });
        });
      waitsFor('read_photo_outlines');
      const reads = (await post(asked)).events.find((e) => e.event === 'pending')?.data as {
        traceId: string;
        photoTrace?: TraceTicket;
      };
      expect(reads.photoTrace).toMatchObject({
        sha256: note.sha256,
        turn: reads.traceId,
        paid: false,
      });
      expect(reads.photoTrace && checkTicket(reads.photoTrace, note.sha256, Date.now())).toBe('ok');

      waitsFor('read_my_layout');
      const other = (await post(asked)).events.find((e) => e.event === 'pending')?.data;
      expect(other).not.toHaveProperty('photoTrace');

      waitsFor('read_photo_outlines');
      const { photo: _photo, ...bare } = asked;
      const none = (await post(bare)).events.find((e) => e.event === 'pending')?.data;
      expect(none).not.toHaveProperty('photoTrace');
    });

    it('hands no ticket to a turn that Quick answers, whose question costs less than the trace', async () => {
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        options.send({
          type: 'message',
          content: [{ ...browserCall, name: 'read_photo_outlines' }],
        } as never);
        return Promise.resolve({
          ...result(''),
          level: { on: 'quick' },
          pending: {
            calls: [{ id: 'toolu_b', name: 'read_photo_outlines', input: {} }],
            rounds: 1,
          },
        });
      });
      const quick = (await post(asked)).events.find((e) => e.event === 'pending')?.data;
      expect(quick).not.toHaveProperty('photoTrace');
    });

    it('signs its note into the envelope, and goes on only with the same photo again', async () => {
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        options.send({ type: 'message', content: [browserCall] } as never);
        return Promise.resolve({
          ...result(''),
          pending: { calls: [{ id: 'toolu_b', name: 'read_my_layout', input: {} }], rounds: 1 },
        });
      });
      const { events } = await post(asked);
      const { pending } = events.find((e) => e.event === 'pending')?.data as {
        pending: Record<string, unknown>;
      };
      expect(pending.photo).toEqual(note);
      expect(JSON.stringify(pending)).not.toContain(photo.data);
      const shared = { callId: 'toolu_b', status: 'shared', data: { name: 'Desk' } };
      const resume = (extra: Record<string, unknown>) =>
        post({
          op: 'resume',
          door: 'app',
          sessionId: SESSION,
          pending,
          results: [shared],
          turns: [],
          ...extra,
        });
      const other = Buffer.from(jpegFile(320, 240)).toString('base64');
      expect((await resume({})).status).toBe(400);
      expect((await resume({ photo: { ...photo, data: other } })).status).toBe(400);
      const { photo: _photo, ...bare } = pending;
      expect((await resume({ pending: bare, photo })).status).toBe(400);
      expect(mocks.runAgent).toHaveBeenCalledTimes(1);
      let seen: AgentOptions | null = null;
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        seen = options;
        return Promise.resolve(result('Your Desk layout.'));
      });
      expect((await resume({ photo })).status).toBe(200);
      expect(JSON.stringify((seen as AgentOptions | null)?.messages)).toContain(photo.data);
    });
  });

  describe('a picture of the preview', () => {
    const jpeg = jpegFile(800, 500);
    const data = Buffer.from(jpeg).toString('base64');
    const look = { type: 'tool_use', id: 'toolu_p', name: 'see_preview', input: {} };
    const shown = {
      outcome: 'shown',
      design: 'Screw bin',
      sha256: createHash('sha256').update(jpeg).digest('hex'),
      width: 800,
      height: 500,
    };
    beforeEach(() => vi.stubEnv('APP_ASSISTANT_ENABLED', 'true'));

    it('goes on only with the bytes that its result names, and gives them to the model', async () => {
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        options.send({ type: 'message', content: [look] } as never);
        return Promise.resolve({
          ...result(''),
          pending: { calls: [{ id: 'toolu_p', name: 'see_preview', input: {} }], rounds: 1 },
        });
      });
      const { events } = await post({ ...questionFor('app'), op: 'ask', page: 'app/designer' });
      const { pending } = events.find((e) => e.event === 'pending')?.data as {
        pending: Record<string, unknown>;
      };
      const resume = (pictures: unknown[]) =>
        post({
          op: 'resume',
          door: 'app',
          sessionId: SESSION,
          pending,
          results: [{ callId: 'toolu_p', status: 'shared', data: shown }],
          turns: [],
          pictures,
        });
      const picture = { callId: 'toolu_p', mediaType: 'image/jpeg', data };
      const other = Buffer.from(jpegFile(800, 501)).toString('base64');
      const misfit = { error: 'A result does not fit its request' };
      expect((await resume([{ ...picture, data: other }])).body).toMatchObject(misfit);
      expect((await resume([{ ...picture, callId: 'toolu_x' }])).body).toMatchObject(misfit);
      expect((await resume([picture, picture])).body).toMatchObject({
        error: 'Invalid photo or picture',
      });
      expect(mocks.runAgent).toHaveBeenCalledTimes(1);
      let seen: AgentOptions | null = null;
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        seen = options;
        return Promise.resolve(result('It looks right.'));
      });
      expect((await resume([picture])).status).toBe(200);
      expect(JSON.stringify((seen as AgentOptions | null)?.messages)).toContain(data);
    });
  });

  describe('a screen hint', () => {
    const asked = {
      ...questionFor('app'),
      op: 'ask',
      page: 'app/designer',
      onScreen: 'failedBuild',
    };
    const turnKey = key('app-ask turn signature');
    beforeEach(() => vi.stubEnv('APP_ASSISTANT_ENABLED', 'true'));

    it('words its rule after the question, and signs it into the turn', async () => {
      const content = [{ type: 'text', text: 'The build failed.' }];
      let seen: AgentOptions | null = null;
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        seen = options;
        options.send({ type: 'message', content } as never);
        return Promise.resolve(result('The build failed.'));
      });
      const { events } = await post(asked);
      expect(JSON.stringify((seen as AgentOptions | null)?.messages.at(-1))).toContain(
        'When the reader asked, the bin designer showed a failed build on the open design.'
      );
      const turn = events.find((e) => e.event === 'done')?.data.turn as StoredTurn;
      const signed = { ...turn, messages: [content] };
      expect(signed.onScreen).toBe('failedBuild');
      expect(turnSigned(turnKey, signed, SESSION)).toBe(true);
      expect(turnSigned(turnKey, { ...signed, onScreen: 'warnings' }, SESSION)).toBe(false);
    });

    it('signs it into the envelope, so the resume words the same rule', async () => {
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        options.send({ type: 'message', content: [browserCall] } as never);
        return Promise.resolve({
          ...result(''),
          pending: { calls: [{ id: 'toolu_b', name: 'read_my_layout', input: {} }], rounds: 1 },
        });
      });
      const { events } = await post(asked);
      const { pending } = events.find((e) => e.event === 'pending')?.data as {
        pending: Record<string, unknown>;
      };
      expect(pending.onScreen).toBe('failedBuild');
      const resume = (envelope: Record<string, unknown>) =>
        post({
          op: 'resume',
          door: 'app',
          sessionId: SESSION,
          pending: envelope,
          results: [{ callId: 'toolu_b', status: 'shared', data: { name: 'Desk' } }],
          turns: [],
        });
      expect((await resume({ ...pending, onScreen: 'warnings' })).status).toBe(400);
      let seen: AgentOptions | null = null;
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        seen = options;
        return Promise.resolve(result('Fixed.'));
      });
      expect((await resume(pending)).status).toBe(200);
      expect(JSON.stringify((seen as AgentOptions | null)?.messages)).toContain(
        'When the reader asked, the bin designer showed a failed build on the open design.'
      );
    });
  });

  describe('the chat size', () => {
    const turnKey = key('docs-ask turn signature');
    const answer = [{ type: 'text', text: 'Fine.' }];
    // Turns as the server signs them: each chains from the one before it.
    function chain(
      count: number,
      options: { sessionId?: string; text?: string; tokens?: number } = {}
    ): StoredTurn[] {
      const turns: StoredTurn[] = [];
      for (let i = 0; i < count; i++) {
        const fields = {
          question: `Q${i}?`,
          page: '/layouts/layers',
          locale: 'en',
          v: 2 as const,
          messages: [[{ type: 'text', text: options.text ?? 'Fine.' }]],
          ...(options.tokens === undefined ? {} : { tokens: options.tokens }),
        };
        const previous = turns.at(-1)?.signature ?? options.sessionId ?? SESSION;
        turns.push({ ...fields, signature: turnSignature(turnKey, fields, previous) });
      }
      return turns;
    }
    const usage = (tokens: number) => ({
      spanId: 's',
      model: 'claude-opus-5-5',
      inputTokens: 100,
      outputTokens: 400,
      cacheReadTokens: tokens - 600,
      cacheWriteTokens: 100,
      costUsd: 0,
      latencySeconds: 1,
      firstTokenSeconds: null,
      stopReason: 'end_turn',
      text: 'Fine.',
      toolCalls: [],
    });
    const askWith = (turns: unknown[], extra: Record<string, unknown> = {}) =>
      post({ ...questionFor('docs'), op: 'ask', turns, ...extra });
    let seen: AgentOptions | null;
    beforeEach(() => {
      seen = null;
      mocks.runAgent.mockImplementation((options: AgentOptions) => {
        seen = options;
        options.send({ type: 'message', content: answer } as never);
        return Promise.resolve(result('Fine.'));
      });
    });

    it('signs what the last round read and wrote, chained from the chat, and sends the size', async () => {
      const turns = chain(2);
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        options.send({ type: 'message', content: answer } as never);
        return Promise.resolve({ ...result('Fine.'), generations: [usage(9_000), usage(42_000)] });
      });
      const { events } = await askWith(turns);
      const done = events.find((e) => e.event === 'done')?.data;
      const turn = done?.turn as StoredTurn;
      expect(turn).toMatchObject({ v: 2, tokens: 42_000 });
      expect(done?.size).toEqual({
        used: 42_000,
        budget: SIZE_BUDGET_TOKENS,
        bodyLimit: 512 * 1024,
      });
      const signed = { ...turn, messages: [answer] };
      expect(turnSigned(turnKey, signed, turns[1]?.signature ?? '')).toBe(true);
      expect(checkChain(turnKey, SESSION, undefined, [...turns, signed])).toMatchObject({
        dropped: 0,
      });
    });

    it('reports a full chat after an answer at the size limit, so the panel condenses it next', async () => {
      mocks.runAgent.mockImplementationOnce((options: AgentOptions) => {
        options.progress.sizeLimit = true;
        options.send({ type: 'message', content: answer } as never);
        return Promise.resolve({ ...result('Fine.'), generations: [usage(118_000)] });
      });
      const { events } = await askWith(chain(2));
      const done = events.find((e) => e.event === 'done')?.data;
      expect(done?.size).toMatchObject({ used: SIZE_BUDGET_TOKENS, budget: SIZE_BUDGET_TOKENS });
      expect(done?.turn).toMatchObject({ tokens: 118_000, signature: expect.any(String) });
    });

    it("refuses a question that takes the newest turn's count past the budget", async () => {
      const full = chain(2, { tokens: SIZE_BUDGET_TOKENS - 10 });
      const { status, body } = await askWith(full);
      expect(status).toBe(413);
      expect(body).toMatchObject({ code: 'SIZE_LIMIT' });
      expect(mocks.runAgent).not.toHaveBeenCalled();
      expect((await askWith(chain(2, { tokens: 100_000 }))).status).toBe(200);
    });

    it('gates a forged low count on the size of the history that it rebuilt', async () => {
      // A small signed count cannot hide a large chat: the rebuilt history counts too.
      const big = chain(3, { text: 'x'.repeat(160_000), tokens: 10 });
      const { status } = await askWith(big);
      expect(status).toBe(413);
      expect(mocks.runAgent).not.toHaveBeenCalled();
    });

    it('leaves room for the reply under the 60-turn cap', async () => {
      expect((await askWith(chain(60))).status).toBe(413);
      expect((await askWith(chain(59))).status).toBe(200);
    });

    it('counts a chat with too many turns, and one past the budget, as too long', async () => {
      const asked = { ...questionFor('docs'), op: 'ask', analytics: true };
      const full = chain(2, { tokens: SIZE_BUDGET_TOKENS - 10 });
      expect((await post({ ...asked, turns: chain(60) })).status).toBe(413);
      expect((await post({ ...asked, turns: full })).status).toBe(413);
      const refusal = { code: 'tooLong', door: 'docs', staff: false };
      expect(mocks.sendAskRefusal.mock.calls).toEqual([[refusal], [refusal]]);
    });

    it('drops each turn of a reordered history that does not verify, and says how many', async () => {
      const [a, b, c] = chain(3);
      const { status, events } = await askWith([a, c, b]);
      expect(status).toBe(200);
      expect(events[0]?.data).toMatchObject({ dropped: 2 });
      expect(seen?.messages).toHaveLength(3 + 2);
      // The new turn starts a new chain from the session id.
      const turn = events.find((e) => e.event === 'done')?.data.turn as StoredTurn;
      expect(turnSigned(turnKey, { ...turn, messages: [answer] }, SESSION)).toBe(true);
    });

    it('refuses a duplicate turn', async () => {
      const [a, b] = chain(2);
      expect((await askWith([a, b, b])).status).toBe(400);
      expect(mocks.runAgent).not.toHaveBeenCalled();
    });

    it('drops a turn from another session, and keeps the rest of the chat', async () => {
      const mine = chain(2);
      const theirs = chain(3, { sessionId: 'other-chat-1' });
      const { events } = await askWith([...mine, theirs[2]]);
      expect(events[0]?.data).toMatchObject({ dropped: 1 });
      expect(seen?.messages).toHaveLength(2 * 3 + 2);
    });

    it('drops the turn after a gap in the chain', async () => {
      const [a, , c] = chain(3);
      const { events } = await askWith([a, c]);
      expect(events[0]?.data).toMatchObject({ dropped: 1 });
      expect(seen?.messages).toHaveLength(3 + 2);
    });

    it('keeps only the turns before a turn that does not verify', async () => {
      const [a, b, c] = chain(3);
      const { events } = await askWith([a, { ...b, question: 'Edited?' }, c]);
      expect(events[0]?.data).toMatchObject({ dropped: 2 });
      expect(seen?.messages).toHaveLength(3 + 2);
    });

    it('keeps only the prefix of a chat with another chat spliced in', async () => {
      const mine = chain(2);
      const theirs = chain(3, { sessionId: 'other-chat-1' });
      const { events } = await askWith([...mine, ...theirs]);
      expect(events[0]?.data).toMatchObject({ dropped: 3 });
      expect(seen?.messages).toHaveLength(2 * 3 + 2);
    });

    it('answers a chat that no longer verifies at all, such as after a key change', async () => {
      vi.stubEnv('TOKEN_SALT', 'another-salt');
      const { status, events } = await askWith(chain(3));
      expect(status).toBe(200);
      expect(events[0]?.data).toMatchObject({ dropped: 3 });
      expect(seen?.messages).toHaveLength(2);
    });

    it('keeps a chat that verifies, with nothing dropped', async () => {
      const { events } = await askWith(chain(3));
      expect(events[0]?.data).not.toHaveProperty('dropped');
      expect(seen?.messages).toHaveLength(2 + 3 * 3);
    });

    it('replays a signed summary before the turns that chain from it, and drops a forged one', async () => {
      const text = 'The reader measured a 412 x 318 mm drawer.';
      const fields = { text, tokens: 900 };
      const summary = { ...fields, signature: summarySignature(turnKey, fields, SESSION) };
      await askWith([], { summary });
      expect(JSON.stringify(seen?.messages[0])).toContain(text);
      const forged = await askWith([], { summary: { ...summary, text: `${text}!` } });
      expect(forged.events[0]?.data).toMatchObject({ dropped: 1 });
      expect(JSON.stringify(seen?.messages)).not.toContain(text);
    });

    it('goes on with a resume only after the chain that the envelope was asked from', async () => {
      const turns = chain(2);
      const head = turns[1]?.signature ?? '';
      const fields = {
        question: 'What is in my drawer?',
        page: '/layouts/layers',
        locale: 'en',
        messages: [[browserCall]],
        results: [],
        rounds: 1,
        tokens: 1_000,
        issuedAt: Date.now(),
        nonce: crypto.randomUUID(),
      };
      const pending = {
        ...fields,
        signature: pendingSignature(key('docs-ask pending signature'), fields, head),
      };
      const shared = { callId: 'toolu_b', status: 'shared', data: { name: 'Desk' } };
      const resume = (sent: unknown[]) =>
        post({ op: 'resume', sessionId: SESSION, pending, results: [shared], turns: sent });
      expect((await resume(turns.slice(0, 1))).status).toBe(400);
      expect((await resume(turns)).status).toBe(200);
    });
  });
});
