import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Conversation, StoredTurn } from '@/agent/client/history';
import { ASK_AI_HISTORY_DB_NAME } from '@/core/storage/storageKeys';
import {
  HISTORY_LIMITS,
  clearChats,
  deleteChat,
  listChats,
  loadChat,
  saveChat,
  subscribeHistory,
} from './chatHistory';

const turn = (question: string, answer = `About ${question}`): StoredTurn => ({
  question,
  page: 'app/layout',
  locale: 'en',
  signature: 'a'.repeat(64),
  messages: [[{ type: 'text', text: answer }]],
});

const chat = (id: string, ...questions: string[]): Conversation => ({
  sessionId: id,
  turns: questions.map((question) => turn(question)),
});

const bytesOf = (conversation: Conversation): number =>
  new TextEncoder().encode(JSON.stringify(conversation)).byteLength;

const titles = async (): Promise<string[]> => (await listChats()).map((saved) => saved.title);

/** What "Clear all data" does to the history: a delete by name, from outside the store. */
function deleteHistory(): Promise<'deleted' | 'blocked'> {
  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(ASK_AI_HISTORY_DB_NAME);
    request.onblocked = () => resolve('blocked');
    request.onsuccess = () => resolve('deleted');
    request.onerror = () => resolve('deleted');
  });
}

beforeEach(async () => {
  await listChats();
  await deleteHistory();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('the chat history', () => {
  it('saves a chat under its first question, and gives it back as it was', async () => {
    const saved = chat('a', 'How deep is a 3u bin?', 'And a 6u bin?');
    await saveChat(saved);

    expect(await listChats()).toEqual([
      {
        id: 'a',
        title: 'How deep is a 3u bin?',
        updatedAt: expect.any(Number) as number,
        bytes: bytesOf(saved),
      },
    ]);
    expect(await loadChat('a')).toEqual(saved);
  });

  it('lists the chats newest first, and moves a chat that is saved again to the top', async () => {
    await saveChat(chat('a', 'First?'));
    await saveChat(chat('b', 'Second?'));
    expect(await titles()).toEqual(['Second?', 'First?']);

    const longer = chat('a', 'First?', 'First again?');
    await saveChat(longer);
    expect(await titles()).toEqual(['First?', 'Second?']);
    expect(await loadChat('a')).toEqual(longer);
  });

  it('gives two saves in one millisecond an order', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    await saveChat(chat('a', 'First?'));
    await saveChat(chat('b', 'Second?'));
    await saveChat(chat('c', 'Third?'));
    expect(await titles()).toEqual(['Third?', 'Second?', 'First?']);
  });

  it('keeps the last 20 chats', () => {
    expect(HISTORY_LIMITS.chats).toBe(20);
  });

  it('drops the oldest chat past the count limit, with its questions and answers', async () => {
    const limits = { chats: 2, bytes: HISTORY_LIMITS.bytes };
    await saveChat(chat('a', 'First?'), limits);
    await saveChat(chat('b', 'Second?'), limits);
    await saveChat(chat('c', 'Third?'), limits);

    expect(await titles()).toEqual(['Third?', 'Second?']);
    expect(await loadChat('a')).toBeNull();
    expect(await loadChat('b')).not.toBeNull();
  });

  it('drops the oldest chats until the rest fit in the byte limit', async () => {
    const one = bytesOf(chat('a', 'First?!'));
    const limits = { chats: 20, bytes: one * 2 };
    await saveChat(chat('a', 'First?!'), limits);
    await saveChat(chat('b', 'Second?'), limits);
    expect(await titles()).toEqual(['Second?', 'First?!']);

    await saveChat(chat('c', 'Third?!'), limits);
    expect(await titles()).toEqual(['Third?!', 'Second?']);
    expect(await loadChat('a')).toBeNull();
  });

  it('counts the size in bytes, so text outside ASCII counts for more than its length', async () => {
    const accented = chat('a', 'Größe für Schräge?');
    const limits = { chats: 20, bytes: JSON.stringify(accented).length };
    expect(bytesOf(accented)).toBeGreaterThan(limits.bytes);

    await saveChat(accented, limits);
    expect(await listChats()).toEqual([]);
  });

  it('takes a chat out when it grows past the byte limit, and keeps the other chats', async () => {
    const small = chat('a', 'First?');
    const limits = { chats: 20, bytes: bytesOf(small) * 2 };
    await saveChat(chat('b', 'Other?'), limits);
    await saveChat(small, limits);

    await saveChat(chat('a', 'First?', 'Second?', 'Third?'), limits);
    expect(await titles()).toEqual(['Other?']);
    expect(await loadChat('a')).toBeNull();
  });

  it('adds nothing for a chat with no question', async () => {
    await saveChat(chat('a'));
    expect(await listChats()).toEqual([]);
  });

  it('takes a chat out when it loses its only question', async () => {
    await saveChat(chat('a', 'First?'));
    await saveChat(chat('a'));
    expect(await listChats()).toEqual([]);
    expect(await loadChat('a')).toBeNull();
  });

  it('names a condensed chat by its first question, which the summary stands for', async () => {
    await saveChat({
      sessionId: 'a',
      turns: [turn('Latest?')],
      earlier: [{ question: 'The first one?', text: 'An answer.' }],
    });
    expect(await titles()).toEqual(['The first one?']);
  });

  it('keeps a chat that the server could not verify, which has only its old answers', async () => {
    const restarted: Conversation = {
      sessionId: 'a',
      turns: [],
      earlier: [{ question: 'Before?', page: 'app/layout', text: 'An answer.' }],
    };
    await saveChat(restarted);
    expect(await titles()).toEqual(['Before?']);
    expect(await loadChat('a')).toEqual(restarted);
  });

  it('puts the title on one line and cuts it at 120 characters', async () => {
    await saveChat(chat('a', `  Two\n\nlines   and ${'x'.repeat(200)}`));
    const [title] = await titles();
    expect(title).toHaveLength(120);
    expect(title?.startsWith('Two lines and xxx')).toBe(true);
  });

  it('keeps the later of two saves of one chat that start in one tick', async () => {
    const later = chat('a', 'First?', 'Second?');
    await Promise.all([saveChat(chat('a', 'First?')), saveChat(later)]);
    expect(await loadChat('a')).toEqual(later);
    expect(await listChats()).toHaveLength(1);
  });

  it('resolves when the write fails, and leaves the saved chats as they were', async () => {
    await saveChat(chat('a', 'First?'));
    const circular: Record<string, unknown> = { sessionId: 'b', turns: [turn('Second?')] };
    circular.self = circular;

    await expect(saveChat(circular as unknown as Conversation)).resolves.toBeUndefined();
    expect(await titles()).toEqual(['First?']);
  });

  it('gives null for a chat that the history does not hold', async () => {
    expect(await loadChat('missing')).toBeNull();
  });

  it('leaves out a stored turn of another shape, and keeps the rest of the chat', async () => {
    const good = turn('Good?');
    const stored = { sessionId: 'a', turns: [good, { question: 'No signature?' }] };
    await saveChat(stored as unknown as Conversation);
    expect(await loadChat('a')).toEqual({ sessionId: 'a', turns: [good] });
  });

  it('does not block a delete of its database, so "Clear all data" removes the chats', async () => {
    await saveChat(chat('a', 'First?'));
    expect(await deleteHistory()).toBe('deleted');
    expect(await listChats()).toEqual([]);

    await saveChat(chat('b', 'After the clear?'));
    expect(await titles()).toEqual(['After the clear?']);
  });

  describe('a delete', () => {
    it('takes one chat out, with its questions and answers, and keeps the others', async () => {
      await saveChat(chat('a', 'First?'));
      await saveChat(chat('b', 'Second?'));

      expect(await deleteChat('a')).toBe(true);

      expect(await titles()).toEqual(['Second?']);
      expect(await loadChat('a')).toBeNull();
      expect(await loadChat('b')).not.toBeNull();
    });

    it('is done for a chat that the history does not hold', async () => {
      await saveChat(chat('a', 'First?'));
      expect(await deleteChat('missing')).toBe(true);
      expect(await titles()).toEqual(['First?']);
    });

    it('takes each chat out on a clear of the history', async () => {
      await saveChat(chat('a', 'First?'));
      await saveChat(chat('b', 'Second?'));

      expect(await clearChats()).toBe(true);

      expect(await listChats()).toEqual([]);
      expect(await loadChat('a')).toBeNull();
      expect(await loadChat('b')).toBeNull();
    });

    it('tells when it could not write, so the list can keep its row', async () => {
      await saveChat(chat('a', 'First?'));
      const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => {
        throw new DOMException('The store is full.', 'QuotaExceededError');
      });

      expect(await deleteChat('a')).toBe(false);
      expect(await clearChats()).toBe(false);

      transaction.mockRestore();
      expect(await titles()).toEqual(['First?']);
    });
  });

  describe('a listener', () => {
    it('hears each save, delete and clear after the database holds it', async () => {
      const seen: string[][] = [];
      const stop = subscribeHistory(() => void titles().then((list) => seen.push(list)));

      await saveChat(chat('a', 'First?'));
      await saveChat(chat('b', 'Second?'));
      await deleteChat('a');
      await clearChats();
      await vi.waitFor(() => expect(seen).toHaveLength(4));

      expect(seen).toEqual([['First?'], ['Second?', 'First?'], ['Second?'], []]);
      stop();
    });

    it('hears nothing after it stops, and nothing from a change that failed', async () => {
      const heard = vi.fn();
      const stop = subscribeHistory(heard);
      // The open comes first: fake-indexeddb makes its upgrade through `transaction` too.
      await listChats();
      const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => {
        throw new DOMException('The store is full.', 'QuotaExceededError');
      });
      await saveChat(chat('a', 'First?'));
      await deleteChat('a');
      transaction.mockRestore();
      expect(heard).not.toHaveBeenCalled();

      stop();
      await saveChat(chat('a', 'First?'));
      expect(heard).not.toHaveBeenCalled();
    });
  });

  describe('after a full data clear, which leaves the chat in memory until the reload', () => {
    const databaseNames = async (): Promise<(string | undefined)[]> =>
      (await indexedDB.databases()).map((database) => database.name);

    it('saves nothing, and does not make the database again', async () => {
      vi.resetModules();
      const { markAppDataCleared } = await import('@/core/storage/dataCleared');
      const fresh = await import('./chatHistory');
      await fresh.saveChat(chat('a', 'Before the clear?'));

      markAppDataCleared();
      expect(await deleteHistory()).toBe('deleted');
      await fresh.saveChat(chat('b', 'After the clear?'));

      expect(await databaseNames()).not.toContain(ASK_AI_HISTORY_DB_NAME);
      expect(await fresh.listChats()).toEqual([]);
    });

    it('drops a save that started before the clear and writes after it', async () => {
      vi.resetModules();
      const { markAppDataCleared } = await import('@/core/storage/dataCleared');
      const fresh = await import('./chatHistory');

      const saving = fresh.saveChat(chat('a', 'In flight?'));
      markAppDataCleared();
      await saving;

      expect(await fresh.listChats()).toEqual([]);
    });
  });

  it('saves nothing and lists nothing in a browser with no database, and tries the open one time', async () => {
    const open = vi.fn(() => {
      throw new Error('no database');
    });
    vi.stubGlobal('indexedDB', { open });
    vi.resetModules();
    const fresh = await import('./chatHistory');
    await expect(fresh.saveChat(chat('a', 'First?'))).resolves.toBeUndefined();
    expect(await fresh.listChats()).toEqual([]);
    expect(await fresh.loadChat('a')).toBeNull();
    expect(open).toHaveBeenCalledTimes(1);
  });
});
