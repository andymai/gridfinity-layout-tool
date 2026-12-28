// @vitest-environment jsdom
import { createApp } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  answerRequest,
  ask,
  askAi,
  canCompact,
  compact,
  compactErrorText,
  newChat,
  noticeText,
  useAskAiHost,
} from './useAskAi';
import { allowReadsForChat, readsAllowedForChat } from './readsConsent';

vi.mock('./reads', () => ({
  prepareReads: (calls: readonly { id: string }[]) =>
    Promise.resolve(
      calls.map((call) => ({
        id: call.id,
        title: 'Your layout “Desk”',
        preview: 'Layout "Desk".',
        data: { layout: null },
        unavailable: false,
      }))
    ),
}));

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
const answer = (results: unknown): Response =>
  sse([
    ['message', { content: [{ type: 'text', text: 'Your Desk layout.' }] }],
    [
      'done',
      {
        turn: { question: 'Q?', page: '/', locale: 'en', results, signature: 'a'.repeat(64) },
      },
    ],
  ]);

const fetchMock = vi.fn<typeof fetch>();
const bodyOf = (n: number): Record<string, unknown> =>
  JSON.parse(fetchMock.mock.calls[n]?.[1]?.body as string) as Record<string, unknown>;

async function settled(): Promise<void> {
  await vi.waitFor(() => expect(askAi.exchanges.at(-1)?.request?.state).toBe('asking'));
}

describe('reads of the reader data', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    sessionStorage.clear();
    newChat();
  });

  it('asks, sends what the reader allowed with the envelope, and keeps the whole turn', async () => {
    fetchMock.mockResolvedValueOnce(pending());
    await ask('Q?', '/');
    await settled();
    const current = askAi.exchanges[0];
    expect(current?.status).toBe('asking');
    fetchMock.mockImplementationOnce((_url, init) =>
      Promise.resolve(answer((JSON.parse(init?.body as string) as { results: unknown }).results))
    );
    if (current) await answerRequest(current, { reads: true });
    expect(bodyOf(1)).toMatchObject({
      op: 'resume',
      pending: { n: 1 },
      results: [{ callId: 'toolu_r', status: 'shared', data: { layout: null } }],
    });
    expect(askAi.exchanges[0]).toMatchObject({ status: 'done', personal: true, request: null });
    const stored = JSON.parse(sessionStorage.getItem('gridfinity-docs:ask-ai') ?? '{}') as {
      turns: { messages: unknown[]; results: unknown[] }[];
    };
    expect(stored.turns[0]?.messages).toHaveLength(2);
    expect(stored.turns[0]?.results).toEqual([
      { callId: 'toolu_r', status: 'shared', data: { layout: null } },
    ]);
  });

  it('keeps links to this site only for the rest of a chat that shared data', async () => {
    fetchMock.mockResolvedValueOnce(pending());
    await ask('Q?', '/');
    await settled();
    fetchMock.mockResolvedValueOnce(answer([{ callId: 'toolu_r', status: 'shared', data: {} }]));
    const current = askAi.exchanges[0];
    if (current) await answerRequest(current, { reads: true });
    fetchMock.mockResolvedValueOnce(answer(undefined));
    await ask('And then?', '/');
    expect(askAi.exchanges[1]?.personal).toBe(true);
  });

  it('asks again in a new chat after Allow for this chat', () => {
    allowReadsForChat();
    expect(readsAllowedForChat()).toBe(true);
    newChat();
    expect(readsAllowedForChat()).toBe(false);
  });

  it('drops the chat when another tab clears all data', async () => {
    const mediaQuery = { matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    vi.stubGlobal('matchMedia', () => mediaQuery);
    fetchMock.mockResolvedValueOnce(Response.json({ enabled: true }));
    const page = createApp({
      setup: () => {
        useAskAiHost();
        return () => null;
      },
    });
    page.mount(document.createElement('div'));
    fetchMock.mockResolvedValueOnce(answer(undefined));
    await ask('Q?', '/');
    expect(askAi.exchanges).toHaveLength(1);

    localStorage.setItem('gridfinity-data-cleared', 'a a running');
    window.dispatchEvent(new StorageEvent('storage'));
    expect(askAi.exchanges).toEqual([]);
    expect(sessionStorage.getItem('gridfinity-docs:ask-ai')).not.toContain('Q?');

    page.unmount();
    localStorage.clear();
  });

  it('sends only a decline when the reader does not allow it', async () => {
    fetchMock.mockResolvedValueOnce(pending());
    await ask('Q?', '/');
    await settled();
    fetchMock.mockResolvedValueOnce(answer([{ callId: 'toolu_r', status: 'declined' }]));
    const current = askAi.exchanges[0];
    if (current) await answerRequest(current, { reads: false });
    expect(bodyOf(1).results).toEqual([{ callId: 'toolu_r', status: 'declined' }]);
    expect(askAi.exchanges[0]?.personal).toBe(false);
  });

  it('leaves a waiting request behind when the reader asks something else', async () => {
    fetchMock.mockResolvedValueOnce(pending());
    await ask('Q?', '/');
    await settled();
    fetchMock.mockResolvedValueOnce(answer(undefined));
    await ask('Other?', '/');
    expect(askAi.exchanges[0]).toMatchObject({ status: 'stopped', request: null });
    expect(askAi.exchanges[0]?.steps[0]?.state).toBe('error');
  });

  it('says that a request waited too long', async () => {
    fetchMock.mockResolvedValueOnce(pending());
    await ask('Q?', '/');
    await settled();
    fetchMock.mockResolvedValueOnce(new Response('{"code":"EXPIRED"}', { status: 410 }));
    const current = askAi.exchanges[0];
    if (current) await answerRequest(current, { reads: true });
    expect(askAi.exchanges[0]).toMatchObject({ status: 'error', request: null });
    expect(noticeText(askAi.exchanges[0]?.notice ?? null)).toContain('waited too long');
  });

  it('words a compaction that failed by its kind', () => {
    expect(compactErrorText('failed')).toContain('Make sure that you are online');
    expect(compactErrorText('unavailable')).toBe('Ask AI is not available now. Try again later.');
    expect(compactErrorText('busy')).toBe('Ask AI is busy. Try again in a minute.');
    expect(compactErrorText('limited')).toContain('many times in the last hour');
    expect(compactErrorText('serverFailed')).not.toContain('online');
    expect(compactErrorText('done')).toBeNull();
    expect(compactErrorText('ended')).toBeNull();
  });

  it('says that Ask AI is not available when the API refuses the call', async () => {
    fetchMock.mockResolvedValueOnce(sse([['error', { code: 'unavailable' }]]));
    await ask('Q?', '/');
    expect(noticeText(askAi.exchanges[0]?.notice ?? null)).toBe(
      'Ask AI is not available now. Try again later.'
    );
  });
});

describe('the chat size on the docs door', () => {
  const budget = { budget: 150_000, bodyLimit: 524_288 };
  const signature = (question: string): string =>
    Array.from(question, (c) => c.charCodeAt(0).toString(16))
      .join('')
      .padEnd(64, '0');
  const sized = (used: number, question: string, start: Record<string, unknown> = {}): Response =>
    sse([
      ['start', { traceId: '00000000-0000-4000-8000-000000000005', ...start }],
      ['message', { content: [{ type: 'text', text: `About ${question}` }] }],
      [
        'done',
        {
          turn: { question, page: '/', locale: 'en', v: 2, signature: signature(question) },
          size: { used, ...budget },
        },
      ],
    ]);
  const condensed = (kept: string[]): Response =>
    new Response(
      JSON.stringify({
        summary: { text: 'A 412 x 318 mm drawer.', tokens: 9_000, signature: 'f'.repeat(64) },
        turns: kept.map((question) => ({
          question,
          page: '/',
          locale: 'en',
          v: 2,
          signature: signature(`kept ${question}`),
          messages: [[{ type: 'text', text: `About ${question}` }]],
        })),
        size: { used: 9_000, ...budget },
      }),
      { headers: { 'content-type': 'application/json' } }
    );
  async function chat(questions: string[], used = 1_000): Promise<void> {
    for (const question of questions) {
      fetchMock.mockResolvedValueOnce(sized(used, question));
      await ask(question, '/');
    }
  }
  const ops = (): unknown[] => fetchMock.mock.calls.map((_, n) => bodyOf(n).op);

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    sessionStorage.clear();
    newChat();
  });

  it('keeps no 8-question limit, and keeps how full the chat is for the meter', async () => {
    await chat(
      Array.from({ length: 10 }, (_, i) => `Q${i}?`),
      30_000
    );
    expect(askAi.exchanges).toHaveLength(10);
    expect(askAi.fill).toBeCloseTo(0.2);
  });

  it('condenses by itself past 90% before the next question', async () => {
    await chat(['A?', 'B?', 'C?', 'D?']);
    await chat(['E?'], 140_000);
    fetchMock.mockResolvedValueOnce(condensed(['B?', 'C?', 'D?', 'E?']));
    fetchMock.mockResolvedValueOnce(sized(12_000, 'F?'));
    await ask('F?', '/');
    expect(ops().slice(5)).toEqual(['compact', 'ask']);
    expect(askAi.earlier.map((e) => e.question)).toEqual(['A?']);
    expect(askAi.fill).toBeCloseTo(0.08);
  });

  it('condenses by itself at 40 turns', async () => {
    const questions = Array.from({ length: 40 }, (_, i) => `Q${i}?`);
    await chat(questions);
    fetchMock.mockResolvedValueOnce(condensed(questions.slice(-4)));
    fetchMock.mockResolvedValueOnce(sized(12_000, 'Next?'));
    await ask('Next?', '/');
    expect(ops().slice(40)).toEqual(['compact', 'ask']);
    expect(askAi.earlier).toHaveLength(36);
  });

  it('condenses on Compact now, which the meter offers once there is something to condense', async () => {
    await chat(['A?', 'B?', 'C?', 'D?']);
    expect(canCompact()).toBe(false);
    await chat(['E?']);
    expect(canCompact()).toBe(true);
    fetchMock.mockResolvedValueOnce(condensed(['B?', 'C?', 'D?', 'E?']));
    expect(await compact()).toBe('done');
    expect(askAi.earlier.map((e) => e.question)).toEqual(['A?']);
    expect(askAi.exchanges.map((e) => e.question)).toEqual(['B?', 'C?', 'D?', 'E?']);
  });

  it('says that the earlier messages could not be used', async () => {
    await chat(['A?', 'B?']);
    fetchMock.mockResolvedValueOnce(sized(2_000, 'C?', { dropped: 2 }));
    await ask('C?', '/');
    expect(askAi.earlier.map((e) => e.question)).toEqual(['A?', 'B?']);
    expect(noticeText(askAi.exchanges[0]?.notice ?? null)).toContain(
      'could not use the earlier messages'
    );
  });
});
