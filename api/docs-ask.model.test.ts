/**
 * The model of each request, from the handler to the API: the agent loop is
 * the real one, and only the stream of the SDK is a stand-in.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VercelRequest, VercelResponse } from '@vercel/node';
import type Anthropic from '@anthropic-ai/sdk';
import type * as Sdk from '@anthropic-ai/sdk';
import type * as Model from './_lib/docsAsk/model.js';
import { HAIKU, SONNET, askModel } from './_lib/docsAsk/model.js';
import type * as Pace from './_lib/docsAsk/pace.js';
import { jpegFile } from '../src/shared/photo/testing/photoFixtures.js';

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

vi.mock('./_lib/docsAsk/model.js', async (importOriginal) => {
  const real = await importOriginal<typeof Model>();
  return { ...real, askModel: vi.fn(real.askModel) };
});

vi.mock('./_lib/rateLimit.js', () => ({
  checkRateLimit: () => Promise.resolve({ allowed: true }),
  getRedis: () => null,
  getClientIP: () => '203.0.113.1',
}));

vi.mock('./_lib/docsAsk/pace.js', async (importOriginal) => ({
  ...(await importOriginal<typeof Pace>()),
  askRests: () => Promise.resolve(false),
  reserveAskSpend: () => Promise.resolve({ day: '2027-01-11', month: '2027-01', usd: 0.5 }),
  releaseAskSpend: () => Promise.resolve(),
  addAskSpend: () => Promise.resolve(),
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

/** Scripts the next model call. The request says which model answers it. */
function answers(content: unknown[], stopReason: string): void {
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
      body: { door: 'app', sessionId: 'abc12345-tab', turns: [], ...body },
      on: vi.fn(),
    } as unknown as VercelRequest,
    res as unknown as VercelResponse
  );
  return events;
}

const question = { op: 'ask', question: 'Is it full?', page: 'app/layout', locale: 'en' };
const thinking = { type: 'thinking', thinking: 'Look first.', signature: 'signed-by-the-model' };
const call = { type: 'tool_use', id: 'toolu_b', name: 'read_my_layout', input: {} };
const text = { type: 'text', text: 'It is empty.' };

/** Asks a question that waits for the layout of the browser, then sends that layout. */
async function askAndResume(content: unknown[], between: () => void = () => undefined) {
  answers(content, 'tool_use');
  answers([text], 'end_turn');
  const { pending } = (await post(question)).pending as { pending: unknown };
  between();
  const results = [{ callId: 'toolu_b', status: 'shared', data: { layout: null } }];
  return post({ op: 'resume', pending, results });
}

describe('the model of a request', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-11T23:59:59Z') });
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

  it('goes on with Sonnet 5.6 when the date comes while a Haiku 5.5 question waits', async () => {
    const events = await askAndResume([thinking, call], () =>
      vi.setSystemTime(new Date('2027-01-12T00:00:00Z'))
    );
    expect(sent(0).model).toBe('claude-haiku-5-5');
    expect(sent(0)).not.toHaveProperty('fallbacks');
    expect(sent(1)).toMatchObject({
      model: 'claude-sonnet-5-6',
      fallbacks: [{ model: 'claude-sonnet-5-5' }],
    });
    // Sonnet reads the thinking of Haiku, so it goes back unchanged.
    expect(sent(1).messages).toContainEqual({ role: 'assistant', content: [thinking, call] });
    expect(events.done).toMatchObject({ stopReason: 'end_turn' });
  });

  it('asks Sonnet 5.6 at the docs door before the date', async () => {
    answers([text], 'end_turn');
    await post({ ...question, door: 'docs' });
    expect(sent(0).model).toBe('claude-sonnet-5-6');
  });

  it('goes on with Haiku 5.5 in a question that waits after a fallback of Sonnet 5.6', async () => {
    vi.mocked(askModel).mockReturnValueOnce(SONNET).mockReturnValueOnce(HAIKU);
    const fallback = {
      type: 'fallback',
      from: { model: 'claude-sonnet-5-6' },
      to: { model: 'claude-sonnet-5-5' },
    };
    const events = await askAndResume([fallback, thinking, call]);
    expect(sent(1).model).toBe('claude-haiku-5-5');
    expect(sent(1)).not.toHaveProperty('fallbacks');
    expect(sent(1).messages).toContainEqual({
      role: 'assistant',
      content: [fallback, thinking, call],
    });
    // The API takes a fallback block back only with this beta.
    expect(sent(1).betas).toContain('server-side-fallback-2026-07-01');
    expect(events.done).toMatchObject({ stopReason: 'end_turn' });
  });

  it.each([HAIKU, SONNET])('shows the refusal notice when $id declines', async (model) => {
    vi.mocked(askModel).mockReturnValueOnce(model);
    answers([], 'refusal');
    const events = await post(question);
    expect(events.notice).toMatchObject({ code: 'refusal' });
    expect(events.done).toMatchObject({ stopReason: 'refusal', turn: { signature: null } });
  });

  it.each([HAIKU, SONNET])('sends a photo with its question to $id', async (model) => {
    vi.mocked(askModel).mockReturnValueOnce(model);
    answers([text], 'end_turn');
    const data = Buffer.from(jpegFile(640, 480)).toString('base64');
    await post({ ...question, photo: { mediaType: 'image/jpeg', data } });
    expect(sent(0).model).toBe(model.id);
    expect(sent(0).messages).toContainEqual({
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } },
        { type: 'text', text: 'Is it full?' },
      ],
    });
  });
});
