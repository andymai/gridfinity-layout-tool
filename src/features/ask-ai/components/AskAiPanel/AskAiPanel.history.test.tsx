import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useLayoutStore } from '@/core/store';
import { ASK_AI_HISTORY_DB_NAME } from '@/core/storage/storageKeys';
import { layoutId } from '@/core/types';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { useAskAiPrefs } from '../../store/askAiPrefs';
import { useAskAiStore } from '../../store/askAiStore';
import { chatSession } from '../../utils/askAiChat';
import { listChats, loadChat, saveChat } from '../../utils/chatHistory';
import { chatsKept } from '../../utils/chatPlace';
import { AskAiPanel } from './AskAiPanel';

const sse = (events: [string, unknown][]): Response =>
  new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });
const answered = (question: string): Response =>
  sse([
    ['message', { content: [{ type: 'text', text: `About ${question}` }] }],
    [
      'done',
      {
        turn: {
          question,
          page: 'app/layout',
          locale: 'en',
          v: 2,
          signature: question.charCodeAt(0).toString(16).repeat(32),
        },
        size: { used: 1_000, budget: 150_000, bodyLimit: 524_288 },
      },
    ],
  ]);

// The title of a chat is one more request, and these tests count the requests.
vi.mock('../../utils/chatTitle', () => ({ nameChat: () => Promise.resolve() }));

const fetchMock = vi.fn<typeof fetch>();
const bodyOf = (n: number): Record<string, unknown> =>
  JSON.parse(fetchMock.mock.calls[n]?.[1]?.body as string) as Record<string, unknown>;
const field = (): HTMLElement => screen.getByRole('textbox', { name: 'Your question' });
const frame = (): Promise<void> =>
  act(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

async function ask(question: string): Promise<void> {
  fetchMock.mockResolvedValueOnce(answered(question));
  fireEvent.change(field(), { target: { value: question } });
  fireEvent.keyDown(field(), { key: 'Enter' });
  await screen.findByText(`About ${question}`);
}

/** Two saved chats; the panel shows the second one. */
async function twoChats(): Promise<{ first: string; second: string }> {
  render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
  await ask('Alpha?');
  const first = chatSession().chatId();
  fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
  await ask('Beta?');
  await waitFor(async () => expect(await listChats()).toHaveLength(2));
  return { first, second: chatSession().chatId() };
}

const titleButton = (name: string): HTMLElement =>
  within(screen.getByRole('heading', { level: 2 })).getByRole('button', { name });

beforeEach(async () => {
  resetAllStores();
  sessionStorage.clear();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  useLayoutStore.setState({ layout: createTestLayout(), activeLayoutId: layoutId('desk') });
  act(() => chatSession().newChat());
  useAskAiStore.setState({ draft: '', heldStarter: null, resting: false, rest: null });
  useAskAiPrefs.setState({ photosAllowed: false, readsAlways: false, readsChat: false });
  // A save of the test before would land in the history of this one.
  await chatsKept();
  await listChats();
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(ASK_AI_HISTORY_DB_NAME);
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });
});

describe('the chat history in the panel', () => {
  it('has a plain title and says so for /history while no chat is saved', async () => {
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    await act(async () => void (await listChats()));
    expect(screen.getByRole('heading', { name: 'New chat' })).toBeInTheDocument();
    expect(within(screen.getByRole('heading', { level: 2 })).queryByRole('button')).toBeNull();

    fireEvent.change(field(), { target: { value: '/history' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(screen.getByText('There are no saved chats yet.')).toBeInTheDocument();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('lists the saved chats under the title, newest first, with the open one marked', async () => {
    await twoChats();
    const title = await waitFor(() => titleButton('Beta?'));
    expect(title).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(title);
    expect(title).toHaveAttribute('aria-expanded', 'true');
    const rows = within(screen.getByRole('menu', { name: 'Your chats' }))
      .getAllByRole('menuitem')
      .filter((item) => !item.getAttribute('aria-label'));
    expect(rows.map((row) => row.textContent)).toEqual([
      'Beta?Just now',
      'Alpha?Just now',
      'Clear history',
    ]);
    expect(rows[0]).toHaveAttribute('aria-current', 'true');

    fireEvent.click(title);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('opens the menu with /history, and takes the command out of the field', async () => {
    await twoChats();
    await waitFor(() => titleButton('Beta?'));
    fireEvent.change(field(), { target: { value: '/history' } });
    fireEvent.keyDown(field(), { key: 'Enter' });
    expect(screen.getByRole('menu', { name: 'Your chats' })).toBeInTheDocument();
    expect(field()).toHaveValue('');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('ends the read card of an example when a saved chat opens', async () => {
    await twoChats();
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    fireEvent.click(await screen.findByText('Add a 1 × 1 bin for M3 screws to this layout.'));
    expect(screen.getByRole('group', { name: /wants to read/ })).toBeInTheDocument();
    fireEvent.click(titleButton('New chat'));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Alpha/ }));
    await screen.findByText('About Alpha?');
    expect(screen.queryByRole('group', { name: /wants to read/ })).toBeNull();
  });

  it('shows a saved chat, gives the question field the focus, and goes on with that chat', async () => {
    const { first } = await twoChats();
    useAskAiPrefs.getState().allowReadsForChat();
    fireEvent.click(await waitFor(() => titleButton('Beta?')));

    fireEvent.click(screen.getByRole('menuitem', { name: /^Alpha\?/ }));

    expect(await screen.findByText('About Alpha?')).toBeInTheDocument();
    expect(screen.queryByText('About Beta?')).not.toBeInTheDocument();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(titleButton('Alpha?')).toBeInTheDocument();
    await waitFor(() => expect(field()).toHaveFocus());
    // The yes to reads was for the chat that the panel left.
    expect(useAskAiPrefs.getState().readsChat).toBe(false);

    await ask('Gamma?');
    expect(bodyOf(2)).toMatchObject({ sessionId: first, turns: [{ question: 'Alpha?' }] });
    fireEvent.click(titleButton('Alpha?'));
    await waitFor(() =>
      expect(
        screen
          .getAllByRole('menuitem')
          .filter((item) => !item.getAttribute('aria-label'))
          .map((row) => row.textContent)
      ).toEqual(['Alpha?Just now', 'Beta?Just now', 'Clear history'])
    );
  });

  it('keeps both lines when another tab goes on with the chat, and marks the line of this tab', async () => {
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    await ask('Alpha?');
    await act(() => chatsKept());
    const there = await loadChat(chatSession().chatId());
    if (!there) throw new Error('The chat is not in the history.');
    // What another tab does after its own next answer: it writes the entry again.
    await act(async () => void (await saveChat(there.conversation, { place: there.place })));

    await ask('Gamma?');
    await act(() => chatsKept());
    fireEvent.click(titleButton('Alpha?'));

    const rows = await waitFor(() => {
      const items = screen
        .getAllByRole('menuitem')
        .filter((item) => !item.getAttribute('aria-label'));
      expect(items.map((row) => row.textContent)).toEqual([
        'Alpha?Just now',
        'Alpha?Just now',
        'Clear history',
      ]);
      return items;
    });
    expect(rows[0]).toHaveAttribute('aria-current', 'true');
    expect(rows[1]).not.toHaveAttribute('aria-current');
  });

  it('shows the end of the other line of the chat, which has the same chat id', async () => {
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    await ask('Alpha?');
    await act(() => chatsKept());
    const there = await loadChat(chatSession().chatId());
    if (!there) throw new Error('The chat is not in the history.');
    await act(async () => void (await saveChat(there.conversation, { place: there.place })));
    await ask('Gamma?');
    await act(() => chatsKept());
    const scroller = document.querySelector<HTMLElement>('[data-keep-scroll]');
    if (!scroller) throw new Error('no scroll area');
    let top = 0;
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, get: () => 400 });
    Object.defineProperty(scroller, 'scrollTop', {
      configurable: true,
      get: () => top,
      set: (value: number) => {
        top = value;
      },
    });

    fireEvent.click(titleButton('Alpha?'));
    const other = await waitFor(() => {
      const row = screen
        .getAllByRole('menuitem', { name: /^Alpha\?/ })
        .find((item) => !item.hasAttribute('aria-current'));
      if (!row) throw new Error('The other line is not in the list.');
      return row;
    });
    fireEvent.click(other);
    await waitFor(() => expect(screen.queryByText('About Gamma?')).not.toBeInTheDocument());

    expect(top).toBe(1000);
  });

  it('starts a new chat when the reader deletes the one that it shows', async () => {
    const { first } = await twoChats();
    fireEvent.click(await waitFor(() => titleButton('Beta?')));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete “Beta?”' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    await waitFor(() => expect(screen.queryByText('About Beta?')).not.toBeInTheDocument());
    await waitFor(async () => expect((await listChats()).map((chat) => chat.id)).toEqual([first]));
    expect(titleButton('New chat')).toBeInTheDocument();
    // The delete question has two items too, so the wait reads their text.
    const rows = await waitFor(() => {
      const items = screen
        .getAllByRole('menuitem')
        .filter((item) => !item.getAttribute('aria-label'));
      expect(items.map((row) => row.textContent)).toEqual(['Alpha?Just now', 'Clear history']);
      return items;
    });
    expect(rows[0]).not.toHaveAttribute('aria-current');
  });

  it('clears the history: no chat is left, the menu and its button go, and the field has the focus', async () => {
    await twoChats();
    fireEvent.click(await waitFor(() => titleButton('Beta?')));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clear history' }));
    // The question takes the focus a frame later, and would take it from the field.
    await frame();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));

    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    expect(await listChats()).toEqual([]);
    expect(screen.getByRole('heading', { name: 'New chat' })).toBeInTheDocument();
    expect(within(screen.getByRole('heading', { level: 2 })).queryByRole('button')).toBeNull();
    expect(screen.queryByText('About Beta?')).not.toBeInTheDocument();
    await waitFor(() => expect(field()).toHaveFocus());
  });

  it('closes the menu and turns its button off while an answer streams', async () => {
    await twoChats();
    const title = await waitFor(() => titleButton('Beta?'));
    fireEvent.click(title);
    await frame();
    expect(screen.getByRole('menu')).toBeInTheDocument();

    fetchMock.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
        )
    );
    let asked: Promise<boolean> = Promise.resolve(false);
    act(() => {
      asked = chatSession().ask('Slow?', 'app/layout');
    });
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    expect(titleButton('Beta?')).toBeDisabled();

    act(() => chatSession().stop());
    await act(async () => void (await asked));
    expect(titleButton('Beta?')).toBeEnabled();
  });

  it('shows the end of a saved chat that opens, and of the chat that a reload brings back', async () => {
    const { unmount } = render(
      <AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />
    );
    await ask('Alpha?');
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    await ask('Beta?');
    let top = 0;
    const measured = (): void => {
      const scroller = document.querySelector<HTMLElement>('[data-keep-scroll]');
      if (!scroller) throw new Error('no scroll area');
      Object.defineProperty(scroller, 'scrollHeight', { configurable: true, get: () => 1000 });
      Object.defineProperty(scroller, 'clientHeight', { configurable: true, get: () => 400 });
      Object.defineProperty(scroller, 'scrollTop', {
        configurable: true,
        get: () => top,
        set: (value: number) => {
          top = value;
        },
      });
    };
    measured();

    fireEvent.click(await waitFor(() => titleButton('Beta?')));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Alpha\?/ }));
    await screen.findByText('About Alpha?');
    expect(top).toBe(1000);

    unmount();
    top = 0;
    const scrollHeight = vi
      .spyOn(HTMLElement.prototype, 'scrollHeight', 'get')
      .mockReturnValue(700);
    const scrollTop = vi.spyOn(HTMLElement.prototype, 'scrollTop', 'set');
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    await screen.findByText('About Alpha?');
    expect(scrollTop).toHaveBeenLastCalledWith(700);
    scrollHeight.mockRestore();
    scrollTop.mockRestore();
  });

  it('keeps the phone keyboard down after a chat opens in the sheet', async () => {
    render(<AskAiPanel variant="sheet" mode="layout" onClose={() => undefined} />);
    await ask('Alpha?');
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    await ask('Beta?');
    fireEvent.click(await waitFor(() => titleButton('Beta?')));
    fireEvent.click(screen.getByRole('menuitem', { name: /^Alpha\?/ }));
    expect(await screen.findByText('About Alpha?')).toBeInTheDocument();
    expect(field()).not.toHaveFocus();
  });
});
