/**
 * A reader who leaves, and the marks that a question's trace carries, over real
 * connections: the reader, this endpoint and a local server in place of the
 * model API. Only the ledger, the money and the corpus are stand-ins.
 */
import { createServer } from 'node:http';
import type { RequestListener, Server, ServerOptions, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { VercelResponse } from '@vercel/node';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type * as Ledger from './_lib/credits/ledger.js';
import { costUsd } from './_lib/docsAsk/spend.js';
import handler from './docs-ask.js';

const mocks = vi.hoisted(() => ({
  kept: [] as Promise<unknown>[],
  balance: 0,
  holds: new Map<string, number>(),
  charges: [] as number[],
  /** What the endpoint waits for before it asks the model. */
  gate: Promise.resolve(undefined),
}));

vi.mock('@vercel/functions', () => ({
  waitUntil: (work: Promise<unknown>) => void mocks.kept.push(work),
}));
vi.mock('./_lib/rateLimit.js', () => ({
  checkRateLimit: () => Promise.resolve({ allowed: true }),
  getClientIP: () => '203.0.113.1',
  getRedis: () => ({ get: () => Promise.resolve(null) }),
}));
vi.mock('./_lib/session.js', () => ({
  readOptionalSession: () => Promise.resolve({ userId: 'u1' }),
}));
vi.mock('./_lib/credits/ledger.js', () => ({
  HOLD_MS: 900_000,
  holdCredits: (_redis: unknown, _user: string, hold: { id: string; credits: number }) => {
    mocks.balance -= hold.credits;
    mocks.holds.set(hold.id, hold.credits);
    return Promise.resolve(true);
  },
  // As slow as a network, so nothing settles in the tick in which the reader leaves.
  settleCredits: async (...[, , id, credits, free]: Parameters<typeof Ledger.settleCredits>) => {
    await new Promise((resolve) => setTimeout(resolve, 50));
    const used = free === undefined ? credits : 0;
    mocks.balance += (mocks.holds.get(id) ?? 0) - used;
    mocks.holds.delete(id);
    return used;
  },
}));
vi.mock('./_lib/docsAsk/pace.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  askRests: () => Promise.resolve(false),
}));
vi.mock('./_lib/docsAsk/spend.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  reserveSpend: () => Promise.resolve(true),
  releaseSpend: () => Promise.resolve(),
  addSpend: (_redis: unknown, usd: number) => {
    mocks.charges.push(usd);
    return Promise.resolve();
  },
}));
vi.mock('./_lib/docsAsk/source.js', () => ({
  docsSource: async () => {
    await mocks.gate;
    return {
      corpus: { version: 'test', map: '', pages: {} },
      english: {},
      labels: () => Promise.resolve({}),
      locale: (requested: string) => requested,
    };
  },
}));

const servers: Server[] = [];
async function listen(listener: RequestListener, options: ServerOptions = {}): Promise<string> {
  const server = createServer(options, listener);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

type Send = (type: string, data: object) => void;
const TEXT = 'Layers stack bins. '.repeat(20);

/** Hidden thinking, as the API streams it: the summary comes only at its end. */
const thinks = (send: Send): void => {
  send('content_block_start', {
    index: 0,
    content_block: { type: 'thinking', thinking: '', signature: '' },
  });
  send('content_block_delta', { index: 0, delta: { type: 'thinking_delta', thinking: '' } });
};
const writes = (send: Send): void => {
  send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } });
  send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: TEXT } });
};
const callsTool = (send: Send): void => {
  const content_block = { type: 'tool_use', id: 'toolu_1', name: 'read_page', input: {} };
  send('content_block_start', { index: 0, content_block });
  const delta = { type: 'input_json_delta', partial_json: '{"page":"none"}' };
  send('content_block_delta', { index: 0, delta });
  send('content_block_stop', { index: 0 });
  const usage = { input_tokens: 1000, output_tokens: 40 };
  send('message_delta', { delta: { stop_reason: 'tool_use', stop_sequence: null }, usage });
  send('message_stop', {});
};

/** A model whose last round goes on until its caller leaves. */
async function endlessModel(
  rounds: readonly ((send: Send) => void)[] = [writes],
  options?: ServerOptions
) {
  const model = { url: '', calls: 0, left: Promise.withResolvers<undefined>() };
  model.url = await listen((req, res) => {
    req.resume();
    const round = rounds[model.calls++];
    const last = model.calls === rounds.length;
    if (last) res.on('close', () => model.left.resolve(undefined));
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send: Send = (type, data) =>
      res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    const usage = { input_tokens: 1000, output_tokens: 1 };
    const message = { id: 'msg_1', type: 'message', role: 'assistant', content: [], usage };
    send('message_start', { message: { ...message, model: 'claude-opus-5-6' } });
    round?.(send);
    if (!last) res.end();
  }, options);
  return model;
}

type Reply = (send: Send, res: ServerResponse) => void;

const answers: Reply = (send, res) => {
  writes(send);
  send('content_block_stop', { index: 0 });
  const usage = { input_tokens: 1000, output_tokens: 40 };
  send('message_delta', { delta: { stop_reason: 'end_turn', stop_sequence: null }, usage });
  send('message_stop', {});
  res.end();
};
const breaksOff: Reply = (send, res) => {
  writes(send);
  send('error', { error: { type: 'overloaded_error', message: 'Overloaded' } });
  res.end();
};

/** A model that ends its one round by itself. No reply: the API refuses the call. */
const modelOf = (reply: Reply | null) =>
  listen((req, res) => {
    req.resume();
    if (reply === null) {
      res.writeHead(400, { 'content-type': 'application/json' });
      const error = { type: 'invalid_request_error', message: 'Refused' };
      res.end(JSON.stringify({ type: 'error', error }));
      return;
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send: Send = (type, data) =>
      res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    const usage = { input_tokens: 1000, output_tokens: 1 };
    const message = { id: 'msg_1', type: 'message', role: 'assistant', content: [], usage };
    send('message_start', { message: { ...message, model: 'claude-opus-5-6' } });
    reply(send, res);
  });

/** The endpoint as the host runs it: the body is read before the handler starts. */
const endpoint = (closed: () => void = () => undefined) =>
  listen((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const body: unknown = JSON.parse(Buffer.concat(chunks).toString());
      const status = (code: number) => ((res.statusCode = code), res);
      const json = (value: unknown) => res.end(JSON.stringify(value));
      void handler(
        Object.assign(req, { body, query: {}, cookies: {} }),
        Object.assign(res, { status, json }) as VercelResponse
      );
      res.on('close', closed);
    });
  });

const question = {
  op: 'ask',
  door: 'app',
  sessionId: 'abc12345-tab',
  question: 'How do layers work?',
  page: 'app/layout',
  locale: 'en',
  turns: [],
  analytics: true,
  level: 'deep',
  credits: 2,
};

/** Asks, and presses Stop as soon as `event` shows. */
async function stopAt(event: string): Promise<void> {
  const reader = new AbortController();
  const response = await network(await endpoint(), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(question),
    signal: reader.signal,
  });
  const body = response.body?.pipeThrough(new TextDecoderStream()).getReader();
  let shown = '';
  for (let part = await body?.read(); part?.value !== undefined; part = await body?.read()) {
    shown += part.value;
    if (shown.includes(`event: ${event}`)) break;
  }
  expect(shown).toContain(`event: ${event}`);
  reader.abort();
}

/** The host ends the function when the reader leaves, except for the work that `waitUntil` holds. */
async function hostEnds(): Promise<void> {
  for (let done = 0; done < mocks.kept.length;) {
    const held = mocks.kept.slice(done);
    done = mocks.kept.length;
    await Promise.all(held);
  }
}

const network = globalThis.fetch;
let traces: { event: string; properties: Record<string, unknown> }[] = [];
const traced = () => traces.filter(({ event }) => event === '$ai_trace');

beforeEach(() => {
  Object.assign(mocks, { balance: 25, gate: Promise.resolve(undefined) });
  mocks.kept.length = 0;
  mocks.charges.length = 0;
  mocks.holds.clear();
  traces = [];
  vi.stubGlobal('fetch', (url: string | URL | Request, init?: RequestInit) => {
    const sent = url === 'https://us.i.posthog.com/i/v0/e/';
    if (!sent || typeof init?.body !== 'string') return network(url, init);
    traces.push(JSON.parse(init.body) as (typeof traces)[number]);
    return Promise.resolve(new Response('{}'));
  });
  vi.stubEnv('APP_ASSISTANT_ENABLED', 'true');
  vi.stubEnv('ANTHROPIC_API_KEY', 'test-key');
  vi.stubEnv('VERCEL_ENV', 'production');
  vi.stubEnv('VITE_PUBLIC_POSTHOG_KEY', 'test-key');
  vi.stubEnv('TOKEN_SALT', 'salt');
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

describe('a reader who leaves', () => {
  it('ends the model call, and the host still settles the turn and sends its trace', async () => {
    const model = await endlessModel();
    vi.stubEnv('ANTHROPIC_BASE_URL', model.url);
    await stopAt('text');
    await model.left.promise;
    await hostEnds();

    expect(model.calls).toBe(1);
    expect(mocks.holds.size).toBe(0);
    expect(mocks.balance).toBe(23);
    expect(mocks.charges).toHaveLength(1);
    expect(traced().map(({ properties }) => properties)).toEqual([
      expect.objectContaining({
        $ai_error: 'aborted by the reader',
        docs_ask_cost_usd: 0,
        docs_ask_unfinished_usd: mocks.charges[0],
      }),
    ]);
  });

  it.each([
    { when: 'before the first word', rounds: [thinks], at: 'thinking', left: 25 },
    { when: 'in the middle of an answer', rounds: [writes], at: 'text', left: 23 },
    { when: 'after a tool round', rounds: [callsTool, thinks], at: 'thinking', left: 25 },
    { when: 'in the answer after a tool round', rounds: [callsTool, writes], at: 'text', left: 23 },
  ])(
    'pays the flat price or nothing for a stop $when, and the cap takes what was used',
    async ({ rounds, at, left }) => {
      const model = await endlessModel(rounds);
      vi.stubEnv('ANTHROPIC_BASE_URL', model.url);
      await stopAt(at);
      await model.left.promise;
      await hostEnds();

      expect(mocks.balance).toBe(left);
      const input = { input_tokens: 1000 };
      const [stopped, ...finished] = mocks.charges.toReversed();
      expect(finished).toEqual(
        rounds.slice(1).map(() => costUsd('claude-opus-5-6', { ...input, output_tokens: 40 }))
      );
      const shown = at === 'text' ? TEXT.length / 4 : 0;
      expect(stopped).toBeGreaterThan(
        costUsd('claude-opus-5-6', { ...input, output_tokens: shown })
      );
      expect(stopped).toBeLessThan(0.05);
    }
  );

  it('ends the model call of a later round, also when its body fills the buffer of the model server', async () => {
    const model = await endlessModel([callsTool, writes], { highWaterMark: 1 });
    vi.stubEnv('ANTHROPIC_BASE_URL', model.url);
    await stopAt('text');
    await model.left.promise;
    await hostEnds();

    expect(model.calls).toBe(2);
    expect(mocks.balance).toBe(23);
  });

  it('asks no model and charges nothing when the reader left before the answer began', async () => {
    const model = await endlessModel();
    vi.stubEnv('ANTHROPIC_BASE_URL', model.url);
    const gate = Promise.withResolvers<undefined>();
    mocks.gate = gate.promise;
    const closed = Promise.withResolvers<undefined>();
    const reader = new AbortController();
    const request = network(await endpoint(() => closed.resolve(undefined)), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(question),
      signal: reader.signal,
    });
    await vi.waitFor(() => expect(mocks.kept).toHaveLength(1));
    reader.abort();
    await expect(request).rejects.toThrow();
    await closed.promise;
    gate.resolve(undefined);
    await hostEnds();

    expect(model.calls).toBe(0);
    expect(mocks.charges).toEqual([]);
    expect(mocks.balance).toBe(25);
    expect(traced()).toHaveLength(1);
  });
});

describe('the marks of a trace', () => {
  async function askToTheEnd(reply: Reply | null): Promise<void> {
    vi.stubEnv('ANTHROPIC_BASE_URL', await modelOf(reply));
    const response = await network(await endpoint(), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(question),
    });
    expect(response.status).toBe(200);
    await response.text();
    await hostEnds();
  }

  it.each([
    { call: 'that the API refuses', reply: null, error: 'API error 400 invalid_request_error' },
    {
      call: 'that breaks off in its answer',
      reply: breaksOff,
      error: 'API error with no status overloaded_error',
    },
  ])('marks the trace of a model call $call as an error', async ({ reply, error }) => {
    await askToTheEnd(reply);
    expect(traced().map(({ properties }) => properties)).toEqual([
      expect.objectContaining({ $ai_is_error: true, $ai_error: error }),
    ]);
  });

  it.each([
    { account: 'a staff account', listed: 'u0, u1', staff: true },
    { account: 'another account', listed: 'u0', staff: false },
  ])(
    'tells $account in each event while the door is open to everyone',
    async ({ listed, staff }) => {
      vi.stubEnv('APP_ASSISTANT_STAFF', listed);
      await askToTheEnd(answers);
      expect(traces.map(({ event, properties }) => [event, properties.docs_ask_staff])).toEqual([
        ['$ai_generation', staff],
        ['$ai_trace', staff],
      ]);
      expect(traced()[0]?.properties).toMatchObject({ $ai_is_error: false });
    }
  );
});
