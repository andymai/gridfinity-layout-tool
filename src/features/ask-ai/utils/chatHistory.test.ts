import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Conversation, StoredTurn } from '@/agent/client/history';
import { ASK_AI_HISTORY_DB_NAME } from '@/core/storage/storageKeys';
import {
  HISTORY_LIMITS,
  claimTitle,
  clearChats,
  deleteChat,
  listChats,
  loadChat,
  renameChat,
  saveChat,
  subscribeHistory,
} from './chatHistory';
import type { ChatPlace } from './chatHistory';

const turn = (question: string, answer = `About ${question}`): StoredTurn => ({
  question,
  page: 'app/layout',
  locale: 'en',
  signature: 'a'.repeat(64),
  messages: [[{ type: 'text', text: answer }]],
});

const another = (question: string): StoredTurn => ({
  ...turn(question),
  signature: 'b'.repeat(64),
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
        first: saved.turns[0]?.signature,
      },
    ]);
    expect((await loadChat('a'))?.conversation).toEqual(saved);
  });

  it('gives a chat back with its place: the entry, and the time of its last write', async () => {
    const saved = chat('a', 'First?');
    const place = await saveChat(saved);

    expect(place).toEqual({ id: 'a', updatedAt: (await listChats())[0]?.updatedAt });
    expect(await loadChat('a')).toEqual({ conversation: saved, place });
  });

  it('lists the chats newest first, and moves a chat that is saved again to the top', async () => {
    await saveChat(chat('a', 'First?'));
    await saveChat(chat('b', 'Second?'));
    expect(await titles()).toEqual(['Second?', 'First?']);

    const longer = chat('a', 'First?', 'First again?');
    await saveChat(longer);
    expect(await titles()).toEqual(['First?', 'Second?']);
    expect((await loadChat('a'))?.conversation).toEqual(longer);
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
    await saveChat(chat('a', 'First?'), { limits });
    await saveChat(chat('b', 'Second?'), { limits });
    await saveChat(chat('c', 'Third?'), { limits });

    expect(await titles()).toEqual(['Third?', 'Second?']);
    expect(await loadChat('a')).toBeNull();
    expect(await loadChat('b')).not.toBeNull();
  });

  it('drops the oldest chats until the rest fit in the byte limit', async () => {
    const one = bytesOf(chat('a', 'First?!'));
    const limits = { chats: 20, bytes: one * 2 };
    await saveChat(chat('a', 'First?!'), { limits });
    await saveChat(chat('b', 'Second?'), { limits });
    expect(await titles()).toEqual(['Second?', 'First?!']);

    await saveChat(chat('c', 'Third?!'), { limits });
    expect(await titles()).toEqual(['Third?!', 'Second?']);
    expect(await loadChat('a')).toBeNull();
  });

  it('counts the size in bytes, so text outside ASCII counts for more than its length', async () => {
    const accented = chat('a', 'Größe für Schräge?');
    const limits = { chats: 20, bytes: JSON.stringify(accented).length };
    expect(bytesOf(accented)).toBeGreaterThan(limits.bytes);

    await saveChat(accented, { limits });
    expect(await listChats()).toEqual([]);
  });

  it('takes a chat out when it grows past the byte limit, and keeps the other chats', async () => {
    const small = chat('a', 'First?');
    const limits = { chats: 20, bytes: bytesOf(small) * 2 };
    await saveChat(chat('b', 'Other?'), { limits });
    await saveChat(small, { limits });

    await saveChat(chat('a', 'First?', 'Second?', 'Third?'), { limits });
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
    expect((await loadChat('a'))?.conversation).toEqual(restarted);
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
    expect((await loadChat('a'))?.conversation).toEqual(later);
    expect(await listChats()).toHaveLength(1);
  });

  it('resolves when the write fails, and leaves the saved chats as they were', async () => {
    await saveChat(chat('a', 'First?'));
    const circular: Record<string, unknown> = { sessionId: 'b', turns: [turn('Second?')] };
    circular.self = circular;

    await expect(saveChat(circular as unknown as Conversation)).resolves.toBeNull();
    expect(await titles()).toEqual(['First?']);
  });

  it('gives null for a chat that the history does not hold', async () => {
    expect(await loadChat('missing')).toBeNull();
  });

  it('leaves out a stored turn of another shape, and keeps the rest of the chat', async () => {
    const good = turn('Good?');
    const stored = { sessionId: 'a', turns: [good, { question: 'No signature?' }] };
    await saveChat(stored as unknown as Conversation);
    expect((await loadChat('a'))?.conversation).toEqual({ sessionId: 'a', turns: [good] });
  });

  it('does not block a delete of its database, so "Clear all data" removes the chats', async () => {
    await saveChat(chat('a', 'First?'));
    expect(await deleteHistory()).toBe('deleted');
    expect(await listChats()).toEqual([]);

    await saveChat(chat('b', 'After the clear?'));
    expect(await titles()).toEqual(['After the clear?']);
  });

  describe('a save to the place of a tab', () => {
    const NEW: ChatPlace = { id: 'a', updatedAt: 0 };

    it('writes the entry again while no other tab wrote it', async () => {
      const first = await saveChat(chat('a', 'First?'), { place: NEW });
      const second = await saveChat(chat('a', 'First?', 'Second?'), { place: first ?? NEW });

      expect(second?.id).toBe('a');
      expect(second?.updatedAt).toBeGreaterThan(first?.updatedAt ?? Infinity);
      expect(await listChats()).toHaveLength(1);
    });

    it('writes a new entry when another tab wrote the entry after this tab read it, and keeps both', async () => {
      const read = (await saveChat(chat('a', 'First?'))) ?? NEW;
      const theirs = chat('a', 'First?', 'Theirs?');
      await saveChat(theirs, { place: read });

      const ours = chat('a', 'First?', 'Ours?');
      const place = (await saveChat(ours, { place: read })) ?? NEW;

      expect(place.id).not.toBe('a');
      expect((await loadChat('a'))?.conversation).toEqual(theirs);
      expect(await loadChat(place.id)).toEqual({ conversation: ours, place });

      const longer = chat('a', 'First?', 'Ours?', 'More?');
      expect((await saveChat(longer, { place }))?.id).toBe(place.id);
      expect((await listChats()).map((saved) => saved.id)).toEqual([place.id, 'a']);
    });

    it('writes a new entry for a new chat when a copy of the tab saved that chat first', async () => {
      await saveChat(chat('a', 'Theirs?'), { place: NEW });
      const place = await saveChat(chat('a', 'Ours?'), { place: NEW });

      expect(place?.id).not.toBe('a');
      expect(await titles()).toEqual(['Ours?', 'Theirs?']);
    });

    it('writes the entry again after another tab deleted it', async () => {
      const read = (await saveChat(chat('a', 'First?'))) ?? NEW;
      await deleteChat('a');

      expect((await saveChat(chat('a', 'First?', 'Second?'), { place: read }))?.id).toBe('a');
      expect(await listChats()).toHaveLength(1);
    });

    it('gives each write of an entry a later time, also from a tab whose clock is behind', async () => {
      const read = (await saveChat(chat('a', 'First?'))) ?? NEW;
      vi.resetModules();
      const otherTab = await import('./chatHistory');
      vi.spyOn(Date, 'now').mockReturnValue(1000);

      const place = await otherTab.saveChat(chat('a', 'First?', 'Second?'), { place: read });

      expect(place).toEqual({ id: 'a', updatedAt: read.updatedAt + 1 });
    });

    it('gives a save the latest time of the history, so a tab whose clock is behind keeps its new chat', async () => {
      const limits = { chats: 2, bytes: HISTORY_LIMITS.bytes };
      await saveChat(chat('a', 'First?'), { limits });
      await saveChat(chat('b', 'Second?'), { limits });
      vi.resetModules();
      const slowTab = await import('./chatHistory');
      vi.spyOn(Date, 'now').mockReturnValue(1000);

      await slowTab.saveChat(chat('c', 'Third?'), { place: { id: 'c', updatedAt: 0 }, limits });

      expect(await titles()).toEqual(['Third?', 'Second?']);
    });

    it('keeps the new entry of a tab whose clock is behind, past the count limit', async () => {
      const limits = { chats: 2, bytes: HISTORY_LIMITS.bytes };
      await saveChat(chat('b', 'Other?'), { limits });
      const read = (await saveChat(chat('a', 'First?'), { limits })) ?? NEW;
      await saveChat(chat('a', 'First?', 'Theirs?'), { place: read, limits });
      vi.resetModules();
      const slowTab = await import('./chatHistory');
      vi.spyOn(Date, 'now').mockReturnValue(1000);

      const place = await slowTab.saveChat(chat('a', 'First?', 'Ours?'), { place: read, limits });

      expect((await listChats()).map((saved) => saved.id)).toEqual([place?.id, 'a']);
    });

    it('gives time zero for a chat that does not stay in the history', async () => {
      expect(await saveChat(chat('a'), { place: NEW })).toEqual(NEW);
    });
  });

  describe('the title of a chat', () => {
    it('lets one caller ask for the title of a saved chat, one time', async () => {
      await saveChat(chat('b', 'Other?'));
      await saveChat(chat('a', 'First?'));

      expect(await claimTitle('a')).toBe(true);
      expect(await claimTitle('a')).toBe(false);
      expect(await claimTitle('missing')).toBe(false);
      expect((await listChats())[0]).toMatchObject({ title: 'First?', naming: 'asked' });
      expect((await listChats())[1]).not.toHaveProperty('naming');
    });

    it('lets one of two callers in one tick ask', async () => {
      await saveChat(chat('a', 'First?'));
      const claims = await Promise.all([claimTitle('a'), claimTitle('a')]);
      expect(claims.filter(Boolean)).toHaveLength(1);
    });

    it('gives the chat its title on one line, and keeps its place in the list', async () => {
      await saveChat(chat('a', 'First?'));
      await saveChat(chat('b', 'Second?'));
      const before = (await listChats()).map((saved) => saved.updatedAt);

      await renameChat('a', `  Pen bin\n depth ${'x'.repeat(200)}`);

      const [newest, renamed] = await listChats();
      expect(newest?.title).toBe('Second?');
      expect(renamed).toMatchObject({ id: 'a', naming: 'named' });
      expect(renamed?.title).toHaveLength(120);
      expect(renamed?.title.startsWith('Pen bin depth xxx')).toBe(true);
      expect((await listChats()).map((saved) => saved.updatedAt)).toEqual(before);
    });

    it('keeps the title through each later save of the chat', async () => {
      await saveChat(chat('a', 'First?'));
      await renameChat('a', 'Pen bin depth');

      await saveChat(chat('a', 'First?', 'Second?'));

      expect((await listChats())[0]).toMatchObject({ title: 'Pen bin depth', naming: 'named' });
    });

    it('keeps the claim through a save, so no later save asks again', async () => {
      await saveChat(chat('a', 'First?'));
      await claimTitle('a');

      await saveChat(chat('a', 'First?', 'Second?'));

      expect(await claimTitle('a')).toBe(false);
      expect((await listChats())[0]?.title).toBe('First?');
    });

    it('leaves the tab its place in the entry, so the next save writes that entry', async () => {
      const place = await saveChat(chat('a', 'First?'));
      await renameChat('a', 'Pen bin depth');

      const next = await saveChat(chat('a', 'First?', 'Second?'), { place: place ?? undefined });

      expect(next?.id).toBe('a');
      expect(await listChats()).toHaveLength(1);
    });

    it('gives the title to the new entry of a tab that goes on with a named chat', async () => {
      const read = await saveChat(chat('a', 'First?'));
      await renameChat('a', 'Pen bin depth');
      await saveChat(chat('a', 'First?', 'Theirs?'), { place: read ?? undefined });

      await saveChat(chat('a', 'First?', 'Ours?'), { place: read ?? undefined });

      expect(await listChats()).toHaveLength(2);
      expect(await titles()).toEqual(['Pen bin depth', 'Pen bin depth']);
    });

    it('gives the title to a line that another tab started while the request ran', async () => {
      const read = await saveChat(chat('a', 'First?'));
      await claimTitle('a');
      await saveChat(chat('a', 'First?', 'Theirs?'), { place: read ?? undefined });
      const ours = await saveChat(chat('a', 'First?', 'Ours?'), { place: read ?? undefined });

      await renameChat('a', 'Pen bin depth');

      expect(await titles()).toEqual(['Pen bin depth', 'Pen bin depth']);
      expect(await claimTitle(ours?.id ?? '')).toBe(false);
    });

    it('leaves a chat with another first turn that waits for its own title', async () => {
      await saveChat(chat('a', 'First?'));
      await saveChat({ sessionId: 'b', turns: [another('Second?')] });
      await claimTitle('a');
      await claimTitle('b');

      await renameChat('a', 'Pen bin depth');

      expect(await listChats()).toMatchObject([
        { id: 'b', title: 'Second?', naming: 'asked' },
        { id: 'a', title: 'Pen bin depth', naming: 'named' },
      ]);
    });

    it('keeps the first question of a copy of the tab that asked another one', async () => {
      const unsaved: ChatPlace = { id: 'a', updatedAt: 0 };
      await saveChat(chat('a', 'First?'), { place: unsaved });
      await renameChat('a', 'Pen bin depth');

      const copy = await saveChat(
        { sessionId: 'a', turns: [another('Another?')] },
        { place: unsaved }
      );

      expect(await titles()).toEqual(['Another?', 'Pen bin depth']);
      expect(await claimTitle(copy?.id ?? '')).toBe(true);
    });

    it('lets a copy of the tab ask for its own title while the first one waits', async () => {
      const unsaved: ChatPlace = { id: 'a', updatedAt: 0 };
      await saveChat(chat('a', 'First?'), { place: unsaved });
      await claimTitle('a');

      const copy = await saveChat(
        { sessionId: 'a', turns: [another('Another?')] },
        { place: unsaved }
      );

      expect(await claimTitle(copy?.id ?? '')).toBe(true);
    });

    it('keeps the title of an entry whose chat starts with another turn', async () => {
      const place = await saveChat(chat('a', 'First?'));
      await renameChat('a', 'Pen bin depth');

      await saveChat({ sessionId: 'a', turns: [another('Again?')] }, { place: place ?? undefined });

      expect(await listChats()).toMatchObject([{ id: 'a', title: 'Pen bin depth' }]);
    });

    it('keeps the first turn of an entry through the save of its condensed chat', async () => {
      const place = await saveChat(chat('a', 'First?'));
      const condensed = { ...chat('a', 'Next?'), earlier: [{ question: 'First?', text: 'Yes.' }] };

      await saveChat(condensed, { place: place ?? undefined });

      expect((await listChats())[0]?.first).toBe('a'.repeat(64));
    });

    it('leaves a waiting chat that holds no first turn', async () => {
      const earlier = [{ question: 'First?', text: 'Yes.' }];
      await saveChat({ ...chat('a', 'Next?'), earlier });
      await saveChat({ ...chat('b', 'Next?'), earlier });
      await claimTitle('a');
      await claimTitle('b');

      await renameChat('a', 'Pen bin depth');

      expect(await titles()).toEqual(['First?', 'Pen bin depth']);
    });

    it('gives the title to the new entry of a tab whose chat is condensed', async () => {
      const read = await saveChat(chat('a', 'First?'));
      await renameChat('a', 'Pen bin depth');
      await saveChat(chat('a', 'First?', 'Theirs?'), { place: read ?? undefined });

      await saveChat(
        { ...chat('a', 'Ours?'), earlier: [{ question: 'First?', text: 'About First?' }] },
        { place: read ?? undefined }
      );

      expect(await titles()).toEqual(['Pen bin depth', 'Pen bin depth']);
    });

    it('does nothing for an empty title, or for a chat that the history does not hold', async () => {
      await saveChat(chat('a', 'First?'));
      const heard = vi.fn();
      const stop = subscribeHistory(heard);

      await renameChat('a', '   ');
      await renameChat('missing', 'Pen bin depth');

      expect(heard).not.toHaveBeenCalled();
      expect((await listChats())[0]).not.toHaveProperty('naming');
      stop();
    });

    it('tells the listeners, so the list shows the title', async () => {
      await saveChat(chat('a', 'First?'));
      const heard = vi.fn();
      const stop = subscribeHistory(heard);

      await renameChat('a', 'Pen bin depth');

      expect(heard).toHaveBeenCalledOnce();
      stop();
    });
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

    it('claims and names nothing', async () => {
      vi.resetModules();
      const { markAppDataCleared } = await import('@/core/storage/dataCleared');
      const fresh = await import('./chatHistory');
      await fresh.saveChat(chat('a', 'Before the clear?'));

      markAppDataCleared();

      expect(await fresh.claimTitle('a')).toBe(false);
      await fresh.renameChat('a', 'Pen bin depth');
      expect((await fresh.listChats())[0]).toMatchObject({ title: 'Before the clear?' });
      expect((await fresh.listChats())[0]).not.toHaveProperty('naming');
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
    await expect(fresh.saveChat(chat('a', 'First?'))).resolves.toBeNull();
    expect(await fresh.listChats()).toEqual([]);
    expect(await fresh.loadChat('a')).toBeNull();
    expect(open).toHaveBeenCalledTimes(1);
  });
});
