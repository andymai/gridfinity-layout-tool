// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ASK_AI_HISTORY_DB_NAME } from '@/core/storage/storageKeys';
import { resetAllStores } from '@/test/testUtils';
import { useAskAiPrefs } from '@/features/ask-ai/store/askAiPrefs';
import type { ChatBridge } from '@/features/ask-ai/utils/askAiChat';
import {
  chatSession,
  chatSnapshot,
  liveExchange,
  photoGone,
  sendReport,
  setChatBridge,
} from './askAiChat';
import { listChats, loadChat, saveChat } from './chatHistory';
import { chatsKept } from './chatPlace';

const sse = (events: [string, unknown][]): Response =>
  new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });
const size = { used: 1_000, budget: 150_000, bodyLimit: 524_288 };
const signature = (question: string): string => question.charCodeAt(1).toString(16).repeat(32);
const answered = (question: string, n: number): Response =>
  sse([
    ['start', { traceId: `00000000-0000-4000-8000-00000000000${n}` }],
    ['message', { content: [{ type: 'text', text: `About ${question}` }] }],
    [
      'done',
      {
        turn: { question, page: 'app/layout', locale: 'en', v: 2, signature: signature(question) },
        size,
      },
    ],
  ]);
const condensed = (kept: string[]): Response =>
  new Response(
    JSON.stringify({
      summary: { text: 'A 412 x 318 mm drawer.', tokens: 900, signature: 'f'.repeat(64) },
      turns: kept.map((question) => ({
        question,
        page: 'app/layout',
        locale: 'en',
        v: 2,
        signature: `e${signature(question).slice(1)}`,
        messages: [[{ type: 'text', text: `About ${question}` }]],
      })),
      size,
    }),
    { headers: { 'content-type': 'application/json' } }
  );

// The title of a chat is one more request, and these tests count the requests.
vi.mock('./chatTitle', () => ({ nameChat: () => Promise.resolve() }));

const captureException = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog/eventsErrors', () => ({ captureException }));

const fetchMock = vi.fn<typeof fetch>();

beforeEach(async () => {
  captureException.mockReset();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  sessionStorage.clear();
  chatSession().newChat();
  // A save of the test before would land in the history of this one.
  await chatsKept();
  await listChats();
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(ASK_AI_HISTORY_DB_NAME);
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });
});

describe('the chat snapshot', () => {
  it('keeps the condensed messages as they are while an answer streams', async () => {
    for (const [n, question] of ['Q0?', 'Q1?', 'Q2?', 'Q3?', 'Q4?'].entries()) {
      fetchMock.mockResolvedValueOnce(answered(question, n));
      await chatSession().ask(question, 'app/layout');
    }
    fetchMock.mockResolvedValueOnce(condensed(['Q1?', 'Q2?', 'Q3?', 'Q4?']));
    await chatSession().compact();
    const earlier = chatSnapshot().earlier;
    expect(earlier.map((e) => e.question)).toEqual(['Q0?']);

    fetchMock.mockResolvedValueOnce(answered('Q5?', 5));
    await chatSession().ask('Q5?', 'app/layout');
    expect(chatSnapshot().earlier).toBe(earlier);

    // A thumb on a condensed answer changes it.
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const first = earlier[0];
    const live = first ? liveExchange(first.id) : undefined;
    if (live) void chatSession().sendFeedback(live, 1);
    expect(chatSnapshot().earlier).not.toBe(earlier);
    expect(chatSnapshot().earlier[0]?.feedback).toBe(1);

    // So do the credits that it gave back, which arrive after the thumb.
    if (!live) throw new Error('no exchange');
    live.paid = 2;
    fetchMock.mockResolvedValueOnce(Response.json({ credits: 2 }));
    const sent = chatSession().sendFeedback(live, -1);
    expect(chatSnapshot().earlier[0]).toMatchObject({ feedback: -1 });
    expect(chatSnapshot().earlier[0]).not.toHaveProperty('creditsBack');
    await sent;
    expect(chatSnapshot().earlier[0]).toMatchObject({ creditsBack: 2 });
  });
});

describe('a report from the chat', () => {
  const traceId = '00000000-0000-4000-8000-000000000001';
  const report = { kind: 'problem' as const, text: 'The export has no bins.' };
  const call = { id: 'toolu_r', name: 'send_report', input: report };
  const waiting = (): Response =>
    sse([
      ['start', { traceId }],
      ['message', { content: [{ type: 'tool_use', ...call }] }],
      ['pending', { traceId, calls: [call], pending: { nonce: 'n' } }],
    ]);

  beforeEach(async () => {
    setChatBridge({
      settings: () => ({ analytics: true, locale: 'en' }),
      prepareCalls: (calls) =>
        Promise.resolve(
          calls.map(({ id }) => ({
            id,
            kind: 'change' as const,
            title: 'Report',
            preview: null,
            data: null,
            unavailable: false,
          }))
        ),
      apply: () => Promise.resolve({ outcome: 'sent' }),
      declinedLabel: () => 'Not sent',
    });
    fetchMock.mockResolvedValueOnce(waiting());
    await chatSession().ask('It is broken', 'app/layout');
    fetchMock.mockReset();
  });
  afterEach(() => setChatBridge(null));

  it('goes to the trace of the answer that wrote it, on the app door', async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    const { signal } = new AbortController();
    await expect(sendReport(call.id, report, signal)).resolves.toBe('sent');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/docs-ask');
    expect(JSON.parse(init?.body as string)).toEqual({
      op: 'report',
      door: 'app',
      sessionId: chatSession().chatId(),
      traceId,
      analytics: true,
      ...report,
    });
  });

  it('tells a report that the server refused from one with no clear answer', async () => {
    const { signal } = new AbortController();
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 429 }));
    await expect(sendReport(call.id, report, signal)).resolves.toBe('refused');
    // PostHog can take a report and answer too late for the server, or the answer gets lost.
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
    await expect(sendReport(call.id, report, signal)).resolves.toBe('unconfirmed');
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    await expect(sendReport(call.id, report, signal)).resolves.toBe('unconfirmed');
    fetchMock.mockReset();
    await expect(sendReport('toolu_other', report, signal)).resolves.toBe('refused');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('ends a send that hangs when Stop aborts it', async () => {
    const abort = new AbortController();
    fetchMock.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new DOMException('', 'AbortError')));
        })
    );
    const sending = sendReport(call.id, report, abort.signal);
    abort.abort();
    await expect(sending).resolves.toBe('unconfirmed');
  });
});

describe('the read with the first question', () => {
  beforeEach(() => resetAllStores());

  afterEach(() => {
    setChatBridge(null);
    resetAllStores();
    useAskAiPrefs.getState().askBeforeReads();
  });

  it('goes only while the person allows the reads', async () => {
    const read = { id: 'x', title: '', preview: '', data: { design: null }, unavailable: false };
    const prepareCalls = vi.fn<ChatBridge['prepareCalls']>(() => Promise.resolve([read]));
    setChatBridge({
      settings: () => ({ analytics: false, locale: 'en' }),
      prepareCalls,
      apply: () => Promise.resolve(null),
      declinedLabel: () => 'Not shared',
    });
    const readSent = (): unknown =>
      (JSON.parse(fetchMock.mock.lastCall?.[1]?.body as string) as { read?: unknown }).read;

    useAskAiPrefs.getState().askBeforeReads();
    fetchMock.mockResolvedValueOnce(answered('Q0?', 0));
    await chatSession().ask('Q0?', 'app/designer');
    expect(readSent()).toBeUndefined();
    expect(prepareCalls).not.toHaveBeenCalled();

    chatSession().newChat();
    useAskAiPrefs.getState().allowReadsForChat();
    fetchMock.mockResolvedValueOnce(answered('Q1?', 1));
    await chatSession().ask('Q1?', 'app/designer');
    expect(readSent()).toEqual({ name: 'read_my_design', data: { design: null } });
  });
});

describe('a photo that leaves the chat', () => {
  const sent = () => ({ data: '/9j/', width: 640, height: 480 });
  const shown = () => chatSnapshot().exchanges.findLast((e) => e.photo !== undefined)?.photo;

  it('gives one signal for a photo, which stays quiet while the chat holds the photo', async () => {
    fetchMock.mockResolvedValueOnce(answered('Q0?', 0));
    await chatSession().ask('Q0?', 'app/layout', undefined, sent());
    const photo = shown();
    if (!photo) throw new Error('the chat holds no photo');
    const gone = photoGone(photo);

    fetchMock.mockResolvedValueOnce(answered('Q1?', 1));
    await chatSession().ask('Q1?', 'app/layout');

    expect(gone.aborted).toBe(false);
    expect(photoGone(photo)).toBe(gone);
  });

  it('fires when a new chat starts, and when a saved chat opens in its place', async () => {
    fetchMock.mockResolvedValueOnce(answered('Q0?', 0));
    await chatSession().ask('Q0?', 'app/layout', undefined, sent());
    const first = shown();
    if (!first) throw new Error('the chat holds no photo');
    const firstGone = photoGone(first);
    const id = chatSession().chatId();
    await vi.waitFor(async () => expect(await listChats()).toHaveLength(1));

    chatSession().newChat();
    expect(firstGone.aborted).toBe(true);

    fetchMock.mockResolvedValueOnce(answered('Q1?', 1));
    await chatSession().ask('Q1?', 'app/layout', undefined, sent());
    const second = shown();
    if (!second) throw new Error('the chat holds no photo');
    const secondGone = photoGone(second);
    expect(secondGone.aborted).toBe(false);

    const saved = await loadChat(id);
    if (saved) chatSession().open(saved.conversation);
    expect(secondGone.aborted).toBe(true);
  });

  it('stays quiet for a photo that a compaction moved behind the divider', async () => {
    fetchMock.mockResolvedValueOnce(answered('Q0?', 0));
    await chatSession().ask('Q0?', 'app/layout', undefined, sent());
    const photo = shown();
    if (!photo) throw new Error('the chat holds no photo');
    const gone = photoGone(photo);
    for (const [n, question] of ['Q1?', 'Q2?', 'Q3?', 'Q4?'].entries()) {
      fetchMock.mockResolvedValueOnce(answered(question, n + 1));
      await chatSession().ask(question, 'app/layout');
    }
    fetchMock.mockResolvedValueOnce(condensed(['Q1?', 'Q2?', 'Q3?', 'Q4?']));
    await chatSession().compact();

    expect(chatSnapshot().earlier.map((e) => e.photo)).toEqual([photo]);
    expect(gone.aborted).toBe(false);

    chatSession().newChat();
    expect(gone.aborted).toBe(true);
  });

  it('gives a new signal after a Retry that condensed the chat with the question out of it', async () => {
    fetchMock.mockResolvedValueOnce(answered('Q0?', 0));
    await chatSession().ask('Q0?', 'app/layout');
    const nearFull = sse([
      ['start', { traceId: '00000000-0000-4000-8000-000000000001' }],
      ['message', { content: [{ type: 'text', text: 'About Q1?' }] }],
      [
        'done',
        {
          turn: {
            question: 'Q1?',
            page: 'app/layout',
            locale: 'en',
            v: 2,
            signature: signature('Q1?'),
          },
          size: { ...size, used: 140_000 },
        },
      ],
    ]);
    fetchMock.mockResolvedValueOnce(nearFull);
    await chatSession().ask('Q1?', 'app/layout', undefined, sent());
    const photo = shown();
    if (!photo) throw new Error('the chat holds no photo');
    const first = photoGone(photo);

    fetchMock.mockResolvedValueOnce(condensed(['Q0?']));
    fetchMock.mockResolvedValueOnce(answered('Q1?', 2));
    await chatSession().retry('app/layout');

    expect(shown()).toBe(photo);
    expect(first.aborted).toBe(true);
    const again = photoGone(photo);
    expect(again.aborted).toBe(false);
    expect(photoGone(photo)).toBe(again);

    chatSession().newChat();
    expect(again.aborted).toBe(true);
  });

  it('fires at once for a photo that the chat does not hold', () => {
    expect(photoGone(sent()).aborted).toBe(true);
  });
});

describe('a turn that the page loses', () => {
  it('reports the error, which nothing in the panel shows but a notice', async () => {
    fetchMock.mockResolvedValueOnce(
      sse([
        ['start', { traceId: '00000000-0000-4000-8000-000000000009' }],
        ['message', { content: [{ type: 'text', text: 'About Q?' }] }],
      ])
    );
    await chatSession().ask('Q?', 'app/layout');

    expect(chatSnapshot().exchanges.at(-1)).toMatchObject({ status: 'error', stored: false });
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(expect.any(Error), {
      source: 'ask_ai_turn_lost',
    });
  });

  it('reports nothing for an answer that the chat keeps', async () => {
    fetchMock.mockResolvedValueOnce(answered('Q0?', 0));
    await chatSession().ask('Q0?', 'app/layout');

    expect(chatSnapshot().exchanges.at(-1)).toMatchObject({ status: 'done', stored: true });
    expect(captureException).not.toHaveBeenCalled();
  });
});

describe('the chat history', () => {
  it('saves a chat with each answer, and keeps it when a new chat starts', async () => {
    fetchMock.mockResolvedValueOnce(answered('Q0?', 0));
    await chatSession().ask('Q0?', 'app/layout');
    fetchMock.mockResolvedValueOnce(answered('Q1?', 1));
    await chatSession().ask('Q1?', 'app/layout');
    await vi.waitFor(async () => expect((await listChats()).map((c) => c.title)).toEqual(['Q0?']));
    const [saved] = await listChats();
    expect(saved?.id).toBe(chatSession().chatId());
    expect(
      (await loadChat(saved?.id ?? ''))?.conversation.turns.map((turn) => turn.question)
    ).toEqual(['Q0?', 'Q1?']);

    chatSession().newChat();
    fetchMock.mockResolvedValueOnce(answered('Q2?', 2));
    await chatSession().ask('Q2?', 'app/layout');
    await vi.waitFor(async () =>
      expect((await listChats()).map((c) => c.title)).toEqual(['Q2?', 'Q0?'])
    );
  });

  it('goes on with a saved chat that opens, under the same entry', async () => {
    fetchMock.mockResolvedValueOnce(answered('Q0?', 0));
    await chatSession().ask('Q0?', 'app/layout');
    const first = chatSession().chatId();
    await vi.waitFor(async () => expect(await listChats()).toHaveLength(1));
    chatSession().newChat();
    fetchMock.mockResolvedValueOnce(answered('Q1?', 1));
    await chatSession().ask('Q1?', 'app/layout');
    await vi.waitFor(async () => expect(await listChats()).toHaveLength(2));

    const saved = await loadChat(first);
    if (saved) chatSession().open(saved.conversation);
    expect(chatSnapshot().exchanges.map((e) => e.question)).toEqual(['Q0?']);
    fetchMock.mockResolvedValueOnce(answered('Q2?', 2));
    await chatSession().ask('Q2?', 'app/layout');

    await vi.waitFor(async () =>
      expect((await loadChat(first))?.conversation.turns.map((turn) => turn.question)).toEqual([
        'Q0?',
        'Q2?',
      ])
    );
    expect((await listChats()).map((c) => c.title)).toEqual(['Q0?', 'Q1?']);
  });

  it('keeps the answers of two tabs that go on with one saved chat, each in its own entry', async () => {
    fetchMock.mockResolvedValueOnce(answered('Q0?', 0));
    await chatSession().ask('Q0?', 'app/layout');
    await chatsKept();
    const there = await loadChat(chatSession().chatId());
    const first = there?.conversation.turns[0];
    if (!there || !first) throw new Error('The chat is not in the history.');
    // What another tab writes after its own next answer.
    const theirs = { ...first, question: 'QB?', signature: 'b'.repeat(64) };
    await saveChat({ ...there.conversation, turns: [first, theirs] }, { place: there.place });

    fetchMock.mockResolvedValueOnce(answered('QA?', 1));
    await chatSession().ask('QA?', 'app/layout');
    await chatsKept();

    const lines = await Promise.all(
      (await listChats()).map(async (saved) =>
        (await loadChat(saved.id))?.conversation.turns.map((turn) => turn.question)
      )
    );
    expect(lines).toEqual([
      ['Q0?', 'QA?'],
      ['Q0?', 'QB?'],
    ]);
  });
});

describe('a full data clear', () => {
  it('stops the saves of the chat in this tab, so an answer that ends after it leaves nothing', async () => {
    vi.resetModules();
    const { beginDataClear } = await import('@/core/storage/dataCleared');
    const fresh = await import('./askAiChat');
    const history = await import('./chatHistory');
    fetchMock.mockResolvedValueOnce(answered('Q0?', 0));
    await fresh.chatSession().ask('Q0?', 'app/layout');
    expect(sessionStorage.getItem('gridfinity:ask-ai')).toContain('Q0?');
    await vi.waitFor(async () => expect(await history.listChats()).toHaveLength(1));

    beginDataClear(true);
    sessionStorage.clear();
    fetchMock.mockResolvedValueOnce(answered('Q1?', 1));
    await fresh.chatSession().ask('Q1?', 'app/layout');

    expect(fresh.chatSnapshot().exchanges.map((e) => e.question)).toEqual(['Q0?', 'Q1?']);
    expect(sessionStorage.getItem('gridfinity:ask-ai')).toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 20));
    const kept = await history.loadChat(fresh.chatSession().chatId());
    expect(kept?.conversation.turns.map((turn) => turn.question)).toEqual(['Q0?']);
    expect(sessionStorage.getItem('gridfinity:ask-ai-places')).toBeNull();
  });
});
