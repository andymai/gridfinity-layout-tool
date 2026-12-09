import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Conversation, StoredTurn } from './history';
import { requestTitle, titleTurn } from './title';

const turn = (question: string): StoredTurn => ({
  question,
  page: 'app/layout',
  locale: 'en',
  v: 2,
  signature: 'a'.repeat(64),
  messages: [[{ type: 'text', text: `About ${question}` }]],
});

const chat = (...questions: string[]): Conversation => ({
  sessionId: 'chat-1',
  turns: questions.map(turn),
});

const fetchMock = vi.fn<typeof fetch>();
const answer = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const sent = (): Record<string, unknown> =>
  JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as Record<string, unknown>;

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('the turn that names a chat', () => {
  it('is the first turn of the chat', () => {
    expect(titleTurn(chat('First?', 'Second?'))?.question).toBe('First?');
  });

  it.each<[string, Conversation]>([
    ['has no turn yet', chat()],
    [
      'condensed',
      { ...chat('Later?'), summary: { text: 'A drawer.', tokens: 9, signature: 'f'.repeat(64) } },
    ],
    [
      'started its chain again',
      { ...chat('Later?'), earlier: [{ question: 'Before?', text: 'An answer.' }] },
    ],
  ])('is none for a chat that %s', (_name, conversation) => {
    expect(titleTurn(conversation)).toBeNull();
  });
});

describe('the request for a title', () => {
  it('sends the first turn as the server signed it, with the chat id', async () => {
    fetchMock.mockResolvedValue(answer({ title: 'Pen bin depth' }));
    const first: StoredTurn = {
      ...turn('How deep is a bin for pens?'),
      traceId: 'trace-1',
      personal: true,
      plans: {},
    };

    const title = await requestTitle({
      endpoint: '/api/docs-ask',
      door: 'docs',
      chat: { sessionId: 'chat-1', turns: [first, turn('Second?')] },
    });

    expect(title).toBe('Pen bin depth');
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      '/api/docs-ask',
      expect.objectContaining({ method: 'POST' })
    );
    expect(sent()).toEqual({
      op: 'title',
      sessionId: 'chat-1',
      turn: turn('How deep is a bin for pens?'),
    });
  });

  it('names the door of the app', async () => {
    fetchMock.mockResolvedValue(answer({ title: 'Pen bin depth' }));
    await requestTitle({ endpoint: '/api/docs-ask', door: 'app', chat: chat('First?') });
    expect(sent()).toMatchObject({ op: 'title', door: 'app' });
  });

  it('puts the title on one line', async () => {
    fetchMock.mockResolvedValue(answer({ title: '  Pen bin\n depth ' }));
    expect(
      await requestTitle({ endpoint: '/api/docs-ask', door: 'app', chat: chat('First?') })
    ).toBe('Pen bin depth');
  });

  it.each<[string, () => Promise<Response>]>([
    ['the server refuses', () => Promise.resolve(answer({ code: 'TITLED' }, 409))],
    ['the server rests', () => Promise.resolve(answer({ code: 'RESTING' }, 429))],
    ['a refusal carries a title', () => Promise.resolve(answer({ title: 'Pen bin depth' }, 500))],
    ['the answer has no title', () => Promise.resolve(answer({}))],
    ['the title is not text', () => Promise.resolve(answer({ title: 7 }))],
    ['the title is empty', () => Promise.resolve(answer({ title: '  ' }))],
    ['the title is too long to be one', () => Promise.resolve(answer({ title: 'x'.repeat(121) }))],
    ['the answer is not JSON', () => Promise.resolve(new Response('<html>'))],
    ['the network fails', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('gives no title when %s', async (_name, respond) => {
    fetchMock.mockImplementation(respond);
    expect(
      await requestTitle({ endpoint: '/api/docs-ask', door: 'app', chat: chat('First?') })
    ).toBeNull();
  });

  it('sends nothing for a chat with no turn to name it from', async () => {
    expect(await requestTitle({ endpoint: '/api/docs-ask', door: 'app', chat: chat() })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
