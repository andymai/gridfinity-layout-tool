// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { chatSession, chatSnapshot, liveExchange } from './askAiChat';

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

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  sessionStorage.clear();
  chatSession().newChat();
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
  });
});

describe('a full data clear', () => {
  it('stops the saves of the chat in this tab, so an answer that ends after it leaves nothing', async () => {
    vi.resetModules();
    const { markAppDataCleared } = await import('@/core/storage/dataCleared');
    const fresh = await import('./askAiChat');
    fetchMock.mockResolvedValueOnce(answered('Q0?', 0));
    await fresh.chatSession().ask('Q0?', 'app/layout');
    expect(sessionStorage.getItem('gridfinity:ask-ai')).toContain('Q0?');

    markAppDataCleared();
    sessionStorage.clear();
    fetchMock.mockResolvedValueOnce(answered('Q1?', 1));
    await fresh.chatSession().ask('Q1?', 'app/layout');

    expect(fresh.chatSnapshot().exchanges.map((e) => e.question)).toEqual(['Q0?', 'Q1?']);
    expect(sessionStorage.getItem('gridfinity:ask-ai')).toBeNull();
  });
});
