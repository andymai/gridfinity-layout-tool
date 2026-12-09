// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { Conversation } from '@/agent/client/history';
import { ASK_AI_HISTORY_DB_NAME } from '@/core/storage/storageKeys';
import { chatSession } from '../utils/askAiChat';
import { listChats, loadChat, saveChat } from '../utils/chatHistory';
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

beforeEach(async () => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  sessionStorage.clear();
  chatSession().newChat();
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
    await waitFor(() => expect(titles(result)).toEqual([]));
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
