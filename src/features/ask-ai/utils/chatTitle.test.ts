// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Conversation, StoredTurn } from '@/agent/client/history';
import { ASK_AI_HISTORY_DB_NAME } from '@/core/storage/storageKeys';
import { claimTitle, deleteChat, listChats, saveChat } from './chatHistory';
import { nameChat } from './chatTitle';

const turn = (question: string): StoredTurn => ({
  question,
  page: 'app/layout',
  locale: 'en',
  v: 2,
  signature: 'a'.repeat(64),
  messages: [[{ type: 'text', text: `About ${question}` }]],
});

let chats = 0;
/** A saved chat with its own id, because the entries that a test tried stay in the module. */
async function saved(...questions: string[]): Promise<Conversation> {
  const conversation = { sessionId: `chat-${++chats}`, turns: questions.map(turn) };
  await saveChat(conversation);
  return conversation;
}

const fetchMock = vi.fn<typeof fetch>();
const titled = (title: string): Response =>
  new Response(JSON.stringify({ title }), { headers: { 'content-type': 'application/json' } });
const sent = (n: number): Record<string, unknown> =>
  JSON.parse(fetchMock.mock.calls[n]?.[1]?.body as string) as Record<string, unknown>;
const entry = async (id: string): Promise<{ title?: string; naming?: string }> =>
  (await listChats()).find((chat) => chat.id === id) ?? {};

beforeEach(async () => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  await listChats();
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(ASK_AI_HISTORY_DB_NAME);
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('the title of a saved chat', () => {
  it("asks the app door for a title from the chat's first turn, and gives it to the entry", async () => {
    fetchMock.mockResolvedValue(titled('Pen bin depth'));
    const chat = await saved('How deep is a bin for pens?', 'And for markers?');

    await nameChat(chat.sessionId, chat);

    expect(sent(0)).toEqual({
      op: 'title',
      door: 'app',
      sessionId: chat.sessionId,
      turn: turn('How deep is a bin for pens?'),
    });
    expect(await entry(chat.sessionId)).toMatchObject({ title: 'Pen bin depth', naming: 'named' });
  });

  it('asks one time for an entry, also when the server gave no title', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 502 }));
    const chat = await saved('First?');

    await nameChat(chat.sessionId, chat);
    await nameChat(chat.sessionId, { ...chat, turns: [...chat.turns, turn('Second?')] });

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(await entry(chat.sessionId)).toMatchObject({ title: 'First?', naming: 'asked' });
  });

  it('asks one time for an entry in a page, also when the chat goes back into the history', async () => {
    fetchMock.mockResolvedValue(new Response('{}', { status: 502 }));
    const chat = await saved('First?');
    await nameChat(chat.sessionId, chat);
    await deleteChat(chat.sessionId);
    await saveChat(chat);

    await nameChat(chat.sessionId, chat);

    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('does not ask for a chat that another tab, or this tab before a reload, asked for', async () => {
    const chat = await saved('First?');
    await claimTitle(chat.sessionId);

    await nameChat(chat.sessionId, chat);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('asks for the entry of the chat, which is not always the entry of its id', async () => {
    fetchMock.mockResolvedValue(titled('Pen bin depth'));
    const chat = await saved('First?');
    await saveChat({ ...chat, sessionId: 'chat-of-another-tab' });
    const other = { ...chat, sessionId: 'chat-of-another-tab' };

    await nameChat(chat.sessionId, other);

    expect(sent(0)).toMatchObject({ sessionId: 'chat-of-another-tab' });
    expect(await entry(chat.sessionId)).toMatchObject({ title: 'Pen bin depth' });
    expect(await entry('chat-of-another-tab')).toMatchObject({ title: 'First?' });
    expect(await entry('chat-of-another-tab')).not.toHaveProperty('naming');
  });

  it('does not ask while the chat has no turn to name it from, and asks when it has one', async () => {
    fetchMock.mockResolvedValue(titled('Pen bin depth'));
    const chat = await saved('First?');

    await nameChat(chat.sessionId, {
      sessionId: chat.sessionId,
      turns: [],
      earlier: [{ question: 'First?', text: 'An answer.' }],
    });
    expect(fetchMock).not.toHaveBeenCalled();

    await nameChat(chat.sessionId, chat);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('leaves the first question as the title when the chat is gone before the answer', async () => {
    const chat = await saved('First?');
    fetchMock.mockImplementation(async () => {
      await deleteChat(chat.sessionId);
      return titled('Pen bin depth');
    });

    await nameChat(chat.sessionId, chat);

    expect(await listChats()).toEqual([]);
  });
});
