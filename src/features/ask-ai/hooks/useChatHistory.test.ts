// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { Conversation } from '@/agent/client/history';
import { ASK_AI_HISTORY_DB_NAME } from '@/core/storage/storageKeys';
import { useToastStore } from '@/core/store/toast';
import { chatSession } from '../utils/askAiChat';
import { listChats, loadChat, renameChat, saveChat } from '../utils/chatHistory';
import { chatsKept, keepChat } from '../utils/chatPlace';
import { useChatHistory } from './useChatHistory';

const turn = (question: string) => ({
  question,
  page: 'app/layout',
  locale: 'en',
  signature: 'a'.repeat(64),
  messages: [[{ type: 'text', text: `About ${question}` }]],
});
const chat = (sessionId: string, question: string): Conversation => ({
  sessionId,
  turns: [turn(question)],
});

const fetchMock = vi.fn<typeof fetch>();

function mount(working = false) {
  const show = vi.fn((next?: Conversation) =>
    next ? chatSession().open(next) : chatSession().newChat()
  );
  const afterClose = vi.fn();
  const view = renderHook(
    (props: { working: boolean }) => useChatHistory({ show, afterClose, ...props }),
    {
      initialProps: { working },
    }
  );
  return { show, afterClose, ...view };
}

/** As another tab does: straight to the database, with no notice to this page. */
function fromAnotherTab(
  run: (chats: IDBObjectStore, bodies: IDBObjectStore) => void
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(ASK_AI_HISTORY_DB_NAME);
    request.onerror = () => reject(new Error('open'));
    request.onsuccess = () => {
      const tx = request.result.transaction(['chats', 'bodies'], 'readwrite');
      run(tx.objectStore('chats'), tx.objectStore('bodies'));
      tx.oncomplete = () => {
        request.result.close();
        resolve();
      };
    };
  });
}

const titles = (result: { current: ReturnType<typeof useChatHistory> }): string[] =>
  result.current.chats.map((saved) => saved.title);

const errorToasts = (): string[] =>
  useToastStore
    .getState()
    .toasts.filter((toast) => toast.type === 'error')
    .map((toast) => toast.message);

const longer = (conversation: Conversation, question: string): Conversation => ({
  ...conversation,
  turns: [...conversation.turns, turn(question)],
});
const questionsOf = async (id: string): Promise<string[] | undefined> =>
  (await loadChat(id))?.conversation.turns.map((stored) => stored.question);
const entries = async (): Promise<string[]> => (await listChats()).map((saved) => saved.id);

/**
 * One chat that two tabs went on with: the entry of its id holds the line of
 * the other tab, and `fork` is the entry of this tab's line. The id is new in
 * each test, because the places of a test stay in the module.
 */
async function twoLines(
  id: string
): Promise<{ theirs: Conversation; ours: Conversation; fork: string }> {
  const start = chat(id, 'First?');
  const read = await saveChat(start);
  const theirs = longer(start, 'Theirs?');
  const ours = longer(start, 'Ours?');
  await saveChat(theirs, { place: read ?? undefined });
  const place = await saveChat(ours, { place: read ?? undefined });
  if (!place || place.id === id) throw new Error('The second line has no entry of its own.');
  return { theirs, ours, fork: place.id };
}

beforeEach(async () => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  sessionStorage.clear();
  useToastStore.setState({ toasts: [] });
  chatSession().newChat();
  // A save of the test before would land in the history of this one.
  await chatsKept();
  await listChats();
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(ASK_AI_HISTORY_DB_NAME);
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });
});

describe('useChatHistory', () => {
  it('lists the saved chats, newest first, and hears a save of this page', async () => {
    await saveChat(chat('a', 'First?'));
    await saveChat(chat('b', 'Second?'));
    const { result } = mount();
    await waitFor(() => expect(titles(result)).toEqual(['Second?', 'First?']));

    await act(() => saveChat(chat('c', 'Third?')));
    await waitFor(() => expect(titles(result)).toEqual(['Third?', 'Second?', 'First?']));
  });

  it('has no menu to show while the history is empty or an answer runs', async () => {
    const { result, rerender } = mount();
    expect(result.current.showMenu()).toBe(false);
    expect(result.current.menuOpen).toBe(false);

    await act(() => saveChat(chat('a', 'First?')));
    await waitFor(() => expect(titles(result)).toEqual(['First?']));
    act(() => void result.current.showMenu());
    expect(result.current.menuOpen).toBe(true);

    rerender({ working: true });
    expect(result.current.menuOpen).toBe(false);
    expect(result.current.showMenu()).toBe(false);
  });

  it('reads the list again when the menu opens, for a change that another tab made', async () => {
    await saveChat(chat('a', 'First?'));
    const { result } = mount();
    await waitFor(() => expect(titles(result)).toEqual(['First?']));
    await fromAnotherTab((chats, bodies) => {
      chats.delete('a');
      bodies.delete('a');
    });
    expect(titles(result)).toEqual(['First?']);

    act(() => void result.current.showMenu());
    await waitFor(() => expect(titles(result)).toEqual([]));
  });

  it('reads the list again when the reader comes back to the tab, so a first chat from another tab shows', async () => {
    const { result } = mount();
    await act(async () => void (await listChats()));
    expect(result.current.showMenu()).toBe(false);
    const saved = chat('z', 'From the other tab?');
    await fromAnotherTab((chats, bodies) => {
      chats.put({ id: 'z', title: 'From the other tab?', updatedAt: Date.now(), bytes: 10 });
      bodies.put(JSON.stringify(saved), 'z');
    });
    expect(titles(result)).toEqual([]);

    act(() => void window.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(titles(result)).toEqual(['From the other tab?']));

    await fromAnotherTab((chats, bodies) => {
      chats.delete('z');
      bodies.delete('z');
    });
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await waitFor(() => expect(titles(result)).toEqual([]));
  });

  it('shows a saved chat in the panel, closes the menu, and hands the focus on', async () => {
    await saveChat(chat('a', 'First?'));
    const { result, show, afterClose } = mount();
    await waitFor(() => expect(titles(result)).toEqual(['First?']));
    act(() => void result.current.showMenu());

    await act(() => result.current.open('a'));

    expect(show).toHaveBeenCalledExactlyOnceWith(chat('a', 'First?'));
    expect(chatSession().chatId()).toBe('a');
    expect(result.current.menuOpen).toBe(false);
    expect(afterClose).toHaveBeenCalledOnce();
  });

  it('gives the title of the chat in the panel as the history holds it, and follows a new title', async () => {
    await saveChat(chat('a', 'First?'));
    const { result } = mount();
    await waitFor(() => expect(titles(result)).toEqual(['First?']));
    expect(result.current.title()).toBeNull();

    await act(() => result.current.open('a'));
    expect(result.current.title()).toBe('First?');

    await act(() => renameChat('a', 'Pen bin depth'));
    await waitFor(() => expect(result.current.title()).toBe('Pen bin depth'));
  });

  it('leaves the panel as it is for the chat that it shows already', async () => {
    await saveChat(chat('a', 'First?'));
    const { result, show, afterClose } = mount();
    await act(() => result.current.open('a'));
    show.mockClear();
    afterClose.mockClear();

    act(() => void result.current.showMenu());
    await act(() => result.current.open('a'));

    expect(show).not.toHaveBeenCalled();
    expect(result.current.menuOpen).toBe(false);
    expect(afterClose).toHaveBeenCalledOnce();
  });

  it('does not put a chat over one that the reader started while it loaded', async () => {
    await saveChat(chat('a', 'First?'));
    const { result, show } = mount();
    const opening = result.current.open('a');
    act(() => chatSession().newChat());
    await act(() => opening);
    expect(show).not.toHaveBeenCalled();
  });

  it('opens only the last chat of two that the reader picks at once', async () => {
    await saveChat(chat('a', 'First?'));
    await saveChat(chat('b', 'Second?'));
    const { result, show } = mount();
    await act(async () => {
      const first = result.current.open('a');
      const second = result.current.open('b');
      await Promise.all([first, second]);
    });
    expect(show).toHaveBeenCalledExactlyOnceWith(chat('b', 'Second?'));
  });

  it('ends an earlier pick when the reader then picks the chat in the panel', async () => {
    await saveChat(chat('a', 'First?'));
    await saveChat(chat('b', 'Second?'));
    const { result, show } = mount();
    await act(() => result.current.open('a'));
    show.mockClear();
    await act(async () => {
      const first = result.current.open('b');
      const second = result.current.open('a');
      await Promise.all([first, second]);
    });
    expect(show).not.toHaveBeenCalled();
    expect(chatSession().chatId()).toBe('a');
  });

  it('opens no chat after the panel closed', async () => {
    await saveChat(chat('a', 'First?'));
    const { result, show, unmount } = mount();
    const opening = result.current.open('a');
    unmount();
    await opening;
    expect(show).not.toHaveBeenCalled();
    expect(chatSession().chatId()).not.toBe('a');
  });

  it('opens no chat while an answer runs', async () => {
    await saveChat(chat('a', 'First?'));
    const { result, show } = mount();
    fetchMock.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
        )
    );
    const asked = chatSession().ask('Q?', 'app/layout');
    await waitFor(() => expect(chatSession().busy()).toBe(true));

    await act(() => result.current.open('a'));
    expect(await result.current.remove('a')).toBe(false);

    expect(show).not.toHaveBeenCalled();
    expect(await loadChat('a')).not.toBeNull();
    chatSession().stop();
    await asked;
  });

  it('reads the list again for a chat that the history no longer holds', async () => {
    await saveChat(chat('a', 'First?'));
    const { result, show } = mount();
    await waitFor(() => expect(titles(result)).toEqual(['First?']));
    const { deleteChat } = await import('../utils/chatHistory');
    const stale = result.current;
    await act(() => deleteChat('a'));

    await act(() => stale.open('a'));
    expect(show).not.toHaveBeenCalled();
    expect(errorToasts()).toEqual(['This chat could not open.']);
    await waitFor(() => expect(titles(result)).toEqual([]));
  });

  it('says so when a saved chat does not load, and keeps the one in the panel', async () => {
    await saveChat(chat('a', 'First?'));
    await saveChat(chat('b', 'Second?'));
    const { result, show } = mount();
    await waitFor(() => expect(titles(result)).toEqual(['Second?', 'First?']));
    await act(() => result.current.open('b'));
    expect(errorToasts()).toEqual([]);
    show.mockClear();
    await fromAnotherTab((_chats, bodies) => bodies.put('{', 'a'));

    await act(() => result.current.open('a'));

    expect(show).not.toHaveBeenCalled();
    expect(chatSession().chatId()).toBe('b');
    expect(errorToasts()).toEqual(['This chat could not open.']);
  });

  it('deletes another chat and keeps the one in the panel', async () => {
    await saveChat(chat('a', 'First?'));
    await saveChat(chat('b', 'Second?'));
    const { result, show } = mount();
    await act(() => result.current.open('b'));
    show.mockClear();
    act(() => void result.current.showMenu());

    let done = false;
    await act(async () => {
      done = await result.current.remove('a');
    });

    expect(done).toBe(true);
    expect(show).not.toHaveBeenCalled();
    expect(chatSession().chatId()).toBe('b');
    expect(titles(result)).toEqual(['Second?']);
    expect(result.current.menuOpen).toBe(true);
  });

  it('starts a new chat when it deletes the one in the panel, so no answer saves it again', async () => {
    await saveChat(chat('a', 'First?'));
    await saveChat(chat('b', 'Second?'));
    const { result, show } = mount();
    await act(() => result.current.open('b'));
    show.mockClear();

    await act(async () => void (await result.current.remove('b')));

    expect(show).toHaveBeenCalledExactlyOnceWith();
    expect(chatSession().chatId()).not.toBe('b');
    expect(titles(result)).toEqual(['First?']);
    expect(await loadChat('b')).toBeNull();
  });

  describe('with a chat that two tabs went on with', () => {
    it('goes on with an opened chat in the entry that it came from', async () => {
      const { ours, fork } = await twoLines('lines-1');
      const { result } = mount();
      await act(() => result.current.open(fork));
      expect(chatSession().chatId()).toBe('lines-1');
      expect(result.current.currentId()).toBe(fork);

      await act(() => keepChat(longer(ours, 'More?')));

      expect(await questionsOf(fork)).toEqual(['First?', 'Ours?', 'More?']);
      expect(await questionsOf('lines-1')).toEqual(['First?', 'Theirs?']);
      expect(await listChats()).toHaveLength(2);
    });

    it('opens the other line of the chat that the panel shows', async () => {
      const { theirs, fork } = await twoLines('lines-2');
      const { result, show } = mount();
      await act(() => result.current.open(fork));
      show.mockClear();

      await act(() => result.current.open('lines-2'));

      expect(show).toHaveBeenCalledExactlyOnceWith(theirs);
      expect(result.current.currentId()).toBe('lines-2');
    });

    it('lets the saves of the line in the panel land before it opens the other line', async () => {
      const { ours, fork } = await twoLines('lines-3');
      const { result } = mount();
      await act(() => result.current.open(fork));
      void keepChat(longer(ours, 'More?'));
      void keepChat(longer(longer(ours, 'More?'), 'Most?'));

      await act(() => result.current.open('lines-3'));
      await act(() => chatsKept());

      expect(await questionsOf('lines-3')).toEqual(['First?', 'Theirs?']);
      expect(await questionsOf(fork)).toEqual(['First?', 'Ours?', 'More?', 'Most?']);
      expect(result.current.currentId()).toBe('lines-3');
    });

    it('starts a new chat when it deletes the entry of the line in the panel, and keeps the other line', async () => {
      const { fork } = await twoLines('lines-4');
      const { result, show } = mount();
      await act(() => result.current.open(fork));
      show.mockClear();

      await act(async () => void (await result.current.remove(fork)));

      expect(show).toHaveBeenCalledExactlyOnceWith();
      expect(await entries()).toEqual(['lines-4']);
    });

    it('keeps the line in the panel when it deletes the other line', async () => {
      const { fork } = await twoLines('lines-5');
      const { result, show } = mount();
      await act(() => result.current.open(fork));
      show.mockClear();

      await act(async () => void (await result.current.remove('lines-5')));

      expect(show).not.toHaveBeenCalled();
      expect(result.current.currentId()).toBe(fork);
      expect(await entries()).toEqual([fork]);
    });
  });

  it('lets a save that still waits land before a delete, so the chat does not come back', async () => {
    const { result } = mount();
    void keepChat(chat('waits-1', 'First?'));

    await act(async () => void (await result.current.remove('waits-1')));
    await act(() => chatsKept());

    expect(await listChats()).toEqual([]);
  });

  it('clears each chat, starts a new one, closes the menu and hands the focus on', async () => {
    await saveChat(chat('a', 'First?'));
    await saveChat(chat('b', 'Second?'));
    const { result, show, afterClose } = mount();
    await waitFor(() => expect(titles(result)).toHaveLength(2));
    act(() => void result.current.showMenu());

    await act(async () => void (await result.current.remove(null)));

    expect(show).toHaveBeenCalledExactlyOnceWith();
    expect(await listChats()).toEqual([]);
    expect(titles(result)).toEqual([]);
    expect(result.current.menuOpen).toBe(false);
    expect(afterClose).toHaveBeenCalledOnce();
  });

  it('says so when the device does not take a delete, and keeps the list', async () => {
    await saveChat(chat('a', 'First?'));
    const { result } = mount();
    await waitFor(() => expect(titles(result)).toEqual(['First?']));
    act(() => void result.current.showMenu());
    // The read that the menu starts comes first, so it does not meet the failure.
    await act(async () => void (await listChats()));
    const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => {
      throw new DOMException('The store is full.', 'QuotaExceededError');
    });
    let done = true;
    await act(async () => {
      done = await result.current.remove('a');
    });
    transaction.mockRestore();

    expect(done).toBe(false);
    expect(titles(result)).toEqual(['First?']);
    expect(result.current.menuOpen).toBe(true);
  });
});
