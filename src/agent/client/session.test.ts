import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AskCommand, OnScreen } from '@/agent/contract';
import type { Conversation } from '@/agent/client/history';
import { createSession, isWorking } from './session';
import type {
  AskLevel,
  BrowserCall,
  Exchange,
  PreparedCall,
  Session,
  SessionHost,
  SessionState,
} from './session';

const KEY = 'test:ask-ai';

const sse = (events: [string, unknown][]): Response =>
  new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });
const call = { type: 'tool_use', id: 'toolu_r', name: 'read_my_layout', input: {} };
const pending = (): Response =>
  sse([
    ['start', { traceId: '00000000-0000-4000-8000-000000000001' }],
    ['message', { content: [call] }],
    ['step', { id: 'toolu_r', kind: 'yours', state: 'waiting', label: 'Reading your layout' }],
    [
      'pending',
      { calls: [{ id: 'toolu_r', name: 'read_my_layout', input: {} }], pending: { n: 1 } },
    ],
  ]);
const answer = (results?: unknown, text = 'Your Desk layout.'): Response =>
  sse([
    ['start', { traceId: '00000000-0000-4000-8000-000000000002' }],
    ['message', { content: [{ type: 'text', text }] }],
    [
      'done',
      {
        turn: { question: 'Q?', page: '/', locale: 'en', results, signature: 'a'.repeat(64) },
      },
    ],
  ]);

function memory(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
    clear: () => data.clear(),
    key: () => null,
    get length() {
      return data.size;
    },
  };
}

const fetchMock = vi.fn<typeof fetch>();
const bodyOf = (n: number): Record<string, unknown> =>
  JSON.parse(fetchMock.mock.calls[n]?.[1]?.body as string) as Record<string, unknown>;

let storage: Storage;
let state: SessionState;
let changes: number;
let session: Session;
let prepareCalls: (calls: readonly BrowserCall[], signal?: AbortSignal) => Promise<PreparedCall[]>;

function start(extra: Partial<SessionHost> = {}): Session {
  return createSession({
    state,
    changed: () => void changes++,
    endpoint: '/api/docs-ask',
    storageKey: KEY,
    storage: () => storage,
    settings: () => ({ analytics: false, locale: 'en' }),
    prepareCalls: (calls, signal) => prepareCalls(calls, signal),
    declinedLabel: (call) => (call.kind === 'change' ? 'Not applied' : 'Not shared'),
    newId: () => 'session-0001',
    ...extra,
  });
}

async function asking(): Promise<void> {
  await vi.waitFor(() => expect(state.exchanges.at(-1)?.request?.state).toBe('asking'));
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  storage = memory();
  state = { resting: false, fill: null, compacting: false, earlier: [], exchanges: [] };
  changes = 0;
  prepareCalls = (calls) =>
    Promise.resolve(
      calls.map((c) => ({
        id: c.id,
        title: 'Your layout “Desk”',
        preview: 'Layout "Desk".',
        data: { layout: null },
        unavailable: false,
      }))
    );
  session = start();
});

describe('createSession', () => {
  it('streams an answer into a plain state, tells the host of each change, and keeps the turn', async () => {
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('  Q?  ', '/layouts/placing-bins');
    expect(bodyOf(0)).toMatchObject({
      op: 'ask',
      sessionId: 'session-0001',
      question: 'Q?',
      page: '/layouts/placing-bins',
      locale: 'en',
      turns: [],
      analytics: false,
    });
    expect(state.exchanges[0]).toMatchObject({
      status: 'done',
      text: 'Your Desk layout.',
      traceId: '00000000-0000-4000-8000-000000000002',
      stored: true,
    });
    expect(changes).toBeGreaterThan(3);
    const stored = JSON.parse(storage.getItem(KEY) ?? '{}') as { turns: unknown[] };
    expect(stored.turns).toHaveLength(1);
    expect(session.busy()).toBe(false);
  });

  it('gives the host what a refusal and the end of an answer say of the account', async () => {
    const said = vi.fn();
    session = start({ said });
    fetchMock.mockResolvedValueOnce(
      Response.json({ code: 'SUPPORTERS_ONLY', supporter: null }, { status: 402 })
    );
    await session.ask('Q?', '/');
    expect(state.exchanges[0]).toMatchObject({ status: 'error', notice: 'supportersOnly' });
    expect(said).toHaveBeenLastCalledWith({ code: 'SUPPORTERS_ONLY', supporter: null });
    fetchMock.mockResolvedValueOnce(sse([['done', { supporter: null }]]));
    await session.ask('Q?', '/');
    expect(said).toHaveBeenLastCalledWith({ supporter: null });
    expect(said).toHaveBeenCalledTimes(2);
  });

  it('drops what the server says of an account that is not the one here by then', async () => {
    const said = vi.fn();
    let account: string | null = 'u1';
    session = start({ said, account: () => account });
    fetchMock.mockImplementationOnce(() => {
      account = 'u2';
      return Promise.resolve(sse([['done', { supporter: { until: '2999-01-01T00:00:00.000Z' } }]]));
    });
    await session.ask('Q?', '/');
    fetchMock.mockImplementationOnce(() => {
      account = null;
      return Promise.resolve(
        Response.json({ code: 'SUPPORTERS_ONLY', supporter: null }, { status: 402 })
      );
    });
    await session.ask('Q?', '/');
    expect(said).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(sse([['done', { supporter: null }]]));
    await session.ask('Q?', '/');
    expect(said).toHaveBeenCalledExactlyOnceWith({ supporter: null });
  });

  it('takes what the server says before the host knows the account', async () => {
    const said = vi.fn();
    let account: string | null | undefined;
    session = start({ said, account: () => account });
    fetchMock.mockImplementationOnce(() => {
      account = 'u1';
      return Promise.resolve(sse([['done', { supporter: null }]]));
    });
    await session.ask('Q?', '/');
    expect(said).toHaveBeenCalledExactlyOnceWith({ supporter: null });
  });

  // The server holds a round's start; text past that, then a call, is narration all the same.
  it('drops what a round said once a step of it starts, so narration never stays on screen', async () => {
    const seen: string[] = [];
    session = start({
      changed: () => {
        const text = state.exchanges.at(-1)?.text;
        if (text !== undefined) seen.push(text);
      },
    });
    fetchMock.mockResolvedValueOnce(
      sse([
        ['start', { traceId: '00000000-0000-4000-8000-000000000001' }],
        ['text', { text: 'The reader wants their layout read first.' }],
        ['step', { id: 'toolu_r', kind: 'yours', state: 'running', label: 'Reading your layout' }],
        [
          'message',
          { content: [{ type: 'text', text: 'The reader wants their layout read first.' }, call] },
        ],
        [
          'pending',
          { calls: [{ id: 'toolu_r', name: 'read_my_layout', input: {} }], pending: { n: 1 } },
        ],
      ])
    );
    void session.ask('Q?', '/');
    await asking();
    const stepAt = seen.indexOf('The reader wants their layout read first.') + 1;
    expect(stepAt).toBeGreaterThan(0);
    expect(seen.slice(stepAt).every((text) => text === '')).toBe(true);
  });

  it('ends with no answer when the turn stops on a round that calls a tool', async () => {
    fetchMock.mockResolvedValueOnce(
      sse([
        ['start', { traceId: '00000000-0000-4000-8000-000000000001' }],
        ['message', { content: [{ type: 'text', text: 'The reader wants it read.' }, call] }],
        ['notice', { code: 'truncated' }],
        ['done', {}],
      ])
    );
    await session.ask('Q?', '/');
    expect(state.exchanges[0]).toMatchObject({ status: 'done', text: '' });
  });

  it('shows the unfinished notice when the turn ends with no text', async () => {
    fetchMock.mockResolvedValueOnce(
      sse([
        ['start', { traceId: '00000000-0000-4000-8000-000000000001' }],
        ['message', { content: [{ type: 'thinking', thinking: 'One more.', signature: 's' }] }],
        ['notice', { code: 'unfinished' }],
        ['done', {}],
      ])
    );
    await session.ask('Q?', '/');
    expect(state.exchanges[0]).toMatchObject({ status: 'done', text: '', notice: 'unfinished' });
  });

  it('takes back the reasoning of a round that another level does again, and keeps the rounds before it', async () => {
    fetchMock.mockResolvedValueOnce(
      sse([
        ['start', { traceId: '00000000-0000-4000-8000-000000000001' }],
        ['thinking', { text: 'Read the design.' }],
        ['message', { content: [call] }],
        ['thinking', { text: 'Move the pocket.' }],
        ['redo', { steps: [] }],
        ['thinking', { text: 'Grow the bin.' }],
        ['message', { content: [{ type: 'text', text: 'A larger bin.' }] }],
        ['done', {}],
      ])
    );
    await session.ask('Q?', '/');
    expect(state.exchanges[0]?.thinking).toBe('Read the design.\n\nGrow the bin.');
  });

  it('starts the text again when the server tries the round after an applied change again', async () => {
    fetchMock.mockResolvedValueOnce(pending());
    await session.ask('Q?', '/');
    await asking();
    const steps = structuredClone(state.exchanges[0].steps);
    expect(steps).toHaveLength(1);
    const seen: string[] = [];
    session = start({ changed: () => void seen.push(state.exchanges[0].text) });
    const full = 'The bin is now 4 units high.';
    fetchMock.mockResolvedValueOnce(
      sse([
        ['start', { traceId: '00000000-0000-4000-8000-000000000002' }],
        ['text', { text: 'The bin is now' }],
        ['redo', { steps: [] }],
        ['text', { text: full }],
        ['message', { content: [{ type: 'text', text: full }] }],
        ['done', {}],
      ])
    );
    await session.answerRequest(state.exchanges[0], { changes: true });
    expect(seen).toContain('The bin is now');
    expect(seen.slice(seen.indexOf('The bin is now'))).toContain('');
    expect(state.exchanges[0]).toMatchObject({ status: 'done', text: full, notice: null });
    expect(state.exchanges[0].steps.map(({ id }) => id)).toEqual(steps.map(({ id }) => id));
  });

  // The server passes on the empty deltas that the API sends while the model thinks.
  it('adds no blank lines to the reasoning for a round whose thinking has no text', async () => {
    fetchMock.mockResolvedValueOnce(
      sse([
        ['start', { traceId: '00000000-0000-4000-8000-000000000001' }],
        ['thinking', { text: 'The page says.' }],
        ['message', { content: [call] }],
        ['thinking', { text: '' }],
        ['message', { content: [call] }],
        ['thinking', { text: '' }],
        ['thinking', { text: 'So it stacks.' }],
        ['message', { content: [{ type: 'text', text: 'Layers stack bins.' }] }],
        ['done', {}],
      ])
    );
    await session.ask('Q?', '/');
    expect(state.exchanges[0]?.thinking).toBe('The page says.\n\nSo it stacks.');
  });

  it('asks, sends what the reader allowed with the envelope, and keeps the whole turn', async () => {
    fetchMock.mockResolvedValueOnce(pending());
    await session.ask('Q?', '/');
    await asking();
    const current = state.exchanges[0];
    expect(current?.status).toBe('asking');
    fetchMock.mockImplementationOnce((_url, init) =>
      Promise.resolve(answer((JSON.parse(init?.body as string) as { results: unknown }).results))
    );
    if (current) await session.answerRequest(current, { reads: true });
    expect(bodyOf(1)).toMatchObject({
      op: 'resume',
      pending: { n: 1 },
      results: [{ callId: 'toolu_r', status: 'shared', data: { layout: null } }],
    });
    expect(state.exchanges[0]).toMatchObject({ status: 'done', personal: true, request: null });
    const stored = JSON.parse(storage.getItem(KEY) ?? '{}') as {
      turns: { messages: unknown[]; results: unknown[] }[];
    };
    expect(stored.turns[0]?.messages).toHaveLength(2);
    expect(stored.turns[0]?.results).toEqual([
      { callId: 'toolu_r', status: 'shared', data: { layout: null } },
    ]);
  });

  it('sends only a decline, with the host label on the step', async () => {
    fetchMock.mockResolvedValueOnce(pending());
    await session.ask('Q?', '/');
    await asking();
    fetchMock.mockResolvedValueOnce(answer([{ callId: 'toolu_r', status: 'declined' }]));
    const current = state.exchanges[0];
    if (current) await session.answerRequest(current, { reads: false });
    expect(bodyOf(1).results).toEqual([{ callId: 'toolu_r', status: 'declined' }]);
    expect(state.exchanges[0]?.personal).toBe(false);
    expect(state.exchanges[0]?.steps[0]).toMatchObject({ state: 'done', label: 'Not shared' });
  });

  describe('the read that goes with the first question', () => {
    const name = 'read_my_layout';
    const data = { layout: null };
    const prepared = { id: 'x', title: '', preview: '', data, unavailable: false };
    const prepare = vi.fn<SessionHost['prepareCalls']>();
    const never = (): Promise<PreparedCall[]> => new Promise(() => undefined);
    const fresh = (extra: Partial<SessionHost> = {}): Session => {
      storage = memory();
      state.exchanges = [];
      return start({ firstRead: () => name, prepareCalls: prepare, ...extra });
    };

    beforeEach(() => {
      prepare.mockReset();
      prepare.mockResolvedValue([prepared]);
      fetchMock.mockImplementation(() => Promise.resolve(answer()));
    });
    afterEach(() => vi.useRealTimers());

    it('goes with the first question only, and marks the chat as one with personal data', async () => {
      session = fresh();
      await session.ask('Q?', 'app/layout');
      expect(prepare.mock.calls[0]?.[0]).toMatchObject([{ name, input: {} }]);
      expect(bodyOf(0).read).toEqual({ name, data });
      expect(state.exchanges[0]).toMatchObject({ status: 'done', personal: true });

      await session.ask('Then?', 'app/layout');
      expect(bodyOf(1)).not.toHaveProperty('read');
      expect(prepare).toHaveBeenCalledTimes(1);
      expect(state.exchanges[1]?.personal).toBe(true);
    });

    it('goes again with a Retry of the first question, but not with the question after it', async () => {
      session = fresh();
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
      await session.ask('Q?', '/');
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 500 }));
      await session.retry('/');
      expect(bodyOf(1).read).toEqual({ name, data });
      await session.ask('Then?', '/');
      expect(bodyOf(2)).not.toHaveProperty('read');
    });

    it.each([
      { summary: { text: 'A drawer.', signature: 'a'.repeat(64) } },
      { earlier: [{ question: 'Q?', text: 'A.' }] },
    ])('does not go in a chat whose turns are gone: %o', async (chat) => {
      session = fresh();
      storage.setItem(KEY, JSON.stringify({ sessionId: 'session-0001', turns: [], ...chat }));
      await session.ask('Then?', '/');
      expect(bodyOf(0)).not.toHaveProperty('read');
    });

    it('does not run for a command, a photo, the docs host, or without the permission', async () => {
      const command: AskCommand = { name: 'check', mode: 'layout', findings: [] };
      await fresh().ask('Q?', '/', command);
      await fresh().ask('Q?', '/', undefined, { data: 'x', width: 1, height: 1 });
      await fresh({ firstRead: undefined }).ask('Q?', '/');
      await fresh({ firstRead: () => null }).ask('Q?', '/');
      for (const n of [0, 1, 2, 3]) expect(bodyOf(n)).not.toHaveProperty('read');
      expect(prepare).not.toHaveBeenCalled();
    });

    it('stays out when it is unavailable, fails, or loses its permission meanwhile', async () => {
      prepare.mockResolvedValueOnce([{ ...prepared, unavailable: true }]);
      await fresh().ask('Q?', '/');
      prepare.mockRejectedValueOnce(new Error('no storage'));
      await fresh().ask('Q?', '/');
      const firstRead = vi.fn().mockReturnValueOnce(name).mockReturnValue(null);
      await fresh({ firstRead }).ask('Q?', '/');
      for (const n of [0, 1, 2]) expect(bodyOf(n)).not.toHaveProperty('read');
      expect(prepare).toHaveBeenCalledTimes(3);
    });

    it('holds the question for 500 ms at most, then ends the read', async () => {
      vi.useFakeTimers();
      prepare.mockImplementationOnce(never);
      const asked = fresh().ask('Q?', '/');
      await vi.advanceTimersByTimeAsync(499);
      expect(fetchMock).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await asked;
      expect(bodyOf(0)).not.toHaveProperty('read');
      expect(prepare.mock.calls[0]?.[1].aborted).toBe(true);
      expect(state.exchanges[0]).toMatchObject({ status: 'done', personal: false });
    });

    it('sends nothing when Stop ends the question during the read', async () => {
      prepare.mockImplementationOnce(never);
      session = fresh();
      const asked = session.ask('Q?', '/');
      session.stop();
      await asked;
      expect(fetchMock).not.toHaveBeenCalled();
      expect(state.exchanges[0]?.status).toBe('stopped');
      expect(session.busy()).toBe(false);
    });
  });

  it('marks every call unavailable when the host cannot prepare them', async () => {
    prepareCalls = () => Promise.reject(new Error('no storage'));
    fetchMock.mockResolvedValueOnce(pending());
    await session.ask('Q?', '/');
    await asking();
    expect(state.exchanges[0]?.request?.calls).toEqual([
      { id: 'toolu_r', title: '', preview: null, data: null, unavailable: true },
    ]);
  });

  it('leaves a waiting request behind when the reader asks something else', async () => {
    fetchMock.mockResolvedValueOnce(pending());
    await session.ask('Q?', '/');
    await asking();
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('Other?', '/');
    expect(state.exchanges[0]).toMatchObject({ status: 'stopped', request: null });
    expect(state.exchanges[0]?.steps[0]?.state).toBe('error');
  });

  describe('a turn that ends with no answer', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    const broken = (): Response => {
      const encoder = new TextEncoder();
      let sent = false;
      return new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            if (sent) {
              controller.error(new TypeError('network error'));
              return;
            }
            sent = true;
            const text = { content: [{ type: 'text', text: 'Half of an answer' }] };
            controller.enqueue(encoder.encode(`event: message\ndata: ${JSON.stringify(text)}\n\n`));
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } }
      );
    };

    it('tells the host when the stream ends before its done event', async () => {
      const lost = vi.fn();
      session = start({ lost });
      fetchMock.mockResolvedValueOnce(
        sse([
          ['start', { traceId: '00000000-0000-4000-8000-000000000003' }],
          ['message', { content: [{ type: 'text', text: 'Half of an answer' }] }],
        ])
      );

      await session.ask('Q?', '/');

      expect(state.exchanges[0]).toMatchObject({ status: 'error', stored: false });
      expect(lost).toHaveBeenCalledTimes(1);
      expect(lost.mock.calls[0]?.[0]).toBeInstanceOf(Error);
    });

    it.each([
      { onLine: false, notice: 'failed' },
      { onLine: true, notice: 'serverFailed' },
    ])('gives $notice for a cut stream when onLine is $onLine', async ({ onLine, notice }) => {
      vi.stubGlobal('navigator', { onLine });
      fetchMock.mockResolvedValueOnce(
        sse([['start', { traceId: '00000000-0000-4000-8000-000000000003' }]])
      );

      await session.ask('Q?', '/');

      expect(state.exchanges[0]).toMatchObject({ status: 'error', notice });
    });

    it('tells the host when the stream breaks', async () => {
      const lost = vi.fn();
      session = start({ lost });
      fetchMock.mockResolvedValueOnce(broken());

      await session.ask('Q?', '/');

      expect(state.exchanges[0]).toMatchObject({ status: 'error', stored: false });
      expect(lost).toHaveBeenCalledTimes(1);
      expect(lost.mock.calls[0]?.[0]).toMatchObject({ message: 'network error' });
    });

    it('tells the host nothing for an answer or for Stop', async () => {
      const lost = vi.fn();
      session = start({ lost });
      fetchMock.mockResolvedValueOnce(answer());
      await session.ask('Q?', '/');

      fetchMock.mockImplementationOnce(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError'))
            );
          })
      );
      const asked = session.ask('Again?', '/');
      await vi.waitFor(() => expect(session.busy()).toBe(true));
      session.stop();
      await asked;

      expect(state.exchanges.map((item) => item.status)).toEqual(['done', 'stopped']);
      expect(lost).not.toHaveBeenCalled();
    });
  });

  describe('a request that the reader passes with a new question', () => {
    const skipped = [{ callId: 'toolu_r', status: 'skipped' }];
    const closedThen = (text: string): Response =>
      sse([
        ['start', { traceId: '00000000-0000-4000-8000-000000000003' }],
        [
          'closed',
          {
            turn: {
              question: 'Q?',
              page: '/',
              locale: 'en',
              results: skipped,
              v: 2,
              signature: 'c'.repeat(64),
            },
          },
        ],
        ['message', { content: [{ type: 'text', text }] }],
        [
          'done',
          { turn: { question: 'Other?', page: '/', locale: 'en', signature: 'd'.repeat(64) } },
        ],
      ]);
    const keptTurns = () =>
      (JSON.parse(storage.getItem(KEY) ?? '{}') as { turns: Record<string, unknown>[] }).turns;

    it('carries the envelope, and keeps the closed turn before the new one', async () => {
      fetchMock.mockResolvedValueOnce(pending());
      await session.ask('Q?', '/');
      await asking();
      fetchMock.mockResolvedValueOnce(closedThen('Sure.'));
      await session.ask('Other?', '/');
      expect(bodyOf(1)).toMatchObject({ question: 'Other?', passed: { n: 1 }, turns: [] });
      expect(keptTurns()).toMatchObject([
        { question: 'Q?', messages: [[call]], results: skipped, signature: 'c'.repeat(64) },
        { question: 'Other?', signature: 'd'.repeat(64) },
      ]);
      expect(state.exchanges[0]).toMatchObject({ status: 'stopped', request: null, stored: true });

      fetchMock.mockResolvedValueOnce(answer());
      await session.ask('Third?', '/');
      expect(bodyOf(2)).not.toHaveProperty('passed');
      expect(bodyOf(2).turns).toHaveLength(2);
    });

    it('sends an envelope with the next question only', async () => {
      fetchMock.mockResolvedValueOnce(pending());
      await session.ask('Q?', '/');
      await asking();
      fetchMock.mockResolvedValueOnce(answer());
      await session.ask('Other?', '/');
      fetchMock.mockResolvedValueOnce(answer());
      await session.ask('Third?', '/');
      expect(bodyOf(2)).not.toHaveProperty('passed');
    });

    it('keeps no closed turn when the question fails before the server closes it', async () => {
      fetchMock.mockResolvedValueOnce(pending());
      await session.ask('Q?', '/');
      await asking();
      fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
      await session.ask('Other?', '/');
      expect(bodyOf(1)).toHaveProperty('passed');
      expect(keptTurns() ?? []).toEqual([]);
      expect(state.exchanges[0]).toMatchObject({ status: 'stopped' });
    });
  });

  it('gives a code for each failure, for the panel to word', async () => {
    fetchMock.mockResolvedValueOnce(pending());
    await session.ask('Q?', '/');
    await asking();
    fetchMock.mockResolvedValueOnce(new Response('{"code":"EXPIRED"}', { status: 410 }));
    const current = state.exchanges[0];
    if (current) await session.answerRequest(current, { reads: true });
    expect(state.exchanges[0]).toMatchObject({ status: 'error', request: null, notice: 'expired' });

    fetchMock.mockResolvedValueOnce(new Response('{"code":"RESTING"}', { status: 429 }));
    await session.ask('Again?', '/');
    expect(state.exchanges[1]?.notice).toBe('resting');
    expect(state.resting).toBe(true);
    expect(state.rest).toEqual({ own: false, limit: null, backAt: null });

    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 429 }));
    await session.ask('Third?', '/');
    expect(state.exchanges[2]?.notice).toBe('rateLimited');

    fetchMock.mockResolvedValueOnce(sse([['error', { code: 'busy' }]]));
    await session.ask('Fourth?', '/');
    expect(state.exchanges[3]).toMatchObject({ status: 'error', notice: 'busy' });

    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await session.ask('Fifth?', '/');
    expect(state.exchanges[4]).toMatchObject({ status: 'error', notice: 'failed' });
  });

  it('restores the kept chat once, with links to this site only after a turn that shared data', () => {
    storage.setItem(
      KEY,
      JSON.stringify({
        sessionId: 'kept-0001',
        turns: [
          {
            question: 'Mine?',
            page: '/',
            locale: 'en',
            signature: 'b'.repeat(64),
            messages: [[{ type: 'text', text: 'Yours.' }]],
            results: [{ callId: 'c', status: 'shared', data: {} }],
          },
          {
            question: 'Then?',
            page: '/',
            locale: 'en',
            signature: 'c'.repeat(64),
            messages: [[{ type: 'text', text: 'Next.' }]],
          },
        ],
      })
    );
    session.restore();
    expect(state.exchanges.map((e) => [e.question, e.text, e.personal, e.status])).toEqual([
      ['Mine?', 'Yours.', true, 'done'],
      ['Then?', 'Next.', true, 'done'],
    ]);
    session.restore();
    expect(state.exchanges).toHaveLength(2);
  });

  it("records the host's count of the day on each new question, and leaves a Retry uncounted", async () => {
    let count = 0;
    const countQuestion = vi.fn(() => ++count);
    session = start({ countQuestion });
    fetchMock.mockResolvedValueOnce(answer(undefined, 'First.'));
    await session.ask('Q?', '/');
    fetchMock.mockResolvedValueOnce(answer(undefined, 'Second.'));
    await session.ask('Then?', '/');
    expect(state.exchanges.map((e) => e.askedToday)).toEqual([1, 2]);
    fetchMock.mockResolvedValueOnce(answer(undefined, 'Again.'));
    await session.retry('/');
    expect(countQuestion).toHaveBeenCalledTimes(2);
    expect(state.exchanges.at(-1)?.askedToday).toBeUndefined();
  });

  it('shows an answer of the app itself, which no request carries and no reload keeps', async () => {
    const countQuestion = vi.fn(() => 1);
    session = start({ countQuestion, settings: () => ({ analytics: true, locale: 'en' }) });
    expect(session.answerHere('  /check  ', 'app/layout', 'No problems found.')).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(countQuestion).not.toHaveBeenCalled();
    expect(state.exchanges).toMatchObject([
      {
        question: '/check',
        text: 'No problems found.',
        status: 'done',
        local: true,
        stored: false,
      },
    ]);
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('Q?', 'app/layout');
    // The trace counts an answer with no kept turn as a lost one, and this one never had a turn.
    expect(bodyOf(0)).toMatchObject({ turns: [], client: { shown: 0, stored: 0 } });
    state.exchanges = [];
    session.restore();
    expect(state.exchanges.map((e) => e.question)).toEqual(['Q?']);
  });

  it('keeps Retry on the last question to the server when the app answers after it', async () => {
    fetchMock.mockResolvedValueOnce(answer(undefined, 'First.'));
    await session.ask('Q?', '/');
    session.answerHere('/check', '/', 'No problems found.');
    fetchMock.mockResolvedValueOnce(answer(undefined, 'Again.'));
    await session.retry('/');
    expect(bodyOf(1)).toMatchObject({ question: 'Q?', turns: [] });
    expect(state.exchanges.map((e) => e.text)).toEqual(['No problems found.', 'Again.']);
  });

  it('leaves a card that waits for the reader open, and gives no answer while another runs', async () => {
    fetchMock.mockResolvedValueOnce(pending());
    void session.ask('Mine?', '/');
    await asking();
    expect(session.answerHere('/check', '/', 'No problems found.')).toBe(true);
    expect(state.exchanges[0].status).toBe('asking');
    let finish: (response: Response) => void = () => undefined;
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    const answered = session.answerRequest(state.exchanges[0], { reads: true });
    expect(session.answerHere('/check', '/', 'No problems found.')).toBe(false);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    finish(answer());
    await answered;
    expect(state.exchanges.map((e) => e.text)).toEqual(['Your Desk layout.', 'No problems found.']);
  });

  it('keeps the part of a question with it for a Retry, and gives it to no other chat', async () => {
    const asked = () => state.exchanges.at(-1)?.askedAt;
    const askedAt = { session: 1, key: 'cutout:a' };
    fetchMock.mockResolvedValueOnce(answer(undefined, 'First.'));
    await session.ask('How tall is it?', '/');
    const other = JSON.parse(storage.getItem(KEY) ?? '{}') as Conversation;
    session.newChat();
    fetchMock.mockResolvedValueOnce(answer(undefined, 'Deeper.'));
    await session.ask('Circle: Deeper', '/', undefined, undefined, askedAt);
    fetchMock.mockResolvedValueOnce(answer(undefined, 'Deeper again.'));
    await session.retry('/');
    expect(asked()).toEqual(askedAt);
    session.open(other);
    fetchMock.mockResolvedValueOnce(answer(undefined, 'Second.'));
    await session.retry('/');
    expect(asked()).toBeUndefined();
  });

  it('retries the last question without its stored turn, and starts a new chat', async () => {
    fetchMock.mockResolvedValueOnce(answer(undefined, 'First.'));
    await session.ask('Q?', '/');
    fetchMock.mockResolvedValueOnce(answer(undefined, 'Second.'));
    await session.retry('/');
    expect(bodyOf(1).turns).toEqual([]);
    expect(state.exchanges.map((e) => e.text)).toEqual(['Second.']);
    session.newChat();
    expect(state.exchanges).toEqual([]);
    expect(JSON.parse(storage.getItem(KEY) ?? '{}')).toEqual({
      sessionId: 'session-0001',
      turns: [],
    });
  });

  describe('with levels', () => {
    const quick = { level: 'quick', start: 'quick' } as const;
    const levelFor = vi.fn((_asked: unknown, more: boolean) =>
      more ? ({ level: 'standard', stepUp: true, start: 'quick' } as const) : quick
    );
    const leveled = vi.fn();
    const onLevel = (level: unknown, text: string): Response =>
      sse([
        ['start', { traceId: '00000000-0000-4000-8000-000000000003', level }],
        ['message', { content: [{ type: 'text', text }] }],
        [
          'done',
          {
            level,
            turn: { question: 'Q?', page: '/', locale: 'en', signature: 'b'.repeat(64) },
          },
        ],
      ]);
    const refusal = (): Response =>
      new Response(JSON.stringify({ code: 'RESTING', backAt: '2027-01-02T00:00:00.000Z' }), {
        status: 503,
      });

    beforeEach(() => {
      vi.clearAllMocks();
      session = start({
        levelFor,
        leveled,
        settings: () => ({ analytics: true, locale: 'en' }),
      });
      fetchMock.mockResolvedValueOnce(onLevel({ on: 'quick' }, 'Fast.'));
    });

    it('asks on the level of the host, and keeps the level that answered through a reload', async () => {
      await session.ask('Q?', '/');
      expect(bodyOf(0)).toMatchObject({ level: 'quick', client: { start: 'quick' } });
      expect(bodyOf(0)).not.toHaveProperty('stepUp');
      expect(state.exchanges[0]).toMatchObject({ asked: quick, level: { on: 'quick' } });
      expect(leveled).toHaveBeenLastCalledWith(quick, { on: 'quick' });
      state.exchanges = [];
      session.restore();
      expect(state.exchanges[0]?.level).toEqual({ on: 'quick' });
    });

    it('tells the host what the reader has left, from the event that starts the answer', async () => {
      const counted = vi.fn();
      const until = '2027-01-02T00:00:00.000Z';
      session = start({ levelFor, counted });
      fetchMock.mockReset();
      fetchMock.mockResolvedValueOnce(
        sse([
          [
            'start',
            {
              traceId: '00000000-0000-4000-8000-000000000003',
              level: { on: 'standard' },
              left: { standard: 2, quick: 50, until },
            },
          ],
          ['message', { content: [{ type: 'text', text: 'Yes.' }] }],
          ['done', { level: { on: 'standard' } }],
        ])
      );
      await session.ask('Q?', '/');
      expect(counted.mock.calls).toEqual([[{ standard: 2, quick: 50, until: Date.parse(until) }]]);
    });

    it('sends the credits that the reader agreed to, and says when the account has too few', async () => {
      levelFor.mockReturnValueOnce({ level: 'deep', credits: 2 } as never);
      fetchMock.mockReset();
      fetchMock.mockResolvedValueOnce(Response.json({ code: 'NO_CREDITS' }, { status: 402 }));
      await session.ask('Q?', '/');
      expect(bodyOf(0)).toMatchObject({ level: 'deep', credits: 2 });
      expect(state.exchanges[0]).toMatchObject({ notice: 'noCredits' });
      expect(state.resting).toBe(false);
    });

    it('goes on with the free levels after the refusal of a paid question', async () => {
      levelFor.mockReturnValueOnce({ level: 'deep', credits: 2 } as never);
      fetchMock.mockReset();
      fetchMock.mockResolvedValueOnce(refusal());
      await session.ask('Q?', '/');
      expect(state.exchanges[0]).toMatchObject({ notice: 'resting' });
      expect(state.resting).toBe(false);
    });

    it('asks again with more effort, in place of the first answer', async () => {
      await session.ask('Q?', '/');
      fetchMock.mockResolvedValueOnce(onLevel({ on: 'standard', stepUp: 'asked' }, 'Deeper.'));
      expect(await session.retry('/', undefined, true)).toBeNull();
      expect(bodyOf(1)).toMatchObject({ level: 'standard', stepUp: true, turns: [] });
      expect(state.exchanges.map((e) => e.text)).toEqual(['Deeper.']);
      expect(state.exchanges[0]?.level).toEqual({ on: 'standard', stepUp: 'asked' });
    });

    it('puts the first answer back when the try with more effort gets none', async () => {
      await session.ask('Q?', '/');
      const kept = storage.getItem(KEY);
      fetchMock.mockResolvedValueOnce(refusal());
      expect(await session.retry('/', undefined, true)).toBe('resting');
      expect(state.exchanges.map((e) => e.text)).toEqual(['Fast.']);
      expect(storage.getItem(KEY)).toBe(kept);
      // Quick still answers, so the panel goes on.
      expect(state.resting).toBe(false);
      fetchMock.mockResolvedValueOnce(onLevel({ on: 'quick' }, 'Next.'));
      await session.ask('Then?', '/');
      expect(bodyOf(2).turns).toHaveLength(1);
    });
  });

  it('sends the facts for the trace only with analytics on, and marks a retry', async () => {
    fetchMock.mockResolvedValueOnce(answer(undefined, 'First.'));
    await session.ask('Q?', '/');
    expect(bodyOf(0)).not.toHaveProperty('client');

    let ids = 0;
    session = start({
      settings: () => ({ analytics: true, locale: 'en' }),
      newId: () => `load-000${++ids}`,
    });
    session.restore();
    fetchMock.mockResolvedValueOnce(answer(undefined, 'Second.'));
    await session.ask('Then?', '/');
    const { client } = bodyOf(1) as { client: { load: string } };
    expect(client).toEqual({ load: client.load, shown: 1, stored: 1 });

    fetchMock.mockResolvedValueOnce(answer(undefined, 'Third.'));
    await session.retry('/');
    expect(bodyOf(2).client).toEqual({ load: client.load, retry: true, shown: 1, stored: 1 });
    fetchMock.mockResolvedValueOnce(answer(undefined, 'Fourth.'));
    await session.ask('And?', '/');
    expect(bodyOf(3).client).toEqual({ load: client.load, shown: 2, stored: 2 });
  });

  it('says how a question started, also when Retry asks it again', async () => {
    session = start({ settings: () => ({ analytics: true, locale: 'en' }) });
    const origin = { from: 'suggestion', starter: 'scoop' } as const;
    fetchMock.mockResolvedValueOnce(answer(undefined, 'First.'));
    await session.ask('Add a scoop.', '/', undefined, undefined, undefined, origin);
    expect(bodyOf(0).client).toMatchObject(origin);
    fetchMock.mockResolvedValueOnce(answer(undefined, 'Again.'));
    await session.retry('/');
    expect(bodyOf(1).client).toMatchObject({ ...origin, retry: true });
  });

  it('counts an answer on screen whose turn the panel did not keep', async () => {
    session = start({ settings: () => ({ analytics: true, locale: 'en' }) });
    fetchMock.mockResolvedValueOnce(
      sse([
        ['message', { content: [{ type: 'text', text: 'First.' }] }],
        ['done', {}],
      ])
    );
    await session.ask('Q?', '/');
    fetchMock.mockResolvedValueOnce(answer(undefined, 'Second.'));
    await session.ask('Then?', '/');
    expect(bodyOf(1)).toMatchObject({ turns: [], client: { shown: 1, stored: 0 } });
  });

  it('gives the host a chat each time it changes, so the host can keep a history', async () => {
    const kept: unknown[] = [];
    session = start({ kept: (conversation) => void kept.push(conversation) });
    fetchMock.mockResolvedValueOnce(answer(undefined, 'First.'));
    await session.ask('Q?', '/');
    expect(kept).toHaveLength(1);
    expect(kept.at(-1)).toMatchObject({ sessionId: 'session-0001', turns: [{ question: 'Q?' }] });
    expect(kept.at(-1)).toEqual(JSON.parse(storage.getItem(KEY) ?? 'null'));

    session.newChat();
    expect(kept).toHaveLength(1);
    expect(JSON.parse(storage.getItem(KEY) ?? 'null')).toMatchObject({ turns: [] });
  });

  describe('a chat from the history', () => {
    const saved = {
      sessionId: 'session-saved',
      turns: [
        {
          question: 'How deep is a 3u bin?',
          page: 'app/layout',
          locale: 'en',
          signature: 'b'.repeat(64),
          messages: [[{ type: 'text', text: 'It is 21 mm.' }]],
        },
      ],
      earlier: [{ question: 'The first one?', text: 'An older answer.' }],
    };

    it('opens with its answers, in the tab, and goes on with its turns', async () => {
      const kept: unknown[] = [];
      session = start({ kept: (conversation) => void kept.push(conversation) });
      fetchMock.mockResolvedValueOnce(answer(undefined, 'First.'));
      await session.ask('Q?', '/');

      const first = session.chatId();
      session.open(saved);
      expect(first).not.toBe('session-saved');
      expect(session.chatId()).toBe('session-saved');
      expect(state.earlier.map((e) => e.question)).toEqual(['The first one?']);
      expect(state.exchanges.map((e) => [e.question, e.text, e.status])).toEqual([
        ['How deep is a 3u bin?', 'It is 21 mm.', 'done'],
      ]);
      expect(JSON.parse(storage.getItem(KEY) ?? 'null')).toEqual(saved);
      // A history that heard of it would count the chat as changed, and list it first.
      expect(kept).toHaveLength(1);

      fetchMock.mockResolvedValueOnce(answer(undefined, 'Second.'));
      await session.ask('And a 6u bin?', '/');
      expect(bodyOf(1)).toMatchObject({ sessionId: 'session-saved', turns: saved.turns });
      expect(kept).toHaveLength(2);
      expect(kept.at(-1)).toMatchObject({ sessionId: 'session-saved' });
    });

    it('gives each shown answer an id that no other answer of the page has', async () => {
      fetchMock.mockResolvedValueOnce(answer(undefined, 'First.'));
      await session.ask('Q?', '/');
      const before = state.exchanges.map((e) => e.id);

      session.open(saved);
      const ids = [...state.earlier, ...state.exchanges].map((e) => e.id);
      expect(new Set([...before, ...ids]).size).toBe(before.length + ids.length);
    });

    it('stops the answer that streams, so it does not land in the opened chat', async () => {
      let release: (response: Response) => void = () => undefined;
      fetchMock.mockImplementationOnce(
        (_url, init) =>
          new Promise<Response>((resolve, reject) => {
            release = resolve;
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('Stopped', 'AbortError'))
            );
          })
      );
      const asked = session.ask('Q?', '/');
      await vi.waitFor(() => expect(session.busy()).toBe(true));

      session.open(saved);
      release(answer(undefined, 'Late.'));
      await asked;

      expect(session.busy()).toBe(false);
      expect(state.exchanges.map((e) => e.question)).toEqual(['How deep is a 3u bin?']);
      expect(JSON.parse(storage.getItem(KEY) ?? 'null')).toEqual(saved);
    });
  });

  it('records where each question was asked, and asks it there again on Retry', async () => {
    fetchMock.mockResolvedValueOnce(answer(undefined, 'First.'));
    await session.ask('Q?', 'app/layout');
    expect(bodyOf(0)).toMatchObject({ question: 'Q?', page: 'app/layout' });
    expect(state.exchanges[0].page).toBe('app/layout');
    fetchMock.mockResolvedValueOnce(answer(undefined, 'Again.'));
    await session.retry('app/designer');
    expect(bodyOf(1)).toMatchObject({ page: 'app/designer' });
    expect(state.exchanges.at(-1)?.page).toBe('app/designer');
  });

  it("counts /check findings that name the reader's bins as shared data, now and after a reload", async () => {
    const command: AskCommand = {
      name: 'check',
      mode: 'layout',
      findings: [{ code: 'binsInStash', severity: 'warning', count: 1, names: ['Spare'] }],
    };
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('/check', 'app/layout', command);
    expect(state.exchanges[0]?.personal).toBe(true);
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('/check', 'app/layout', {
      name: 'check',
      mode: 'layout',
      findings: [],
    });
    expect(state.exchanges[1]?.personal).toBe(true);
  });

  describe('Retry on a command that reads the app', () => {
    const stale: AskCommand = {
      name: 'check',
      mode: 'baseplate',
      findings: [{ code: 'plateOverDrawer', severity: 'problem', mm: 252 }],
    };
    const fresh: AskCommand = { name: 'check', mode: 'baseplate', findings: [] };

    beforeEach(async () => {
      fetchMock.mockResolvedValueOnce(answer());
      await session.ask('/check', 'app/baseplate', stale);
    });

    it('asks with the facts as they are now, not the ones of the first ask', async () => {
      const refresh = vi.fn((_: AskCommand) => Promise.resolve(fresh));
      fetchMock.mockResolvedValueOnce(answer());
      await session.retry('app/baseplate', refresh);
      expect(refresh).toHaveBeenCalledWith(stale);
      expect(bodyOf(1)).toMatchObject({ question: '/check', command: fresh });
      expect(state.exchanges).toHaveLength(1);
      expect(state.exchanges[0]?.command).toEqual(fresh);
    });

    it('asks nothing and keeps the answer when the facts cannot be read again', async () => {
      await session.retry('app/baseplate', () => Promise.resolve(null));
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(state.exchanges.map((e) => e.status)).toEqual(['done']);
    });

    it('asks nothing when the chat moves on while the facts are read', async () => {
      let release: (command: AskCommand) => void = () => undefined;
      const retried = session.retry(
        'app/baseplate',
        () => new Promise<AskCommand>((resolve) => (release = resolve))
      );
      session.newChat();
      release(fresh);
      await retried;
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(state.exchanges).toEqual([]);
    });
  });

  it('asks a restored command again on Retry, after a reload', async () => {
    const command = { name: 'plan', width: 6, depth: 4, unit: 'u' } as const;
    storage.setItem(
      KEY,
      JSON.stringify({
        sessionId: 'kept-0001',
        turns: [
          {
            question: '/plan 6x4',
            page: 'app/layout',
            locale: 'en',
            command,
            signature: 'b'.repeat(64),
            messages: [[{ type: 'text', text: 'Planned.' }]],
          },
        ],
      })
    );
    session = start({ door: 'app' });
    session.restore();
    expect(state.exchanges[0]).toMatchObject({ command });
    fetchMock.mockResolvedValueOnce(answer(undefined, 'Again.'));
    await session.retry('app/layout');
    expect(bodyOf(0)).toMatchObject({ question: '/plan 6x4', command });
  });

  it('sends a command with its question, keeps it signed in the turn, and asks it again on Retry', async () => {
    const command = { name: 'plan', width: 6, depth: 4, unit: 'u' } as const;
    fetchMock.mockResolvedValueOnce(
      sse([
        ['message', { content: [{ type: 'text', text: 'Planned.' }] }],
        [
          'done',
          {
            turn: {
              question: '/plan 6x4',
              page: 'app/layout',
              locale: 'en',
              command,
              signature: 'a'.repeat(64),
            },
          },
        ],
      ])
    );
    await session.ask('/plan 6x4', 'app/layout', command);
    expect(bodyOf(0)).toMatchObject({ question: '/plan 6x4', command });
    expect(state.exchanges[0]).toMatchObject({ command });
    const kept = JSON.parse(storage.getItem(KEY) ?? '{}') as { turns: { command?: unknown }[] };
    expect(kept.turns[0].command).toEqual(command);
    fetchMock.mockResolvedValueOnce(answer(undefined, 'Again.'));
    await session.retry('app/layout');
    expect(bodyOf(1)).toMatchObject({ command });
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('Q?', 'app/layout');
    expect(bodyOf(2)).not.toHaveProperty('command');
  });

  it('reads the screen for each ask, so a Retry sends it as it is then', async () => {
    const shown: (OnScreen | undefined)[] = ['failedBuild', 'warnings', undefined];
    session = start({ onScreen: () => shown.shift() });
    fetchMock.mockResolvedValueOnce(pending());
    await session.ask('Why did it fail?', 'app/designer');
    expect(bodyOf(0)).toMatchObject({ onScreen: 'failedBuild' });
    // A resume goes on with the envelope, which signed the hint of its ask.
    await asking();
    fetchMock.mockResolvedValueOnce(answer(undefined, 'A fuse failed.'));
    const current = state.exchanges[0];
    if (current) await session.answerRequest(current, { reads: true });
    expect(bodyOf(1)).toMatchObject({ op: 'resume' });
    expect(bodyOf(1)).not.toHaveProperty('onScreen');
    fetchMock.mockResolvedValueOnce(answer(undefined, 'Again.'));
    await session.retry('app/designer');
    expect(bodyOf(2)).toMatchObject({ op: 'ask', onScreen: 'warnings' });
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('Q?', 'app/designer');
    expect(bodyOf(3)).not.toHaveProperty('onScreen');
  });

  it('sends a photo with its question and each resume of its turn, and never with a later question', async () => {
    const photo = { data: '/9j/AAAA', width: 640, height: 480 };
    const note = { sha256: 'b'.repeat(64), width: 640, height: 480 };
    fetchMock.mockResolvedValueOnce(pending());
    await session.ask('What is this?', 'app/layout', undefined, photo);
    expect(bodyOf(0)).toMatchObject({ photo: { mediaType: 'image/jpeg', data: '/9j/AAAA' } });
    // A photo is the reader's own: the answers link only to this site.
    expect(state.exchanges[0]).toMatchObject({ photo, personal: true });
    await asking();
    fetchMock.mockResolvedValueOnce(
      sse([
        ['message', { content: [{ type: 'text', text: 'A caliper.' }] }],
        [
          'done',
          {
            turn: {
              question: 'What is this?',
              page: 'app/layout',
              locale: 'en',
              photo: note,
              signature: 'a'.repeat(64),
            },
          },
        ],
      ])
    );
    const current = state.exchanges[0];
    if (current) await session.answerRequest(current, { reads: false });
    expect(bodyOf(1)).toMatchObject({ op: 'resume', photo: { data: '/9j/AAAA' } });
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('And this?', 'app/layout');
    expect(bodyOf(2)).not.toHaveProperty('photo');
    expect(JSON.stringify(bodyOf(2))).not.toContain('/9j/AAAA');
    expect((bodyOf(2).turns as Record<string, unknown>[])[0]).toMatchObject({ photo: note });
    // After a reload, the turn keeps its note and its link rule, not the image.
    state.exchanges = [];
    start().restore();
    expect(state.exchanges[0]).toMatchObject({ personal: true, photoGone: true });
    expect(state.exchanges[0]).not.toHaveProperty('photo');
  });

  it("sends a read's picture with each resume of its turn, and never with a later question", async () => {
    prepareCalls = (calls) =>
      Promise.resolve(
        calls.map((c) => ({
          id: c.id,
          title: 'The preview',
          preview: null,
          data: { outcome: 'shown' },
          unavailable: false,
          picture: '/9j/BBBB',
        }))
      );
    fetchMock.mockResolvedValueOnce(pending());
    await session.ask('Does it look right?', 'app/designer');
    await asking();
    fetchMock.mockResolvedValueOnce(pending());
    const first = state.exchanges[0];
    if (first) await session.answerRequest(first, { reads: true });
    expect(bodyOf(1)).toMatchObject({
      op: 'resume',
      pictures: [{ callId: 'toolu_r', mediaType: 'image/jpeg', data: '/9j/BBBB' }],
    });
    // The same turn's next resume carries it again.
    await asking();
    fetchMock.mockResolvedValueOnce(answer());
    const again = state.exchanges[0];
    if (again) await session.answerRequest(again, { reads: false });
    expect(bodyOf(2)).toMatchObject({ pictures: [{ data: '/9j/BBBB' }] });
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('And now?', 'app/designer');
    expect(JSON.stringify(bodyOf(3))).not.toContain('/9j/BBBB');
  });

  it('does not ask a restored photo question again without its photo', async () => {
    const turn = {
      question: 'What is this?',
      page: 'app/layout',
      locale: 'en',
      messages: [[{ type: 'text', text: 'A caliper.' }]],
      photo: { sha256: 'b'.repeat(64), width: 640, height: 480 },
      signature: 'a'.repeat(64),
    };
    storage.setItem(KEY, JSON.stringify({ sessionId: 'session-0001', turns: [turn] }));
    session.restore();
    await session.retry('app/layout');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(JSON.parse(storage.getItem(KEY) ?? '{}')).toMatchObject({ turns: [turn] });
  });

  it('asks a question with a photo again with it on Retry', async () => {
    const photo = { data: '/9j/BBBB', width: 64, height: 48 };
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 500 }));
    await session.ask('What is this?', 'app/layout', undefined, photo);
    fetchMock.mockResolvedValueOnce(answer());
    await session.retry('app/layout');
    expect(bodyOf(1)).toMatchObject({ question: 'What is this?', photo: { data: '/9j/BBBB' } });
  });

  it('keeps the signed turn whole, so a field that a newer server adds goes back with it', async () => {
    fetchMock.mockResolvedValueOnce(
      sse([
        ['message', { content: [{ type: 'text', text: 'Hi.' }] }],
        [
          'done',
          {
            turn: {
              question: 'Q?',
              page: 'app/layout',
              locale: 'en',
              v: 2,
              tokens: { input: 1200, output: 80 },
              signature: 'a'.repeat(64),
            },
          },
        ],
      ])
    );
    await session.ask('Q?', 'app/layout');
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('Next?', 'app/layout');
    expect((bodyOf(1).turns as Record<string, unknown>[])[0]).toMatchObject({
      v: 2,
      tokens: { input: 1200, output: 80 },
      signature: 'a'.repeat(64),
    });
  });

  it('restores the page of each question and the change sets that it proposed', () => {
    storage.setItem(
      KEY,
      JSON.stringify({
        sessionId: 'session-0009',
        turns: [
          {
            question: 'Add bins',
            page: 'app/layout',
            locale: 'en',
            signature: 'a'.repeat(64),
            messages: [
              [
                { type: 'text', text: 'Here.' },
                {
                  type: 'tool_use',
                  id: 'toolu_c',
                  name: 'propose_changes',
                  input: { summary: 'Spices', ops: [] },
                },
              ],
              [{ type: 'text', text: 'Added.' }],
            ],
          },
        ],
      })
    );
    const restored = start();
    restored.restore();
    expect(state.exchanges[0]).toMatchObject({ page: 'app/layout', text: 'Added.' });
    expect(state.exchanges[0].steps).toEqual([
      { id: 'toolu_c', kind: 'change', state: 'done', label: 'Spices' },
    ]);
  });

  it('restores the change sets of each change tool, with what the reader decided on each', () => {
    const call = (id: string, name: string, summary: string): unknown => ({
      type: 'tool_use',
      id,
      name,
      input: { summary },
    });
    storage.setItem(
      KEY,
      JSON.stringify({
        sessionId: 'session-0010',
        turns: [
          {
            question: 'Change it',
            page: 'app/designer',
            locale: 'en',
            signature: 'a'.repeat(64),
            messages: [
              [
                call('toolu_l', 'propose_changes', 'Layout'),
                call('toolu_b', 'propose_baseplate_changes', 'Baseplate'),
                call('toolu_d', 'propose_design_changes', 'Design'),
                call('toolu_p', 'propose_cutout_changes', 'Pockets'),
                call('toolu_n', 'propose_design_changes', 'New design'),
                call('toolu_r', 'propose_changes', 'Refused'),
                call('toolu_o', 'propose_changes', 'Opened'),
                { type: 'tool_use', id: 'toolu_x', name: 'read_layout', input: {} },
              ],
              [{ type: 'text', text: 'Done.' }],
            ],
            results: [
              { callId: 'toolu_l', status: 'shared', data: { outcome: 'applied' } },
              { callId: 'toolu_b', status: 'declined' },
              { callId: 'toolu_d', status: 'shared', data: { outcome: 'applied', created: false } },
              { callId: 'toolu_n', status: 'shared', data: { outcome: 'applied', created: true } },
              { callId: 'toolu_r', status: 'shared', data: { outcome: 'refused' } },
              { callId: 'toolu_o', status: 'shared', data: { outcome: 'opened' } },
              { callId: 'toolu_x', status: 'shared', data: { outcome: 'applied' } },
            ],
          },
        ],
      })
    );
    start().restore();
    expect(state.exchanges[0].steps).toEqual([
      { id: 'toolu_l', kind: 'change', state: 'done', label: 'Layout', decided: 'applied' },
      { id: 'toolu_b', kind: 'change', state: 'done', label: 'Baseplate', decided: 'declined' },
      { id: 'toolu_d', kind: 'change', state: 'done', label: 'Design', decided: 'applied' },
      { id: 'toolu_p', kind: 'change', state: 'done', label: 'Pockets' },
      { id: 'toolu_n', kind: 'change', state: 'done', label: 'New design', decided: 'created' },
      { id: 'toolu_r', kind: 'change', state: 'done', label: 'Refused' },
      { id: 'toolu_o', kind: 'change', state: 'done', label: 'Opened' },
    ]);
  });

  it('sends the reason and the note of a thumbs down after the thumb, and not without it', async () => {
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('Q?', '/');
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    const current = state.exchanges[0];
    if (!current) throw new Error('no exchange');
    void session.sendFeedback(current, -1, { reason: 'wrong' });
    void session.sendFeedback(current, 1);
    void session.sendFeedback(current, -1, { reason: 'wrong' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    void session.sendFeedback(current, -1);
    void session.sendFeedback(current, -1, { reason: 'not_asked', note: '  One bin, not two.  ' });
    void session.sendFeedback(current, -1, { note: '   ' });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(bodyOf(3)).toMatchObject({
      op: 'feedback',
      traceId: '00000000-0000-4000-8000-000000000002',
      value: -1,
      reason: 'not_asked',
      note: 'One bin, not two.',
    });
    void session.sendFeedback(current, -1, { note: 'x'.repeat(400) });
    expect((bodyOf(4) as { note: string }).note).toHaveLength(280);
    expect(bodyOf(4)).not.toHaveProperty('reason');
    expect(current.feedback).toBe(-1);
  });

  it('tells whether the server took the feedback', async () => {
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('Q?', '/');
    const current = state.exchanges[0];
    if (!current) throw new Error('no exchange');
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await session.sendFeedback(current, -1)).toBe(true);
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 429 }));
    expect(await session.sendFeedback(current, -1, { reason: 'wrong' })).toBe(false);
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await session.sendFeedback(current, -1, { reason: 'wrong' })).toBe(false);
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await session.sendFeedback(current, -1, { reason: 'wrong' })).toBe(true);
    // Nothing to send is nothing that arrived.
    expect(await session.sendFeedback(current, -1, { note: '  ' })).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  describe('an answer that credits paid for', () => {
    const paidAnswer = (): Response =>
      sse([
        ['start', { traceId: '00000000-0000-4000-8000-000000000002', level: { on: 'deep' } }],
        ['message', { content: [{ type: 'text', text: 'Like this.' }] }],
        [
          'done',
          {
            paid: 2,
            turn: { question: 'Q?', page: '/', locale: 'en', v: 2, signature: 'a'.repeat(64) },
          },
        ],
      ]);
    const credits = (left: number): Response =>
      new Response(JSON.stringify({ credits: left }), { status: 200 });

    it('keeps what a thumbs down gave back, also when that is nothing', async () => {
      for (const back of [2, 0]) {
        fetchMock.mockResolvedValueOnce(paidAnswer());
        await session.ask('Q?', '/');
        const current = state.exchanges.at(-1);
        if (!current) throw new Error('no exchange');
        expect(current.paid).toBe(2);
        fetchMock.mockResolvedValueOnce(credits(back));
        expect(await session.sendFeedback(current, -1)).toBe(true);
        expect(current.creditsBack).toBe(back);
      }
    });

    it('does not tell of the same credits again after another vote', async () => {
      fetchMock.mockResolvedValueOnce(paidAnswer());
      await session.ask('Q?', '/');
      const current = state.exchanges[0];
      if (!current) throw new Error('no exchange');
      fetchMock.mockResolvedValueOnce(credits(2));
      await session.sendFeedback(current, -1);
      expect(current.creditsBack).toBe(2);
      fetchMock.mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })));
      await session.sendFeedback(current, 1);
      const again = session.sendFeedback(current, -1);
      expect(current).not.toHaveProperty('creditsBack');
      await again;
      expect(current).not.toHaveProperty('creditsBack');
    });

    it('tells of no credits when the server names none', async () => {
      fetchMock.mockResolvedValueOnce(paidAnswer());
      await session.ask('Q?', '/');
      const current = state.exchanges[0];
      if (!current) throw new Error('no exchange');
      fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
      expect(await session.sendFeedback(current, -1)).toBe(true);
      expect(current).not.toHaveProperty('creditsBack');
    });

    it('stays one after a reload, and the server never gets that back', async () => {
      fetchMock.mockResolvedValueOnce(paidAnswer());
      await session.ask('Q?', '/');
      session = start();
      session.restore();
      expect(state.exchanges[0]).toMatchObject({ paid: 2, status: 'done' });
      fetchMock.mockResolvedValueOnce(answer());
      await session.ask('And then?', '/');
      const [sent] = (bodyOf(1) as { turns: Record<string, unknown>[] }).turns;
      expect(sent).toMatchObject({ question: 'Q?' });
      expect(sent).not.toHaveProperty('paid');
    });
  });

  it('sends a thumb once for each value', async () => {
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('Q?', '/');
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    const current = state.exchanges[0];
    if (!current) throw new Error('no exchange');
    void session.sendFeedback(current, 1);
    void session.sendFeedback(current, 1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(bodyOf(1)).toMatchObject({
      op: 'feedback',
      traceId: '00000000-0000-4000-8000-000000000002',
      value: 1,
    });
    expect(current.feedback).toBe(1);
  });
});

describe('the chat size', () => {
  const BODY_LIMIT = 512 * 1024;
  const signatureOf = (question: string): string =>
    Buffer.from(question).toString('hex').padEnd(64, '0');
  const sized = (used: number, question = 'Q?', extra: Record<string, unknown> = {}): Response =>
    sse([
      ['message', { content: [{ type: 'text', text: `About ${question}` }] }],
      [
        'done',
        {
          turn: {
            question,
            page: '/',
            locale: 'en',
            tokens: used,
            signature: signatureOf(question),
            ...extra,
          },
          size: { used, budget: 200_000, bodyLimit: BODY_LIMIT },
        },
      ],
    ]);
  // The server signs the kept turns again as a new chain after the summary.
  const resigned = (question: string): string => signatureOf(`kept ${question}`);
  const condensedChat = (kept: string[], used = 40_000): Response =>
    new Response(
      JSON.stringify({
        summary: {
          text: 'The reader has a 412 x 318 mm drawer.',
          tokens: used,
          signature: 'f'.repeat(64),
        },
        turns: kept.map((question) => ({
          question,
          page: '/',
          locale: 'en',
          v: 2,
          signature: resigned(question),
          messages: [[{ type: 'text', text: `About ${question}` }]],
        })),
        size: { used, budget: 200_000, bodyLimit: BODY_LIMIT },
      }),
      { headers: { 'content-type': 'application/json' } }
    );
  async function chat(questions: string[], used = 10_000): Promise<void> {
    for (const question of questions) {
      fetchMock.mockResolvedValueOnce(sized(used, question));
      await session.ask(question, '/');
    }
  }

  it('counts how full the chat is from the size that the server sends, through a reload', async () => {
    expect(state.fill).toBeNull();
    await chat(['A?'], 50_000);
    expect(state.fill).toBe(0.25);
    state = { resting: false, fill: null, compacting: false, earlier: [], exchanges: [] };
    start().restore();
    expect(state.fill).toBe(0.25);
  });

  it('keeps the compact copy that the done event carries, and sends it back', async () => {
    const copy = [[{ type: 'text', text: 'About A?' }]];
    fetchMock.mockResolvedValueOnce(sized(1000, 'A?', { compact: true, messages: copy }));
    await session.ask('A?', '/');
    fetchMock.mockResolvedValueOnce(sized(2000, 'B?'));
    await session.ask('B?', '/');
    expect((bodyOf(1).turns as unknown[])[0]).toMatchObject({ compact: true, messages: copy });
  });

  it('condenses all but the last four turns, and keeps the rest on the device for display', async () => {
    await chat(['A?', 'B?', 'C?', 'D?', 'E?', 'F?']);
    fetchMock.mockResolvedValueOnce(condensedChat(['C?', 'D?', 'E?', 'F?']));
    expect(await session.compact('the drawer')).toBe('done');
    expect(bodyOf(6)).toMatchObject({ op: 'compact', focus: 'the drawer' });
    expect((bodyOf(6).turns as unknown[]).length).toBe(6);
    expect(state.earlier.map((e) => e.question)).toEqual(['A?', 'B?']);
    expect(state.exchanges.map((e) => e.question)).toEqual(['C?', 'D?', 'E?', 'F?']);
    expect(state.fill).toBe(0.2);
    expect(state.compacting).toBe(false);
    // The next question sends the signed summary and the kept turns, never the condensed ones.
    fetchMock.mockResolvedValueOnce(sized(45_000, 'G?'));
    await session.ask('G?', '/');
    expect(bodyOf(7).summary).toEqual({
      text: 'The reader has a 412 x 318 mm drawer.',
      tokens: 40_000,
      signature: 'f'.repeat(64),
    });
    // The kept turns go back as the server signed them again.
    expect((bodyOf(7).turns as { signature: string }[]).map((t) => t.signature)).toEqual(
      ['C?', 'D?', 'E?', 'F?'].map(resigned)
    );
    expect((bodyOf(7).turns as { question: string }[]).map((t) => t.question)).toEqual([
      'C?',
      'D?',
      'E?',
      'F?',
    ]);
    // A reload shows the condensed messages behind the divider again.
    state = { resting: false, fill: null, compacting: false, earlier: [], exchanges: [] };
    start().restore();
    expect(state.earlier.map((e) => [e.question, e.page, e.text])).toEqual([
      ['A?', '/', 'About A?'],
      ['B?', '/', 'About B?'],
    ]);
    expect(state.exchanges.map((e) => e.question)).toEqual(['C?', 'D?', 'E?', 'F?', 'G?']);
  });

  it('condenses by itself past 90% before it sends the next question', async () => {
    await chat(['A?', 'B?', 'C?', 'D?']);
    await chat(['E?'], 181_000);
    fetchMock.mockResolvedValueOnce(condensedChat(['B?', 'C?', 'D?', 'E?']));
    fetchMock.mockResolvedValueOnce(sized(50_000, 'F?'));
    await session.ask('F?', '/');
    expect(bodyOf(5).op).toBe('compact');
    expect(bodyOf(6)).toMatchObject({ op: 'ask', question: 'F?' });
    expect(state.fill).toBe(0.25);
  });

  it('says whether it took the question, and not when Stop ends the compaction before it', async () => {
    await chat(['A?', 'B?', 'C?', 'D?']);
    await chat(['E?'], 181_000);
    let condensed: (response: Response) => void = () => undefined;
    fetchMock.mockImplementationOnce(
      () => new Promise<Response>((resolve) => (condensed = resolve))
    );
    const asked = session.ask('F?', '/');
    await vi.waitFor(() => expect(state.compacting).toBe(true));
    session.stop();
    condensed(condensedChat(['B?', 'C?', 'D?', 'E?']));
    expect(await asked).toBe(false);
    expect(state.exchanges.map((e) => e.question)).not.toContain('F?');
    fetchMock.mockResolvedValueOnce(condensedChat(['B?', 'C?', 'D?', 'E?']));
    fetchMock.mockResolvedValueOnce(sized(50_000, 'G?'));
    expect(await session.ask('G?', '/')).toBe(true);
    expect(await session.ask('  ', '/')).toBe(false);
  });

  it('asks without condensing a short chat that has room, and when condensing fails', async () => {
    await chat(['A?'], 100_000);
    fetchMock.mockResolvedValueOnce(sized(120_000, 'B?'));
    await session.ask('B?', '/');
    expect(bodyOf(1).op).toBe('ask');
    expect(session.canCompact()).toBe(false);
    expect(await session.compact()).toBe('none');
    await chat(['C?', 'D?'], 120_000);
    await chat(['E?'], 190_000);
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 502 }));
    fetchMock.mockResolvedValueOnce(sized(199_000, 'F?'));
    await session.ask('F?', '/');
    expect(bodyOf(6)).toMatchObject({ op: 'ask', question: 'F?' });
    expect(state.earlier).toEqual([]);
  });

  it('condenses a full chat of two huge turns once, and the next question goes on', async () => {
    await chat(['A?']);
    await chat(['B?'], 185_000);
    expect(session.canCompact()).toBe(true);
    fetchMock.mockResolvedValueOnce(condensedChat([], 5_000));
    fetchMock.mockResolvedValueOnce(sized(8_000, 'C?'));
    await session.ask('C?', '/');
    expect([bodyOf(2).op, bodyOf(3).op]).toEqual(['compact', 'ask']);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(state.earlier.map((e) => e.question)).toEqual(['A?', 'B?']);
    expect(state.exchanges.at(-1)).toMatchObject({ question: 'C?', status: 'done' });
  });

  it('condenses a chat of a few long turns sooner for Deep than for Standard', async () => {
    const deep = { level: 'deep', credits: 2 } as const;
    const levelFor = vi.fn((): AskLevel => ({ level: 'standard' }));
    session = start({ levelFor });
    await chat(['A?', 'B?']);
    await chat(['C?'], 140_000);
    await chat(['D?'], 140_000);
    expect(bodyOf(3).op).toBe('ask');
    levelFor.mockReturnValue(deep);
    fetchMock.mockResolvedValueOnce(condensedChat(['D?'], 20_000));
    fetchMock.mockResolvedValueOnce(sized(30_000, 'E?'));
    await session.ask('E?', '/');
    expect(bodyOf(4).op).toBe('compact');
    expect(bodyOf(5)).toMatchObject({ op: 'ask', question: 'E?', ...deep });
  });

  it('ends with the too-long notice, not a loop, when the server still finds the chat too long', async () => {
    await chat(['A?']);
    await chat(['B?'], 185_000);
    fetchMock.mockResolvedValueOnce(condensedChat([], 5_000));
    fetchMock.mockResolvedValue(new Response('{"code":"SIZE_LIMIT"}', { status: 413 }));
    await session.ask('C?', '/');
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(state.exchanges.at(-1)).toMatchObject({ status: 'error', notice: 'tooLong' });
    expect(session.busy()).toBe(false);
  });

  it('condenses and sends the question again once when the server finds the chat too long', async () => {
    await chat(['A?', 'B?', 'C?', 'D?', 'E?']);
    fetchMock.mockResolvedValueOnce(new Response('{"code":"SIZE_LIMIT"}', { status: 413 }));
    fetchMock.mockResolvedValueOnce(condensedChat(['B?', 'C?', 'D?', 'E?']));
    fetchMock.mockResolvedValueOnce(sized(30_000, 'F?'));
    await session.ask('F?', '/');
    expect([bodyOf(5).op, bodyOf(6).op, bodyOf(7).op]).toEqual(['ask', 'compact', 'ask']);
    expect(state.exchanges.at(-1)).toMatchObject({ question: 'F?', status: 'done', notice: null });
  });

  it('sends a passed envelope with the first try only, because condensing moves its head', async () => {
    await chat(['A?', 'B?', 'C?', 'D?', 'E?']);
    fetchMock.mockResolvedValueOnce(pending());
    await session.ask('Show me?', '/');
    await asking();
    fetchMock.mockResolvedValueOnce(new Response('{"code":"SIZE_LIMIT"}', { status: 413 }));
    fetchMock.mockResolvedValueOnce(condensedChat(['B?', 'C?', 'D?', 'E?']));
    fetchMock.mockResolvedValueOnce(sized(30_000, 'F?'));
    await session.ask('F?', '/');
    expect([bodyOf(6).op, bodyOf(7).op, bodyOf(8).op]).toEqual(['ask', 'compact', 'ask']);
    expect(bodyOf(6)).toHaveProperty('passed');
    expect(bodyOf(8)).not.toHaveProperty('passed');
  });

  it('sends the screen of the ask again after a 413, even when the screen changed during the compaction', async () => {
    let shown: OnScreen | undefined;
    session = start({ onScreen: () => shown });
    await chat(['A?', 'B?', 'C?', 'D?', 'E?']);
    shown = 'failedBuild';
    fetchMock.mockResolvedValueOnce(new Response('{"code":"SIZE_LIMIT"}', { status: 413 }));
    fetchMock.mockImplementationOnce(() => {
      shown = 'warnings';
      return Promise.resolve(condensedChat(['B?', 'C?', 'D?', 'E?']));
    });
    fetchMock.mockResolvedValueOnce(sized(30_000, 'F?'));
    await session.ask('F?', 'app/designer');
    expect([bodyOf(5).op, bodyOf(6).op, bodyOf(7).op]).toEqual(['ask', 'compact', 'ask']);
    expect(bodyOf(5)).toMatchObject({ page: 'app/designer', onScreen: 'failedBuild' });
    expect(bodyOf(7)).toMatchObject({ page: 'app/designer', onScreen: 'failedBuild' });
  });

  it('asks one time when the compaction for a too-long chat fails', async () => {
    await chat(['A?', 'B?', 'C?', 'D?', 'E?']);
    fetchMock.mockResolvedValueOnce(new Response('{"code":"SIZE_LIMIT"}', { status: 413 }));
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 502 }));
    await session.ask('F?', '/');
    expect(fetchMock).toHaveBeenCalledTimes(7);
    expect([bodyOf(5).op, bodyOf(6).op]).toEqual(['ask', 'compact']);
    expect(state.exchanges.at(-1)).toMatchObject({ status: 'error', notice: 'tooLong' });
  });

  it('ends a card that waits for an answer before it condenses, which signs the chain again', async () => {
    await chat(['A?', 'B?', 'C?', 'D?', 'E?']);
    fetchMock.mockResolvedValueOnce(pending());
    await session.ask('Show me?', '/');
    await asking();
    expect(session.canCompact()).toBe(true);
    fetchMock.mockResolvedValueOnce(condensedChat(['B?', 'C?', 'D?', 'E?']));
    expect(await session.compact()).toBe('done');
    expect(bodyOf(6).op).toBe('compact');
    expect(state.exchanges.at(-1)).toMatchObject({
      question: 'Show me?',
      status: 'stopped',
      request: null,
    });
  });

  it('cuts the focus to the 200 characters that the server takes', async () => {
    await chat(['A?', 'B?', 'C?', 'D?', 'E?']);
    fetchMock.mockResolvedValueOnce(condensedChat(['B?', 'C?', 'D?', 'E?']));
    await session.compact(`  ${'x'.repeat(300)}`);
    expect(bodyOf(5).focus).toBe('x'.repeat(200));
  });

  it('condenses by itself at 40 turns, as short turns can leave the chat far from full', async () => {
    const questions = Array.from({ length: 40 }, (_, i) => `Q${i}?`);
    await chat(questions.slice(0, 39), 1_000);
    fetchMock.mockResolvedValueOnce(sized(1_000, questions[39]));
    await session.ask(questions[39] ?? '', '/');
    expect(bodyOf(39).op).toBe('ask');
    fetchMock.mockResolvedValueOnce(condensedChat(questions.slice(-4)));
    fetchMock.mockResolvedValueOnce(sized(2_000, 'Next?'));
    await session.ask('Next?', '/');
    expect(bodyOf(40).op).toBe('compact');
    expect(bodyOf(41)).toMatchObject({ op: 'ask', question: 'Next?' });
    expect((bodyOf(41).turns as unknown[]).length).toBe(4);
  });

  it('starts a new chain when the server could not use the earlier messages, and says so', async () => {
    const lost: number[] = [];
    session = start({ dropped: (count) => void lost.push(count) });
    await chat(['A?', 'B?']);
    fetchMock.mockResolvedValueOnce(
      sse([
        ['start', { traceId: '00000000-0000-4000-8000-000000000003', dropped: 2 }],
        ['message', { content: [{ type: 'text', text: 'Fresh.' }] }],
        [
          'done',
          {
            turn: { question: 'C?', page: '/', locale: 'en', v: 2, signature: signatureOf('C?') },
            size: { used: 3_000, budget: 200_000, bodyLimit: BODY_LIMIT },
          },
        ],
      ])
    );
    await session.ask('C?', '/');
    expect(state.exchanges.map((e) => e.question)).toEqual(['C?']);
    expect(state.exchanges[0]).toMatchObject({ notice: 'earlierDropped', status: 'done' });
    expect(state.earlier.map((e) => e.question)).toEqual(['A?', 'B?']);
    expect(lost).toEqual([2]);
    fetchMock.mockResolvedValueOnce(sized(4_000, 'D?'));
    await session.ask('D?', '/');
    expect(
      (bodyOf(3).turns as { question: string; v?: number }[]).map((t) => [t.question, t.v])
    ).toEqual([['C?', 2]]);
  });

  it('keeps a condensed answer after shared data linking only to this site, after a reload', async () => {
    fetchMock.mockResolvedValueOnce(
      sized(1_000, 'A?', { results: [{ callId: 'c', status: 'shared', data: {} }] })
    );
    await session.ask('A?', '/');
    await chat(['B?', 'C?', 'D?', 'E?']);
    fetchMock.mockResolvedValueOnce(
      new Response('{"code":"UNVERIFIED"}', {
        status: 409,
        headers: { 'content-type': 'application/json' },
      })
    );
    await session.compact();
    state = { resting: false, fill: null, compacting: false, earlier: [], exchanges: [] };
    start().restore();
    expect(state.earlier.map((e) => [e.question, e.personal])).toEqual([
      ['A?', true],
      ['B?', true],
      ['C?', true],
      ['D?', true],
      ['E?', true],
    ]);
  });

  it('reports the turns that a compaction could not verify', async () => {
    const lost: number[] = [];
    session = start({ dropped: (count) => void lost.push(count) });
    await chat(['A?', 'B?', 'C?', 'D?', 'E?']);
    const condensed = (await condensedChat(['E?']).json()) as Record<string, unknown>;
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ ...condensed, dropped: 2 }), {
        headers: { 'content-type': 'application/json' },
      })
    );
    expect(await session.compact()).toBe('done');
    expect(lost).toEqual([2]);
  });

  it('starts a new chain when the server cannot verify the chat that it would condense', async () => {
    const lost: number[] = [];
    session = start({ dropped: (count) => void lost.push(count) });
    await chat(['A?', 'B?', 'C?', 'D?', 'E?']);
    fetchMock.mockResolvedValueOnce(
      new Response('{"code":"UNVERIFIED"}', {
        status: 409,
        headers: { 'content-type': 'application/json' },
      })
    );
    expect(await session.compact()).toBe('ended');
    expect(state.exchanges).toEqual([]);
    expect(state.earlier).toHaveLength(5);
    expect(lost).toEqual([5]);
    expect(session.canCompact()).toBe(false);
  });

  it('shows the nearer limit: the body cap when the turns weigh more than their tokens', async () => {
    fetchMock.mockResolvedValueOnce(
      sized(2_000, 'A?', { messages: [[{ type: 'text', text: 'x'.repeat(BODY_LIMIT / 2) }]] })
    );
    await session.ask('A?', '/');
    expect(state.fill).toBeGreaterThan(0.5);
    expect(state.fill).toBeLessThan(0.51);
  });

  it('does not send the question into a new chat that the reader starts while the chat condenses', async () => {
    await chat(['A?', 'B?', 'C?', 'D?']);
    await chat(['E?'], 181_000);
    fetchMock.mockImplementationOnce(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError'))
          );
        })
    );
    const asked = session.ask('F?', '/');
    await vi.waitFor(() => expect(state.compacting).toBe(true));
    session.newChat();
    await asked;
    expect(fetchMock).toHaveBeenCalledTimes(6);
    expect(bodyOf(5).op).toBe('compact');
    expect(state.exchanges).toEqual([]);
  });

  it('shows each exchange once when the server condenses all of a chat that lost a turn', async () => {
    await chat(['A?', 'B?', 'C?', 'D?', 'E?', 'F?']);
    fetchMock.mockResolvedValueOnce(condensedChat([]));
    expect(await session.compact()).toBe('done');
    expect(state.earlier.map((e) => e.question)).toEqual(['A?', 'B?', 'C?', 'D?', 'E?', 'F?']);
    expect(state.exchanges).toEqual([]);
    state = { resting: false, fill: null, compacting: false, earlier: [], exchanges: [] };
    start().restore();
    expect(state.earlier.map((e) => e.question)).toEqual(['A?', 'B?', 'C?', 'D?', 'E?', 'F?']);
    expect(state.exchanges).toEqual([]);
  });

  it('keeps why Ask AI takes no question and until when: all readers wait, or this reader used the day', async () => {
    const back = '2026-12-09T00:00:00.000Z';
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'DAILY_LIMIT', limit: 15, backAt: back }), {
        status: 429,
      })
    );
    await session.ask('One more?', '/');
    expect(state.exchanges[0]?.notice).toBe('dailyLimit');
    expect(state.resting).toBe(true);
    expect(state.rest).toEqual({ own: true, limit: 15, backAt: Date.parse(back) });

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ code: 'RESTING', backAt: back }), { status: 429 })
    );
    await session.ask('And now?', '/');
    expect(state.exchanges[1]?.notice).toBe('resting');
    expect(state.rest).toEqual({ own: false, limit: null, backAt: Date.parse(back) });

    // The cap can stop a turn between its rounds; the stream then says so, with the time.
    fetchMock.mockResolvedValueOnce(
      sse([
        ['start', { traceId: '00000000-0000-4000-8000-000000000009' }],
        ['notice', { code: 'resting', backAt: 'not a time' }],
        ['done', { turn: { question: 'Q?', page: '/', locale: 'en', signature: null } }],
      ])
    );
    state.rest = null;
    await session.ask('Third?', '/');
    expect(state.rest).toEqual({ own: false, limit: null, backAt: null });
  });

  it('says that Ask AI rests when a compaction meets the daily cap', async () => {
    await chat(['A?', 'B?', 'C?', 'D?', 'E?']);
    fetchMock.mockResolvedValueOnce(
      new Response('{"code":"RESTING"}', {
        status: 429,
        headers: { 'content-type': 'application/json' },
      })
    );
    expect(await session.compact()).toBe('ended');
    expect(state.resting).toBe(true);
  });

  it('says that a compaction failed when nothing else tells the reader', async () => {
    await chat(['A?', 'B?', 'C?', 'D?', 'E?']);
    const json = { headers: { 'content-type': 'application/json' } };
    fetchMock.mockResolvedValueOnce(new Response('Gateway timeout', { status: 504 }));
    expect(await session.compact()).toBe('serverFailed');
    fetchMock.mockResolvedValueOnce(new Response('{"summary":"not signed"}', json));
    expect(await session.compact()).toBe('serverFailed');
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    expect(await session.compact('the drawer')).toBe('failed');
    expect(state).toMatchObject({ compacting: false, resting: false, earlier: [] });
    expect(state.exchanges).toHaveLength(5);
    expect(session.canCompact()).toBe(true);
  });

  it.each([
    [502, { code: 'SERVER_ERROR', kind: 'busy' }, 'busy'],
    [502, { code: 'SERVER_ERROR', kind: 'unavailable' }, 'unavailable'],
    [502, { code: 'SERVER_ERROR', kind: 'failed' }, 'serverFailed'],
    [500, { code: 'SERVER_ERROR' }, 'serverFailed'],
    [429, { code: 'RATE_LIMITED' }, 'limited'],
    [503, { code: 'SERVICE_UNAVAILABLE' }, 'unavailable'],
  ])('ends a compaction that the server refuses with %i %o as %s', async (status, body, end) => {
    await chat(['A?', 'B?', 'C?', 'D?', 'E?']);
    fetchMock.mockResolvedValueOnce(Response.json(body, { status }));
    expect(await session.compact()).toBe(end);
  });

  it('ends a compaction with no failure when New chat comes during it', async () => {
    await chat(['A?', 'B?', 'C?', 'D?', 'E?']);
    let answer: (response: Response) => void = () => undefined;
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)));
    const compacting = session.compact();
    await vi.waitFor(() => expect(state.compacting).toBe(true));
    session.newChat();
    answer(new Response('{}', { status: 502 }));
    expect(await compacting).toBe('ended');
    expect(state.exchanges).toEqual([]);
  });

  it('ends a compaction on Stop', async () => {
    await chat(['A?', 'B?', 'C?', 'D?', 'E?']);
    fetchMock.mockImplementationOnce(
      (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(new DOMException('Aborted', 'AbortError'))
          );
        })
    );
    const compacting = session.compact();
    await vi.waitFor(() => expect(state.compacting).toBe(true));
    session.stop();
    expect(await compacting).toBe('ended');
    expect(state).toMatchObject({ compacting: false, earlier: [] });
    expect(session.busy()).toBe(false);
  });

  it('keeps an answer after shared data linking only to this site when the chat starts again, through a reload', async () => {
    fetchMock.mockResolvedValueOnce(
      sized(1_000, 'A?', { results: [{ callId: 'c', status: 'shared', data: {} }] })
    );
    await session.ask('A?', '/');
    fetchMock.mockResolvedValueOnce(
      sse([
        ['start', { traceId: '00000000-0000-4000-8000-000000000004', dropped: 1 }],
        ['message', { content: [{ type: 'text', text: 'Fresh.' }] }],
        [
          'done',
          {
            turn: { question: 'B?', page: '/', locale: 'en', v: 2, signature: signatureOf('B?') },
            size: { used: 2_000, budget: 200_000, bodyLimit: BODY_LIMIT },
          },
        ],
      ])
    );
    await session.ask('B?', '/');
    expect(state.exchanges[0]).toMatchObject({ question: 'B?', personal: true });
    fetchMock.mockResolvedValueOnce(sized(3_000, 'C?'));
    await session.ask('C?', '/');
    // The flag stays on the device.
    expect((bodyOf(2).turns as Record<string, unknown>[])[0]).not.toHaveProperty('personal');
    state = { resting: false, fill: null, compacting: false, earlier: [], exchanges: [] };
    start().restore();
    expect(state.exchanges.map((e) => [e.question, e.personal])).toEqual([
      ['B?', true],
      ['C?', true],
    ]);
  });

  it('condenses before the next question when a turn stopped at the size budget', async () => {
    await chat(['A?', 'B?', 'C?', 'D?', 'E?']);
    fetchMock.mockResolvedValueOnce(
      sse([
        ['message', { content: [{ type: 'tool_use', id: 't', name: 'read_page', input: {} }] }],
        ['notice', { code: 'tooLong' }],
        [
          'done',
          {
            turn: { question: 'F?', page: '/', locale: 'en', signature: null },
            size: { used: 10_000, budget: 200_000, bodyLimit: BODY_LIMIT },
          },
        ],
      ])
    );
    await session.ask('F?', '/');
    expect(state.exchanges.at(-1)?.notice).toBe('tooLong');
    expect(state.fill).toBeGreaterThanOrEqual(1);
    fetchMock.mockResolvedValueOnce(condensedChat(['B?', 'C?', 'D?', 'E?']));
    fetchMock.mockResolvedValueOnce(sized(20_000, 'F?'));
    await session.retry('/');
    expect([bodyOf(6).op, bodyOf(7).op]).toEqual(['compact', 'ask']);
  });

  it('starts a new chat with no fill and nothing condensed', async () => {
    await chat(['A?', 'B?', 'C?', 'D?', 'E?']);
    fetchMock.mockResolvedValueOnce(condensedChat(['B?', 'C?', 'D?', 'E?']));
    await session.compact();
    session.newChat();
    expect(state).toMatchObject({ fill: null, earlier: [], exchanges: [] });
    expect(JSON.parse(storage.getItem(KEY) ?? '{}')).toEqual({
      sessionId: 'session-0001',
      turns: [],
    });
  });
});

describe('the app door', () => {
  const change = { type: 'tool_use', id: 'toolu_c', name: 'propose_changes', input: {} };
  const proposal = (): Response =>
    sse([
      ['message', { content: [change] }],
      ['step', { id: 'toolu_c', kind: 'change', state: 'waiting', label: 'Preparing', key: 'k' }],
      ['pending', { calls: [{ id: 'toolu_c', name: 'propose_changes', input: {} }], pending: {} }],
    ]);
  const preview = (extra: Partial<PreparedCall> = {}): PreparedCall[] => [
    {
      id: 'toolu_c',
      kind: 'change',
      title: 'Add a bin',
      preview: null,
      data: { set: 1 },
      unavailable: false,
      ...extra,
    },
  ];

  it('gives the ticket of a waiting turn to the call that reads its photo, and to no other call', async () => {
    const seen: BrowserCall[] = [];
    prepareCalls = (calls) => {
      seen.push(...calls);
      return Promise.resolve([]);
    };
    session = start({ door: 'app' });
    const ticket = { turn: 'turn-1', signature: 'abc' };
    fetchMock.mockResolvedValueOnce(
      sse([
        [
          'pending',
          {
            calls: [
              { id: 'toolu_p', name: 'read_photo_outlines', input: {} },
              { id: 'toolu_l', name: 'read_my_layout', input: {} },
            ],
            pending: {},
            photoTrace: ticket,
          },
        ],
      ])
    );
    await session.ask('What is this tool?', 'app/layout');
    await vi.waitFor(() => expect(seen).toHaveLength(2));
    expect(seen).toEqual([
      { id: 'toolu_p', name: 'read_photo_outlines', input: {}, ticket },
      { id: 'toolu_l', name: 'read_my_layout', input: {} },
    ]);
  });

  it('answers at once for a call that this version of the app does not know', async () => {
    prepareCalls = () =>
      Promise.resolve([
        { id: 'toolu_c', title: '', preview: null, data: null, unavailable: true, outdated: true },
      ]);
    session = start({ door: 'app' });
    fetchMock.mockResolvedValueOnce(
      sse([
        ['message', { content: [change] }],
        ['pending', { calls: [{ id: 'toolu_c', name: 'manage_item', input: {} }], pending: {} }],
      ])
    );
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('Start a layout', 'app/layout');
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(bodyOf(1).results).toEqual([{ callId: 'toolu_c', status: 'outdated' }]);
  });

  it('reports an Apply that threw, and tells it apart from data that it could not read', async () => {
    const broke = new Error('No room');
    const applyFailed = vi.fn();
    prepareCalls = () => Promise.resolve(preview());
    session = start({ door: 'app', apply: () => Promise.reject(broke), applyFailed });
    fetchMock.mockResolvedValueOnce(
      sse([
        ['message', { content: [change] }],
        [
          'pending',
          { calls: [{ id: 'toolu_c', name: 'propose_changes', input: {} }], pending: {} },
        ],
      ])
    );
    await session.ask('Add a bin', 'app/layout');
    await asking();
    fetchMock.mockResolvedValueOnce(answer());
    const first = state.exchanges[0];
    if (first) await session.answerRequest(first, { changes: true });
    expect(bodyOf(1).results).toEqual([{ callId: 'toolu_c', status: 'failed' }]);
    expect(applyFailed).toHaveBeenCalledExactlyOnceWith(broke);
  });

  describe('the explanation of a /check that offers a fix', () => {
    const check: AskCommand = {
      name: 'check',
      mode: 'layout',
      findings: [{ code: 'binsOverlap', severity: 'problem', count: 2 }],
    };
    const fix = (name = 'propose_changes', text = 'Two bins overlap.'): Response =>
      sse([
        ['text', { text }],
        [
          'message',
          {
            content: [
              { type: 'text', text },
              { type: 'tool_use', id: 'toolu_c', name, input: {} },
            ],
          },
        ],
        ['pending', { calls: [{ id: 'toolu_c', name, input: {} }], pending: { n: 1 } }],
      ]);
    const card = (extra: Partial<PreparedCall> = {}): void => {
      prepareCalls = (calls) =>
        Promise.resolve(
          calls.map(({ id }) => ({
            id,
            title: 'Move a bin',
            kind: 'change' as const,
            preview: null,
            data: {},
            unavailable: false,
            ...extra,
          }))
        );
    };

    it('stays with the answer after the card, and through a reload', async () => {
      card();
      fetchMock.mockResolvedValueOnce(fix());
      void session.ask('/check', 'app/layout', check);
      await asking();
      expect(state.exchanges[0]).toMatchObject({ lead: 'Two bins overlap.', text: '' });
      const turn = { question: '/check', page: 'app/layout', command: check, signature: 'a' };
      fetchMock.mockResolvedValueOnce(
        sse([
          ['message', { content: [{ type: 'text', text: 'Moved it.' }] }],
          ['done', { turn }],
        ])
      );
      await session.answerRequest(state.exchanges[0], {});
      const settled = { lead: 'Two bins overlap.', text: 'Moved it.', request: null };
      expect(state.exchanges[0]).toMatchObject(settled);
      state.exchanges = [];
      session.restore();
      expect(state.exchanges).toMatchObject([settled]);
    });

    it('keeps an explanation that the model wrote after the call in the same message', async () => {
      card();
      const change = { type: 'tool_use', id: 'toolu_c', name: 'propose_changes', input: {} };
      const content = [change, { type: 'text', text: 'Two bins overlap.' }];
      fetchMock.mockResolvedValueOnce(
        sse([
          ['message', { content }],
          ['pending', { calls: [change], pending: { n: 1 } }],
        ])
      );
      void session.ask('/check', 'app/layout', check);
      await asking();
      expect(state.exchanges[0]).toMatchObject({ lead: 'Two bins overlap.', text: '' });
    });

    it('is the text of the first call, not of a call that the model sends again', async () => {
      card({ unavailable: true });
      fetchMock.mockResolvedValueOnce(fix());
      void session.ask('/check', 'app/layout', check);
      await asking();
      card();
      fetchMock.mockResolvedValueOnce(fix('propose_changes', 'Trying again.'));
      void session.answerRequest(state.exchanges[0], {});
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      await asking();
      expect(state.exchanges[0].lead).toBe('Two bins overlap.');
    });

    it('shows with a change of /check only, not with a read or another question', async () => {
      card({ kind: undefined });
      fetchMock.mockResolvedValueOnce(fix('read_my_layout'));
      void session.ask('/check', 'app/layout', check);
      await asking();
      expect(state.exchanges[0].lead).toBeUndefined();
      card();
      fetchMock.mockResolvedValueOnce(fix());
      void session.ask('Move it.', 'app/layout');
      await asking();
      expect(state.exchanges.at(-1)?.lead).toBeUndefined();
    });
  });

  it('takes a separate yes for the reads of a request that also proposes changes', async () => {
    const read = { type: 'tool_use', id: 'toolu_r', name: 'read_my_layout', input: {} };
    const apply = vi.fn(() => Promise.resolve({ outcome: 'applied', added: {} }));
    prepareCalls = () =>
      Promise.resolve([
        {
          id: 'toolu_r',
          title: 'Your layout',
          preview: 'Layout',
          data: { layout: 'private' },
          unavailable: false,
        },
        ...preview(),
      ]);
    session = start({ door: 'app', apply });
    const mixed = (): Response =>
      sse([
        ['message', { content: [read, change] }],
        [
          'pending',
          {
            calls: [
              { id: 'toolu_r', name: 'read_my_layout', input: {} },
              { id: 'toolu_c', name: 'propose_changes', input: {} },
            ],
            pending: {},
          },
        ],
      ]);

    // Apply alone applies the change and shares nothing.
    fetchMock.mockResolvedValueOnce(mixed());
    await session.ask('Add a bin', 'app/layout');
    await asking();
    fetchMock.mockResolvedValueOnce(answer());
    const first = state.exchanges[0];
    if (first) await session.answerRequest(first, { changes: true });
    expect(apply).toHaveBeenCalledOnce();
    expect(bodyOf(1).results).toEqual([
      { callId: 'toolu_r', status: 'declined' },
      { callId: 'toolu_c', status: 'shared', data: { outcome: 'applied', added: {} } },
    ]);

    // Allow shares the read only when the reader says so for the reads.
    fetchMock.mockResolvedValueOnce(mixed());
    await session.ask('Add another', 'app/layout');
    await asking();
    fetchMock.mockResolvedValueOnce(answer());
    const second = state.exchanges[1];
    if (second) await session.answerRequest(second, { reads: true, changes: false });
    expect(bodyOf(3).results).toEqual([
      { callId: 'toolu_r', status: 'shared', data: { layout: 'private' } },
      { callId: 'toolu_c', status: 'declined' },
    ]);
    expect(apply).toHaveBeenCalledOnce();
  });

  it('names its door, keeps the step key, and sends what Apply returns', async () => {
    const apply = vi.fn((call: PreparedCall) =>
      Promise.resolve({ outcome: 'applied', added: {}, from: call.data })
    );
    prepareCalls = () => Promise.resolve(preview());
    session = start({ door: 'app', apply });
    fetchMock.mockResolvedValueOnce(proposal());
    await session.ask('Add a bin', 'app/layout');
    await asking();
    expect(bodyOf(0)).toMatchObject({ op: 'ask', door: 'app', page: 'app/layout' });
    expect(state.exchanges[0]?.steps[0]).toMatchObject({ kind: 'change', key: 'k' });
    fetchMock.mockResolvedValueOnce(answer());
    const current = state.exchanges[0];
    if (current) await session.answerRequest(current, { changes: true });
    expect(apply).toHaveBeenCalledOnce();
    expect(bodyOf(1)).toMatchObject({
      op: 'resume',
      door: 'app',
      results: [
        { callId: 'toolu_c', status: 'shared', data: { outcome: 'applied', from: { set: 1 } } },
      ],
    });
  });

  it('marks the change that Apply runs the second way, and declines nothing', async () => {
    const apply = vi.fn((call: PreparedCall) =>
      Promise.resolve({ outcome: 'applied', alternative: call.alternative ?? false })
    );
    prepareCalls = () => Promise.resolve(preview());
    session = start({ door: 'app', apply });
    fetchMock.mockResolvedValueOnce(proposal());
    await session.ask('Add a bin', 'app/layout');
    await asking();
    fetchMock.mockResolvedValueOnce(answer());
    const current = state.exchanges[0];
    if (current) await session.answerRequest(current, { changes: 'alternative' });
    expect(apply).toHaveBeenCalledOnce();
    expect(bodyOf(1).results).toEqual([
      { callId: 'toolu_c', status: 'shared', data: { outcome: 'applied', alternative: true } },
    ]);
  });

  it('gives Apply a signal that Stop aborts, so a wait for its data ends', async () => {
    let signal: AbortSignal | undefined;
    const apply = vi.fn(
      (_call: PreparedCall, given: AbortSignal) =>
        new Promise((resolve) => {
          signal = given;
          given.addEventListener('abort', () => resolve({ outcome: 'applied', added: {} }));
        })
    );
    prepareCalls = () => Promise.resolve(preview());
    session = start({ door: 'app', apply });
    fetchMock.mockResolvedValueOnce(proposal());
    await session.ask('Add a bin', 'app/layout');
    await asking();
    const current = state.exchanges[0];
    const answered = current ? session.answerRequest(current, { changes: true }) : undefined;
    await vi.waitFor(() => expect(signal).toBeDefined());
    expect(signal?.aborted).toBe(false);
    // The panel shows Stop while the answer runs in the browser.
    expect(state.exchanges[0] && isWorking(state.exchanges[0])).toBe(true);
    session.stop();
    await answered;
    expect(signal?.aborted).toBe(true);
    // The change applied, so the stopped answer keeps its result for Retry.
    expect(state.exchanges[0]?.notice).toBe('appliedRetry');
  });

  describe('a change that applied before its answer failed', () => {
    const applied = { outcome: 'applied', added: {} };

    async function applyThenFail(status: number): Promise<ReturnType<typeof vi.fn>> {
      const apply = vi.fn(() => Promise.resolve(applied));
      prepareCalls = () => Promise.resolve(preview());
      session = start({ door: 'app', apply });
      fetchMock.mockResolvedValueOnce(proposal());
      await session.ask('Add a bin', 'app/layout');
      await asking();
      fetchMock.mockResolvedValueOnce(new Response('{}', { status }));
      const current = state.exchanges[0];
      if (current) await session.answerRequest(current, { changes: true });
      return apply;
    }

    it('says that the changes applied, and Retry gets only the answer', async () => {
      const apply = await applyThenFail(503);
      expect(state.exchanges[0]).toMatchObject({
        status: 'error',
        applied: true,
        notice: 'appliedRetry',
      });
      fetchMock.mockResolvedValueOnce(answer());
      await session.retry('app/layout');
      // The same envelope and results go again: the question is not asked again.
      expect(bodyOf(2)).toMatchObject({
        op: 'resume',
        pending: {},
        results: [{ callId: 'toolu_c', status: 'shared', data: applied }],
      });
      expect(apply).toHaveBeenCalledOnce();
      expect(state.exchanges).toHaveLength(1);
      expect(state.exchanges[0]).toMatchObject({ status: 'done', notice: null });
    });

    it('gives up the saved envelope before it condenses: the changes stay, with Undo', async () => {
      storage.setItem(
        KEY,
        JSON.stringify({
          sessionId: 'kept-0001',
          turns: ['A?', 'B?', 'C?', 'D?', 'E?'].map((question) => ({
            question,
            page: '/',
            locale: 'en',
            signature: question.charCodeAt(0).toString(16).repeat(32),
            messages: [[{ type: 'text', text: 'Yes.' }]],
          })),
        })
      );
      await applyThenFail(503);
      expect(state.exchanges.at(-1)).toMatchObject({ notice: 'appliedRetry' });
      fetchMock.mockResolvedValueOnce(new Response('{}', { status: 502 }));
      expect(await session.compact()).toBe('serverFailed');
      expect(bodyOf(2).op).toBe('compact');
      expect(state.exchanges.at(-1)).toMatchObject({ applied: true, notice: 'appliedNoAnswer' });
      await session.retry('app/layout');
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('never asks the question again once the answer cannot come back', async () => {
      const apply = await applyThenFail(410);
      expect(state.exchanges[0]).toMatchObject({ applied: true, notice: 'appliedNoAnswer' });
      await session.retry('app/layout');
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(apply).toHaveBeenCalledOnce();
    });
  });

  describe('an allowance that runs out while the turn goes on', () => {
    const BACK = '2027-01-10T14:00:00.000Z';
    const used = (): Response =>
      Response.json(
        { code: 'ALLOWANCE_USED', backAt: BACK, supporter: { until: BACK } },
        { status: 429 }
      );

    async function stopTurn(extra: Partial<SessionHost> = {}): Promise<Exchange | undefined> {
      session = start({ door: 'app', ...extra });
      fetchMock.mockResolvedValueOnce(extra.apply ? proposal() : pending());
      await session.ask('What is wrong?', 'app/layout');
      await asking();
      fetchMock.mockResolvedValueOnce(used());
      const current = state.exchanges[0];
      if (current) await session.answerRequest(current, { reads: true, changes: true });
      return state.exchanges[0];
    }

    it('keeps the steps on screen, says when more comes, and rests no panel', async () => {
      const said = vi.fn();
      const stopped = await stopTurn({ said });
      expect(stopped).toMatchObject({
        status: 'error',
        notice: 'allowanceUsed',
        moreAt: Date.parse(BACK),
        steps: [{ id: 'toolu_r', state: 'done' }],
      });
      expect(state.resting).toBe(false);
      expect(said).toHaveBeenLastCalledWith(
        expect.objectContaining({ code: 'ALLOWANCE_USED', supporter: { until: BACK } })
      );
    });

    it('goes on from there on Retry, and does not ask the question again', async () => {
      await stopTurn();
      fetchMock.mockResolvedValueOnce(answer());
      await session.retry('app/layout');
      expect(bodyOf(2)).toMatchObject({ op: 'resume', pending: { n: 1 } });
      expect(state.exchanges).toHaveLength(1);
      expect(state.exchanges[0]).toMatchObject({ status: 'done', notice: null });
      expect(state.exchanges[0]?.moreAt).toBeUndefined();
    });

    it('says the same after a change applied, and Retry applies nothing again', async () => {
      const apply = vi.fn(() => Promise.resolve({ outcome: 'applied', added: {} }));
      prepareCalls = () => Promise.resolve(preview());
      expect(await stopTurn({ apply })).toMatchObject({ applied: true, notice: 'allowanceUsed' });
      fetchMock.mockResolvedValueOnce(answer());
      await session.retry('app/layout');
      expect(bodyOf(2).op).toBe('resume');
      expect(apply).toHaveBeenCalledOnce();
    });

    describe('for a member or a gift, which gets no more', () => {
      const over = (): Response =>
        Response.json({ code: 'ALLOWANCE_USED', supporter: null }, { status: 429 });
      async function endTurn(extra: Partial<SessionHost> = {}): Promise<Exchange | undefined> {
        await stopTurn(extra);
        fetchMock.mockResolvedValueOnce(over());
        await session.retry('app/layout');
        return state.exchanges[0];
      }

      it('says that it is used up, and asks the question fresh on Retry, so a free one can pay', async () => {
        expect(await endTurn()).toMatchObject({ status: 'error', notice: 'allowanceOver' });
        expect(state.exchanges[0]?.moreAt).toBeUndefined();
        fetchMock.mockResolvedValueOnce(answer());
        await session.retry('app/layout');
        expect(bodyOf(3)).toMatchObject({ op: 'ask', question: 'What is wrong?' });
        expect(state.exchanges).toHaveLength(1);
        expect(state.exchanges[0]).toMatchObject({ status: 'done', notice: null });
      });

      it('never asks again a question whose change applied', async () => {
        const apply = vi.fn(() => Promise.resolve({ outcome: 'applied', added: {} }));
        prepareCalls = () => Promise.resolve(preview());
        expect(await endTurn({ apply })).toMatchObject({
          applied: true,
          notice: 'appliedNoAnswer',
        });
        await session.retry('app/layout');
        expect(fetchMock).toHaveBeenCalledTimes(3);
        expect(apply).toHaveBeenCalledOnce();
      });
    });

    it('asks the question again once the turn waited too long', async () => {
      await stopTurn();
      fetchMock.mockResolvedValueOnce(new Response('{}', { status: 410 }));
      await session.retry('app/layout');
      expect(state.exchanges[0]).toMatchObject({ applied: false, notice: 'expired' });
      fetchMock.mockResolvedValueOnce(answer());
      await session.retry('app/layout');
      expect(bodyOf(3).op).toBe('ask');
    });
  });

  it.each(['sent', 'unconfirmed'])(
    'gets only the answer on Retry after a report that is %s, and writes no second one',
    async (outcome) => {
      const apply = vi.fn(() => Promise.resolve({ outcome }));
      prepareCalls = () => Promise.resolve(preview());
      session = start({ door: 'app', apply });
      fetchMock.mockResolvedValueOnce(proposal());
      await session.ask('Tell them that it froze', 'app/layout');
      await asking();
      fetchMock.mockResolvedValueOnce(new Response('{}', { status: 503 }));
      const current = state.exchanges[0];
      if (current) await session.answerRequest(current, { changes: true });
      expect(state.exchanges[0]).toMatchObject({ reported: true, notice: 'appliedRetry' });
      expect(state.exchanges[0]?.appliedHere).toBeUndefined();
      fetchMock.mockResolvedValueOnce(answer());
      await session.retry('app/layout');
      expect(bodyOf(2)).toMatchObject({ op: 'resume', results: [{ data: { outcome } }] });
      expect(apply).toHaveBeenCalledOnce();
    }
  );

  it('keeps a restored turn that applied changes from asking its question again', async () => {
    const turn = (question: string, data: unknown) => ({
      question,
      page: 'app/layout',
      locale: 'en',
      signature: 'd'.repeat(64),
      messages: [[{ type: 'text', text: 'Done.' }]],
      results: [{ callId: 'toolu_c', status: 'shared', data }],
    });
    storage.setItem(
      KEY,
      JSON.stringify({
        sessionId: 'kept-0002',
        turns: [
          turn('Add a bin', { outcome: 'applied', added: {} }),
          turn('Add another', { outcome: 'refused', change: 1, reason: 'No room.' }),
        ],
      })
    );
    session = start({ door: 'app' });
    session.restore();
    expect(state.exchanges.map((e) => e.applied)).toEqual([true, false]);
    state.exchanges.pop();
    await session.retry('app/layout');
    expect(fetchMock).not.toHaveBeenCalled();
    expect(state.exchanges).toHaveLength(1);
  });

  it('counts changes that the docs opened in the app as applied, live and restored', async () => {
    const apply = vi.fn(() => Promise.resolve({ outcome: 'opened' }));
    prepareCalls = () => Promise.resolve(preview());
    session = start({ apply });
    fetchMock.mockResolvedValueOnce(proposal());
    await session.ask('Add a bin', '/docs/');
    await asking();
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 503 }));
    const current = state.exchanges[0];
    if (current) await session.answerRequest(current, { changes: true });
    expect(state.exchanges[0]).toMatchObject({ applied: true, notice: 'appliedRetry' });

    session.newChat();
    storage.setItem(
      KEY,
      JSON.stringify({
        sessionId: 'kept-0003',
        turns: [
          {
            question: 'Add a bin',
            page: '/docs/',
            locale: 'en',
            signature: 'e'.repeat(64),
            messages: [[{ type: 'text', text: 'Open them in the app.' }]],
            results: [{ callId: 'toolu_c', status: 'shared', data: { outcome: 'opened' } }],
          },
        ],
      })
    );
    session = start({ apply });
    session.restore();
    expect(state.exchanges[0]?.applied).toBe(true);
  });

  it('sends a decline without applying, with the host label for a change', async () => {
    const apply = vi.fn(() => Promise.resolve({}));
    const answered = vi.fn();
    prepareCalls = () => Promise.resolve(preview());
    session = start({ door: 'app', apply, answered });
    fetchMock.mockResolvedValueOnce(proposal());
    await session.ask('Add a bin', 'app/layout');
    await asking();
    fetchMock.mockResolvedValueOnce(answer());
    const current = state.exchanges[0];
    if (current) await session.answerRequest(current, { changes: false });
    expect(apply).not.toHaveBeenCalled();
    expect(bodyOf(1).results).toEqual([{ callId: 'toolu_c', status: 'declined' }]);
    expect(state.exchanges[0]?.steps[0]).toMatchObject({ state: 'done', label: 'Not applied' });
    expect(answered).toHaveBeenCalledExactlyOnceWith(
      [expect.objectContaining({ id: 'toolu_c' })],
      [{ callId: 'toolu_c', status: 'declined' }]
    );
    // The step's translation key would still read as "Preparing changes".
    expect(state.exchanges[0]?.steps[0]).not.toHaveProperty('key');
    expect(state.exchanges[0]?.steps[0]).not.toHaveProperty('vars');
  });

  it('sends its door with a thumb too, so the app door switch covers feedback', async () => {
    session = start({ door: 'app' });
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('Q?', 'app/layout');
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const current = state.exchanges[0];
    if (current) void session.sendFeedback(current, 1);
    expect(bodyOf(1)).toMatchObject({ op: 'feedback', door: 'app', value: 1 });
  });

  it('keeps an answer that arrives while the asking stream is still open, and sends it after', async () => {
    prepareCalls = () =>
      Promise.resolve([
        {
          id: 'toolu_r',
          title: 'Your layout',
          preview: 'Desk',
          data: { n: 1 },
          unavailable: false,
        },
      ]);
    session = start({ door: 'app' });
    const encoder = new TextEncoder();
    let close: () => void = () => undefined;
    fetchMock.mockImplementationOnce(() => {
      const body = new ReadableStream<Uint8Array>({
        start(stream) {
          stream.enqueue(
            encoder.encode(
              `event: message\ndata: ${JSON.stringify({ content: [call] })}\n\n` +
                `event: pending\ndata: ${JSON.stringify({ calls: [{ id: 'toolu_r', name: 'read_my_layout', input: {} }], pending: {} })}\n\n`
            )
          );
          close = () => stream.close();
        },
      });
      return Promise.resolve(new Response(body));
    });
    fetchMock.mockResolvedValueOnce(answer());
    const asked = session.ask('Mine?', 'app/layout');
    await asking();
    const current = state.exchanges[0];
    if (current) void session.answerRequest(current, { reads: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    close();
    await asked;
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(bodyOf(1)).toMatchObject({
      op: 'resume',
      results: [{ callId: 'toolu_r', status: 'shared', data: { n: 1 } }],
    });
  });

  it('takes no answer for a request whose stream the reader stopped', async () => {
    prepareCalls = () =>
      Promise.resolve([
        {
          id: 'toolu_r',
          title: 'Your layout',
          preview: 'Desk',
          data: { n: 1 },
          unavailable: false,
        },
      ]);
    session = start({ door: 'app' });
    const encoder = new TextEncoder();
    fetchMock.mockImplementationOnce((_url, init) => {
      const body = new ReadableStream<Uint8Array>({
        start(stream) {
          stream.enqueue(
            encoder.encode(
              `event: message\ndata: ${JSON.stringify({ content: [call] })}\n\n` +
                `event: pending\ndata: ${JSON.stringify({ calls: [{ id: 'toolu_r', name: 'read_my_layout', input: {} }], pending: {} })}\n\n`
            )
          );
          init?.signal?.addEventListener('abort', () =>
            stream.error(new DOMException('Stopped', 'AbortError'))
          );
        },
      });
      return Promise.resolve(new Response(body));
    });
    const asked = session.ask('Mine?', 'app/layout');
    await asking();
    const current = state.exchanges[0];
    if (current) void session.answerRequest(current, { reads: true });
    session.stop();
    await asked;
    if (current) await session.answerRequest(current, { reads: true });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(state.exchanges[0]).toMatchObject({ status: 'stopped', request: null });
  });

  it('ends a read that runs for minutes on Stop, on a new question and on New chat', async () => {
    const signals: AbortSignal[] = [];
    // The cause search answers only when its builds end.
    prepareCalls = (_calls, signal) => {
      if (signal) signals.push(signal);
      return new Promise(() => undefined);
    };
    session = start({ door: 'app' });
    const search = { type: 'tool_use', id: 'toolu_f', name: 'find_build_cause', input: {} };
    const pending = (n: number): Response =>
      sse([
        ['message', { content: [search] }],
        ['step', { id: 'toolu_f', kind: 'yours', state: 'waiting', label: 'Finding' }],
        [
          'pending',
          { calls: [{ id: 'toolu_f', name: 'find_build_cause', input: {} }], pending: { n } },
        ],
      ]);
    const searching = async (count: number): Promise<Exchange> => {
      await vi.waitFor(() => expect(signals).toHaveLength(count));
      const last = state.exchanges.at(-1);
      if (last === undefined) throw new Error('no exchange');
      // Stop shows while the read prepares, as it does while an answer streams.
      expect(isWorking(last)).toBe(true);
      expect(signals.at(-1)?.aborted).toBe(false);
      return last;
    };

    fetchMock.mockResolvedValueOnce(pending(1));
    await session.ask('Why does it fail?', 'app/designer');
    const first = await searching(1);
    session.stop();
    expect(signals[0]?.aborted).toBe(true);
    expect(first).toMatchObject({ status: 'stopped', request: null });
    expect(first.steps[0]?.state).toBe('error');
    expect(isWorking(first)).toBe(false);

    fetchMock.mockResolvedValueOnce(pending(2));
    await session.ask('And now?', 'app/designer');
    // The stopped turn closes too, so an Apply from earlier in it stays in the chat.
    expect(bodyOf(1).passed).toEqual({ n: 1 });
    const second = await searching(2);
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('Never mind.', 'app/designer');
    expect(signals[1]?.aborted).toBe(true);
    expect(second).toMatchObject({ status: 'stopped', request: null });
    // The server closes the turn of the search, with its call skipped.
    expect(bodyOf(2).passed).toEqual({ n: 2 });

    fetchMock.mockResolvedValueOnce(pending(3));
    await session.ask('Once more?', 'app/designer');
    await searching(3);
    session.newChat();
    expect(signals[2]?.aborted).toBe(true);
    // A turn of the chat that New chat left does not close in the new one.
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('Hello', 'app/designer');
    expect(bodyOf(4).passed).toBeUndefined();
  });

  it('does not resume on its own after Stop', async () => {
    prepareCalls = () => Promise.resolve(preview({ settled: { outcome: 'refused', change: 1 } }));
    session = start({ door: 'app' });
    const encoder = new TextEncoder();
    // The stream stays open after pending, as a slow server's would, until the abort.
    fetchMock.mockImplementationOnce((_url, init) => {
      const body = new ReadableStream<Uint8Array>({
        start(stream) {
          stream.enqueue(
            encoder.encode(
              `event: message\ndata: ${JSON.stringify({ content: [change] })}\n\n` +
                `event: pending\ndata: ${JSON.stringify({ calls: [{ id: 'toolu_c', name: 'propose_changes', input: {} }], pending: {} })}\n\n`
            )
          );
          init?.signal?.addEventListener('abort', () =>
            stream.error(new DOMException('Stopped', 'AbortError'))
          );
        },
      });
      return Promise.resolve(new Response(body));
    });
    const asked = session.ask('Add a bin', 'app/layout');
    await vi.waitFor(() => expect(state.exchanges[0]?.request?.state).toBe('asking'));
    session.stop();
    await asked;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('drops a preparation that ends after New chat, and resumes nothing', async () => {
    let finish: (calls: PreparedCall[]) => void = () => undefined;
    prepareCalls = () => new Promise((resolve) => (finish = resolve));
    session = start({ door: 'app' });
    fetchMock.mockResolvedValueOnce(proposal());
    await session.ask('Add a bin', 'app/layout');
    session.newChat();
    finish(preview({ settled: { outcome: 'refused', change: 1 } }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(state.exchanges).toEqual([]);
  });

  it('sends a change that the app refused at once, without a question to the reader', async () => {
    prepareCalls = () => Promise.resolve(preview({ settled: { outcome: 'refused', change: 1 } }));
    session = start({ door: 'app' });
    fetchMock.mockResolvedValueOnce(proposal());
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('Add a bin', 'app/layout');
    await vi.waitFor(() => expect(state.exchanges[0]?.status).toBe('done'));
    expect(bodyOf(1)).toMatchObject({
      op: 'resume',
      results: [{ callId: 'toolu_c', status: 'shared', data: { outcome: 'refused' } }],
    });
  });

  it('leaves the door out of a docs request', async () => {
    fetchMock.mockResolvedValueOnce(answer());
    await session.ask('Q?', '/');
    expect(bodyOf(0)).not.toHaveProperty('door');
  });
});
