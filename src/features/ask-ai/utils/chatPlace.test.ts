// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Conversation, StoredTurn } from '@/agent/client/history';
import { ASK_AI_HISTORY_DB_NAME } from '@/core/storage/storageKeys';
import { listChats, loadChat, saveChat } from './chatHistory';
import { chatPlace, chatsKept, keepChat, setChatPlace } from './chatPlace';

const PLACES_KEY = 'gridfinity:ask-ai-places';

const turn = (question: string): StoredTurn => ({
  question,
  page: 'app/layout',
  locale: 'en',
  signature: 'a'.repeat(64),
  messages: [[{ type: 'text', text: `About ${question}` }]],
});

let chats = 0;
/** A chat with its own id, because the places of a test stay in the module. */
const chat = (...questions: string[]): Conversation => ({
  sessionId: `chat-${++chats}`,
  turns: questions.map(turn),
});
const longer = (conversation: Conversation, question: string): Conversation => ({
  ...conversation,
  turns: [...conversation.turns, turn(question)],
});

const questionsOf = async (id: string): Promise<string[] | undefined> =>
  (await loadChat(id))?.conversation.turns.map((stored) => stored.question);

beforeEach(async () => {
  sessionStorage.clear();
  await listChats();
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(ASK_AI_HISTORY_DB_NAME);
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });
});

afterEach(() => {
  vi.resetModules();
});

describe('the place of a chat in the history', () => {
  it('is the entry of its own id, at time zero, before the tab saves the chat', () => {
    expect(chatPlace('never-saved')).toEqual({ id: 'never-saved', updatedAt: 0 });
  });

  it('is the entry that the save wrote, with the time of that write', async () => {
    const mine = chat('First?');
    await keepChat(mine);

    const [saved] = await listChats();
    expect(chatPlace(mine.sessionId)).toEqual({ id: mine.sessionId, updatedAt: saved?.updatedAt });
  });

  it('puts two saves that start in one tick in one entry, the later one last', async () => {
    const mine = chat('First?');
    void keepChat(mine);
    void keepChat(longer(mine, 'Second?'));
    await chatsKept();

    expect(await listChats()).toHaveLength(1);
    expect(await questionsOf(mine.sessionId)).toEqual(['First?', 'Second?']);
  });

  it('moves to a new entry when another tab went on with the chat, and stays there', async () => {
    const mine = chat('First?');
    await keepChat(mine);
    await saveChat(longer(mine, 'Theirs?'), { place: chatPlace(mine.sessionId) });

    await keepChat(longer(mine, 'Ours?'));
    const place = chatPlace(mine.sessionId);
    await keepChat(longer(longer(mine, 'Ours?'), 'More?'));

    expect(place.id).not.toBe(mine.sessionId);
    expect(chatPlace(mine.sessionId).id).toBe(place.id);
    expect(await questionsOf(mine.sessionId)).toEqual(['First?', 'Theirs?']);
    expect(await questionsOf(place.id)).toEqual(['First?', 'Ours?', 'More?']);
    expect(await listChats()).toHaveLength(2);
  });

  it('stays as it was when the write fails, so the next save goes to the same entry', async () => {
    const mine = chat('First?');
    await keepChat(mine);
    const before = chatPlace(mine.sessionId);
    const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => {
      throw new DOMException('The store is full.', 'QuotaExceededError');
    });
    await keepChat(longer(mine, 'Lost?'));
    transaction.mockRestore();
    expect(chatPlace(mine.sessionId)).toEqual(before);

    await keepChat(longer(mine, 'Second?'));
    expect(await listChats()).toHaveLength(1);
    expect(await questionsOf(mine.sessionId)).toEqual(['First?', 'Second?']);
  });

  it('is there after a reload, and in a copy of the tab', async () => {
    const mine = chat('First?');
    await keepChat(mine);
    const place = chatPlace(mine.sessionId);

    vi.resetModules();
    const reloaded = await import('./chatPlace');
    expect(reloaded.chatPlace(mine.sessionId)).toEqual(place);

    // The copy has the chat and its place, and this tab wrote the entry after the copy read it.
    await keepChat(longer(mine, 'Ours?'));
    await reloaded.keepChat(longer(mine, 'Theirs?'));
    expect(reloaded.chatPlace(mine.sessionId).id).not.toBe(mine.sessionId);
    expect(await listChats()).toHaveLength(2);
  });

  it('holds the places of the last six chats', () => {
    for (let n = 0; n < 7; n++) setChatPlace(`many-${n}`, { id: `entry-${n}`, updatedAt: n + 1 });

    expect(chatPlace('many-0')).toEqual({ id: 'many-0', updatedAt: 0 });
    expect(chatPlace('many-1')).toEqual({ id: 'entry-1', updatedAt: 2 });
    expect(JSON.parse(sessionStorage.getItem(PLACES_KEY) ?? '[]')).toHaveLength(6);
  });

  it.each([
    ['text that is not JSON', '{'],
    ['a value of another shape', '{"chat":"a"}'],
    ['a place with no time', '[["a",{"id":"b"}]]'],
  ])('reads %s in the tab store as no place', async (_name, stored) => {
    sessionStorage.setItem(PLACES_KEY, stored);
    vi.resetModules();
    const reloaded = await import('./chatPlace');
    expect(reloaded.chatPlace('a')).toEqual({ id: 'a', updatedAt: 0 });
  });

  it('writes nothing to the tab store after a full data clear', async () => {
    vi.resetModules();
    const { markAppDataCleared } = await import('@/core/storage/dataCleared');
    const fresh = await import('./chatPlace');
    markAppDataCleared();

    fresh.setChatPlace('a', { id: 'a', updatedAt: 5 });
    expect(sessionStorage.getItem(PLACES_KEY)).toBeNull();
  });
});
