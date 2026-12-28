/**
 * The prompt of each request, from the handler to the API: the agent loop is
 * the real one, and only the stream of the SDK is a stand-in.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type Anthropic from '@anthropic-ai/sdk';
import type * as Sdk from '@anthropic-ai/sdk';
import type * as Pace from './_lib/docsAsk/pace.js';

type Params = Anthropic.Beta.MessageCreateParamsStreaming;

const mocks = vi.hoisted(() => ({ stream: vi.fn() }));

vi.mock('@anthropic-ai/sdk', async (importOriginal) => {
  const real = await importOriginal<typeof Sdk>();
  class Fake extends real.default {
    constructor() {
      super({ apiKey: 'test-key' });
      Object.defineProperty(this, 'beta', { value: { messages: { stream: mocks.stream } } });
    }
  }
  return { ...real, default: Fake };
});

vi.mock('./_lib/rateLimit.js', () => ({
  checkRateLimit: () => Promise.resolve({ allowed: true }),
  getRedis: () => null,
  getClientIP: () => '203.0.113.1',
}));

vi.mock('./_lib/docsAsk/pace.js', async (importOriginal) => ({
  ...(await importOriginal<typeof Pace>()),
  askRests: () => Promise.resolve(false),
  reserveAskSpend: () => Promise.resolve({ day: '2026-12-28', month: '2026-12', usd: 0.5 }),
  releaseAskSpend: () => Promise.resolve(),
  addAskSpend: () => Promise.resolve(),
}));

vi.mock('./_lib/docsAsk/source.js', () => ({
  docsSource: () =>
    Promise.resolve({
      corpus: { version: 'test', map: 'the page map', pages: {} },
      english: {},
      labels: () => Promise.resolve({}),
      locale: (requested: string) => requested,
    }),
}));

/** Scripts the next model call. */
function answers(content: unknown[], stopReason = 'end_turn'): void {
  mocks.stream.mockImplementationOnce((params: Params) => ({
    async *[Symbol.asyncIterator]() {
      yield* [];
    },
    finalMessage: () =>
      Promise.resolve({
        id: 'msg_1',
        model: params.model,
        usage: { input_tokens: 1000, output_tokens: 100 },
        content,
        stop_reason: stopReason,
      }),
  }));
}

const sent = (call: number): Params => mocks.stream.mock.calls[call]?.[0] as Params;

async function post(body: Record<string, unknown>) {
  const events: Record<string, Record<string, unknown>> = {};
  const res = {
    writableEnded: false,
    status: () => res,
    json: () => res,
    setHeader: () => res,
    writeHead: () => res,
    on: () => res,
    end: () => res,
    write(chunk: string) {
      const [, event, data] = /^event: (\w+)\ndata: (.*)\n\n$/s.exec(chunk) ?? [];
      if (event && data) events[event] = JSON.parse(data) as Record<string, unknown>;
      return true;
    },
  };
  const mod = await import('./docs-ask.js');
  await mod.default(
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: { op: 'ask', door: 'app', sessionId: 'abc12345-tab', turns: [], ...body },
      on: vi.fn(),
    } as unknown as VercelRequest,
    res as unknown as VercelResponse
  );
  return events;
}

const question = { question: 'Is it full?', page: 'app/layout', locale: 'en' };
const thinking = { type: 'thinking', thinking: 'Look first.', signature: 'signed-by-the-model' };
const call = { type: 'tool_use', id: 'toolu_b', name: 'read_my_layout', input: {} };
const text = { type: 'text', text: 'It is empty.' };

describe('the prompt of a request', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-28T12:00:00Z') });
    vi.stubEnv('DOCS_ASSISTANT_ENABLED', 'true');
    vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
    vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
    vi.stubEnv('VERCEL_ENV', 'preview');
    vi.stubEnv('TOKEN_SALT', 'salt');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('holds the app rules one time, in the 1-hour part, in a chat of three questions', async () => {
    const turns: unknown[] = [];
    for (const asked of ['Is it full?', 'And now?', 'What fits?']) {
      answers([text]);
      const { done } = await post({ ...question, question: asked, turns });
      turns.push(done?.turn);
    }
    const { system, messages } = sent(2);
    const contexts = messages.filter((message) => (message.role as string) === 'system');
    expect(contexts).toHaveLength(3);
    for (const { content } of contexts) expect(content).toMatch(/^Reader context: /);
    const rules = (system as Anthropic.Beta.BetaTextBlockParam[])[2];
    expect(rules?.cache_control).toEqual({ type: 'ephemeral', ttl: '1h' });
    expect(rules?.text).toMatch(/^# Rules for the app\n/);
    for (const start of ['Sizes to print from:', 'In the app: you run', 'How to sound:']) {
      expect(rules?.text.split(start)).toHaveLength(2);
      expect(JSON.stringify(messages)).not.toContain(start);
    }
  });

  it('starts with the same bytes for another question, reader and language', async () => {
    const head = ({ tools, system }: Params) => JSON.stringify({ tools, system });
    answers([text]);
    await post(question);
    answers([text]);
    await post({
      question: 'Prüfe das.',
      page: 'app/designer/shape',
      locale: 'de',
      sessionId: 'def67890-tab',
      command: { name: 'arrange' },
    });
    expect(head(sent(1))).toBe(head(sent(0)));
    expect(sent(1).messages).not.toEqual(sent(0).messages);
  });

  // Both were signed by the server that sent the rules after each question.
  it('goes on with a chat and a waiting question from before the rules moved', async () => {
    const turn = {
      ...question,
      v: 2,
      compact: true,
      tokens: 1100,
      messages: [[thinking, text]],
      signature: '9361e383bcf3ec18d0905c179bdbcce83c8c45704592867ae8aa2cd2fe891f47',
    };
    const pending = {
      ...question,
      question: 'And now?',
      messages: [[thinking, call]],
      results: [],
      rounds: 1,
      tokens: 1100,
      issuedAt: 1798459200000,
      nonce: '155011f8-5519-483e-aad1-51d5a51861f0',
      signature: 'e4d06cb0cee399a771a1a12502bb0aed932e426c589546c87d7ba81e90a13ceb',
    };
    answers([text]);
    const results = [{ callId: 'toolu_b', status: 'shared', data: { layout: null } }];
    const events = await post({ op: 'resume', pending, results, turns: [turn] });
    expect(events.start).not.toHaveProperty('dropped');
    expect(sent(0).messages.map((message) => message.role)).toEqual([
      ...['user', 'system', 'assistant'],
      ...['user', 'system', 'assistant', 'user'],
    ]);
    // The old thinking was bound to the old prompt, so the API must drop it.
    expect(sent(0).messages[5]).toEqual({ role: 'assistant', content: [thinking, call] });
    expect(sent(0).thinking).toMatchObject({
      block_binding: { prefix_mismatch_behavior: 'drop_block' },
    });
    expect(events.done).toMatchObject({ stopReason: 'end_turn' });
  });
});
