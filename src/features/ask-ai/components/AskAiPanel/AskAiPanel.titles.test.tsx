import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Conversation } from '@/agent/client/history';
import { useLayoutStore } from '@/core/store';
import { ASK_AI_HISTORY_DB_NAME } from '@/core/storage/storageKeys';
import { layoutId } from '@/core/types';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { useAskAiPrefs } from '../../store/askAiPrefs';
import { useAskAiStore } from '../../store/askAiStore';
import { chatSession } from '../../utils/askAiChat';
import { listChats, saveChat } from '../../utils/chatHistory';
import { chatsKept, setChatPlace } from '../../utils/chatPlace';
import { AskAiPanel } from './AskAiPanel';

const sse = (events: [string, unknown][]): Response =>
  new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''), {
    headers: { 'content-type': 'application/json' },
  });
const answered = (question: string): Response =>
  new Response(
    [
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
    ]
      .map(([e, d]) => `event: ${e as string}\ndata: ${JSON.stringify(d)}\n\n`)
      .join(''),
    { headers: { 'content-type': 'text/event-stream' } }
  );

type Sent = Record<string, unknown> & { op?: string; question?: string };
const sent: Sent[] = [];
let title: () => Response = () => sse([]);
const fetchMock = vi.fn<typeof fetch>((_url, init) => {
  const body = JSON.parse(init?.body as string) as Sent;
  sent.push(body);
  return Promise.resolve(body.op === 'title' ? title() : answered(body.question ?? ''));
});
const titleRequests = (): Sent[] => sent.filter((body) => body.op === 'title');
const named = (text: string): Response =>
  new Response(JSON.stringify({ title: text }), {
    headers: { 'content-type': 'application/json' },
  });

const field = (): HTMLElement => screen.getByRole('textbox', { name: 'Your question' });
async function ask(question: string): Promise<void> {
  fireEvent.change(field(), { target: { value: question } });
  fireEvent.keyDown(field(), { key: 'Enter' });
  await screen.findByText(`About ${question}`);
}
const heading = (): HTMLElement => screen.getByRole('heading', { level: 2 });

beforeEach(async () => {
  resetAllStores();
  sessionStorage.clear();
  sent.length = 0;
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  useLayoutStore.setState({ layout: createTestLayout(), activeLayoutId: layoutId('desk') });
  act(() => chatSession().newChat());
  useAskAiStore.setState({ draft: '', resting: false, rest: null });
  useAskAiPrefs.setState({ photosAllowed: false, readsAlways: false, readsChat: false });
  // A save of the test before would land in the history of this one.
  await chatsKept();
  await listChats();
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase(ASK_AI_HISTORY_DB_NAME);
    request.onsuccess = request.onerror = request.onblocked = () => resolve();
  });
});

describe('the title of a chat in the panel', () => {
  it('is the first question, then the title that the server gives after the first answer', async () => {
    title = () => named('Pen bin depth');
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    expect(heading()).toHaveTextContent('New chat');

    await ask('How deep is a bin for pens?');

    await waitFor(() => expect(heading()).toHaveTextContent('Pen bin depth'));
    expect(titleRequests()).toEqual([
      {
        op: 'title',
        door: 'app',
        sessionId: chatSession().chatId(),
        turn: expect.objectContaining({ question: 'How deep is a bin for pens?' }) as unknown,
      },
    ]);
    fireEvent.click(within(heading()).getByRole('button', { name: 'Pen bin depth' }));
    expect(screen.getByRole('menuitem', { name: /^Pen bin depth/ })).toHaveAttribute(
      'aria-current',
      'true'
    );
  });

  it('asks for the title one time, and keeps it through the next answers', async () => {
    title = () => named('Pen bin depth');
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    await ask('How deep is a bin for pens?');
    await waitFor(() => expect(heading()).toHaveTextContent('Pen bin depth'));

    await ask('And for markers?');
    await act(() => chatsKept());

    expect(titleRequests()).toHaveLength(1);
    expect(heading()).toHaveTextContent('Pen bin depth');
    expect((await listChats()).map((chat) => chat.title)).toEqual(['Pen bin depth']);
  });

  it('keeps the first question when the server gives no title', async () => {
    title = () => new Response('{"code":"RESTING"}', { status: 429 });
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);

    await ask('How deep is a bin for pens?');
    await waitFor(() => expect(titleRequests()).toHaveLength(1));
    await ask('And for markers?');
    await act(() => chatsKept());

    expect(heading()).toHaveTextContent('How deep is a bin for pens?');
    expect(titleRequests()).toHaveLength(1);
  });

  it('gives the title to the line of this tab when another tab went on with the chat', async () => {
    title = () => named('Pen bin depth');
    const old: Conversation = {
      sessionId: 'old-chat',
      turns: [
        {
          question: 'First?',
          page: 'app/layout',
          locale: 'en',
          v: 2,
          signature: 'a'.repeat(64),
          messages: [[{ type: 'text', text: 'About First?' }]],
        },
      ],
    };
    const read = await saveChat(old);
    if (!read) throw new Error('The chat is not in the history.');
    await saveChat(old, { place: read });
    setChatPlace('old-chat', read);
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    act(() => chatSession().open(old));

    await ask('And for markers?');

    await waitFor(() => expect(heading()).toHaveTextContent('Pen bin depth'));
    const lines = await listChats();
    expect(lines.map((chat) => chat.title)).toEqual(['Pen bin depth', 'First?']);
    expect(lines[1]?.id).toBe('old-chat');
    expect(titleRequests()).toHaveLength(1);
  });

  it('gives a new chat its own title', async () => {
    title = () => named('Pen bin depth');
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    await ask('How deep is a bin for pens?');
    await waitFor(() => expect(heading()).toHaveTextContent('Pen bin depth'));

    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    expect(heading()).toHaveTextContent('New chat');
    title = () => named('Chisel rack');
    await ask('Where do my chisels go?');

    await waitFor(() => expect(heading()).toHaveTextContent('Chisel rack'));
    expect((await listChats()).map((chat) => chat.title)).toEqual(['Chisel rack', 'Pen bin depth']);
  });
});
