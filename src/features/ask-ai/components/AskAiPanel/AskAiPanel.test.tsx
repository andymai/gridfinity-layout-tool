import { StrictMode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useLayoutStore } from '@/core/store';
import { DEFAULT_SETTINGS, useSettingsStore } from '@/core/store/settings';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { layoutId } from '@/core/types';
import { setMeasureUnit } from '@/shared/hooks/useMeasureUnit';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { useAskAiStore } from '../../store/askAiStore';
import { chatSession, chatSnapshot } from '../../utils/askAiChat';
import type { CheckFinding } from '@/agent/contract';
import type * as analyticsEvents from '@/shared/analytics/posthog/events';
import { trackAskAiCheckClean } from '@/shared/analytics/posthog/events';
import { CheckUnavailable } from '../../adapter';
import type { AskAiAdapter } from '../../adapter';
import { useAskAiPrefs } from '../../store/askAiPrefs';
import { useAskAiPhoto } from '../../store/askAiPhoto';
import type { AskAiMode } from '../../utils/askAiMode';
import { AskAiPanel } from './AskAiPanel';

const sse = (events: [string, unknown][]): Response =>
  new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });

const input = {
  summary: 'Add a bin for M3 screws',
  ops: [
    {
      op: 'addBin',
      ref: 'm3',
      layer: { id: 'layer1' },
      x: 3,
      y: 0,
      width: 1,
      depth: 1,
      height: 3,
      label: 'M3 screws',
    },
  ],
};
const call = { type: 'tool_use', id: 'toolu_c', name: 'propose_changes', input };
// The title of a chat is one more request, and these tests count the requests.
vi.mock('../../utils/chatTitle', () => ({ nameChat: () => Promise.resolve() }));
vi.mock('@/shared/analytics/posthog/events', async (original) => ({
  ...(await original<typeof analyticsEvents>()),
  trackAskAiCheckClean: vi.fn(),
}));

const fetchMock = vi.fn<typeof fetch>();
// A request that streams until Stop aborts it.
const hanging = () =>
  fetchMock.mockImplementationOnce(
    (_url, init) =>
      new Promise((_resolve, reject) =>
        init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
      )
  );
const bodyOf = (n: number): Record<string, unknown> =>
  JSON.parse(fetchMock.mock.calls[n]?.[1]?.body as string) as Record<string, unknown>;

beforeEach(() => {
  resetAllStores();
  sessionStorage.clear();
  vi.mocked(trackAskAiCheckClean).mockClear();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  useLayoutStore.setState({ layout: createTestLayout(), activeLayoutId: layoutId('desk') });
  act(() => chatSession().newChat());
  useAskAiStore.setState({
    draft: '',
    outgoing: null,
    heldStarter: null,
    resting: false,
    rest: null,
  });
  localStorage.removeItem('gridfinity:ask-ai-photos-chat');
  useAskAiPrefs.setState({ photosAllowed: false, readsAlways: false, readsChat: false });
  useAskAiPhoto.getState().remove();
});

describe('AskAiPanel', () => {
  it('leaves the fade of the dock to the shell, which fades it in before the panel loads', () => {
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    expect(screen.getByRole('region', { name: 'Ask AI' })).not.toHaveClass('animate-fade-in');
  });

  it('draws a plan from a condensed answer when a later answer shows it again', async () => {
    const plan = {
      handle: '0a1b2c3d',
      title: 'Screws',
      grid: { width: 2, depth: 1 },
      bins: [],
      stashed: [],
      link: 'https://gridfinitylayouttool.com/#plan=v1.abc',
    };
    const signature = (question: string) => question.charCodeAt(1).toString(16).repeat(32);
    const size = { used: 1_000, budget: 150_000, bodyLimit: 524_288 };
    const reply = (question: string, text: string, before: [string, unknown][] = []) =>
      sse([
        ...before,
        ['message', { content: [{ type: 'text', text }] }],
        [
          'done',
          {
            turn: {
              question,
              page: 'app/layout',
              locale: 'en',
              v: 2,
              signature: signature(question),
            },
            size,
          },
        ],
      ]);
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    fetchMock.mockResolvedValueOnce(reply('Q0?', 'Here:\n[[plan:0a1b2c3d]]', [['plan', { plan }]]));
    await act(() => chatSession().ask('Q0?', 'app/layout'));
    for (const question of ['Q1?', 'Q2?', 'Q3?', 'Q4?']) {
      fetchMock.mockResolvedValueOnce(reply(question, 'Yes.'));
      await act(() => chatSession().ask(question, 'app/layout'));
    }
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          summary: { text: 'A 2 x 1 plan.', tokens: 900, signature: 'f'.repeat(64) },
          turns: ['Q1?', 'Q2?', 'Q3?', 'Q4?'].map((question) => ({
            question,
            page: 'app/layout',
            locale: 'en',
            v: 2,
            signature: `e${signature(question).slice(1)}`,
            messages: [[{ type: 'text', text: 'Yes.' }]],
          })),
          size,
        }),
        { headers: { 'content-type': 'application/json' } }
      )
    );
    await act(async () => {
      await chatSession().compact();
    });
    fetchMock.mockResolvedValueOnce(reply('Q5?', 'Again:\n[[plan:0a1b2c3d]]'));
    await act(() => chatSession().ask('Q5?', 'app/layout'));
    expect(await screen.findAllByText(/2 × 1 units/)).not.toHaveLength(0);
  });

  it('sends a tapped reply as the next question, and holds the replies while the composer has text', async () => {
    const asked = 'Tall or flat?\n\n[[reply:Tall]]\n[[reply:Flat]]';
    const reply = (text: string, question: string) =>
      sse([
        ['message', { content: [{ type: 'text', text }] }],
        [
          'done',
          {
            turn: { question, page: 'app/layout', locale: 'en', signature: 'b'.repeat(64) },
          },
        ],
      ]);
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    fetchMock.mockResolvedValueOnce(reply(asked, 'A pen bin'));
    await act(() => chatSession().ask('A pen bin', 'app/layout'));
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(field, { target: { value: 'My own words' } });
    expect(screen.queryByRole('group', { name: 'Answers to “Tall or flat?”' })).toBeNull();
    fireEvent.change(field, { target: { value: '' } });
    fetchMock.mockResolvedValueOnce(reply('A flat bin.', 'Flat'));
    const chip = await screen.findByRole('button', { name: 'Flat' });
    chip.focus();
    fireEvent.click(chip);
    await screen.findByText('A flat bin.');
    expect(bodyOf(1)).toMatchObject({ op: 'ask', question: 'Flat' });
    expect(screen.queryByRole('group', { name: /Answers to/ })).toBeNull();
    expect(field).toHaveFocus();
  });

  it('holds the replies while a photo waits in the composer or the panel rests', async () => {
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    fetchMock.mockResolvedValueOnce(
      sse([
        [
          'message',
          { content: [{ type: 'text', text: 'Tall or flat?\n[[reply:Tall]]\n[[reply:Flat]]' }] },
        ],
        [
          'done',
          { turn: { question: 'Q?', page: 'app/layout', locale: 'en', signature: 'c'.repeat(64) } },
        ],
      ])
    );
    await act(() => chatSession().ask('Q?', 'app/layout'));
    const group = () => screen.queryByRole('group', { name: 'Answers to “Tall or flat?”' });
    expect(group()).not.toBeNull();
    act(() => useAskAiPhoto.setState({ photo: { data: '/9j/AAAA', width: 64, height: 48 } }));
    expect(group()).toBeNull();
    act(() => useAskAiPhoto.setState({ photo: null, preparing: true }));
    expect(group()).toBeNull();
    act(() => useAskAiPhoto.setState({ preparing: false }));
    act(() => useAskAiStore.setState({ resting: true }));
    expect(group()).toBeNull();
  });

  describe('a question from beside the work', () => {
    const QUESTION = 'Left wall: Thinner';
    const answer = () =>
      sse([
        ['message', { content: [{ type: 'text', text: 'Thinner it is.' }] }],
        [
          'done',
          {
            turn: {
              question: QUESTION,
              page: 'app/designer',
              locale: 'en',
              signature: 'b'.repeat(64),
            },
          },
        ],
      ]);
    const show = (variant: 'docked' | 'sheet' = 'docked') =>
      render(
        <StrictMode>
          <AskAiPanel variant={variant} mode="designer" onClose={() => undefined} />
        </StrictMode>
      );
    const field = () => screen.getByRole('textbox', { name: 'Your question' });
    const PART = { session: 1, key: 'wall:left' };
    const asked = () => chatSnapshot().exchanges.at(-1)?.askedAt;
    const state = () => useAskAiStore.getState();
    const send = () =>
      act(() => useAskAiStore.setState({ outgoing: { text: QUESTION, part: PART } }));

    it('goes one time as the panel opens', async () => {
      fetchMock.mockResolvedValueOnce(answer());
      useAskAiStore.setState({ outgoing: { text: QUESTION, part: PART } });
      show();
      await screen.findByText('Thinner it is.');
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(bodyOf(0)).toMatchObject({ op: 'ask', question: QUESTION });
      expect(state()).toMatchObject({ outgoing: null, draft: '' });
      expect(field()).toHaveFocus();
      expect(asked()).toEqual(PART);
      expect(state().held).toBeNull();
      fetchMock.mockResolvedValueOnce(answer());
      fireEvent.change(field(), { target: { value: `${QUESTION}, please` } });
      fireEvent.keyDown(field(), { key: 'Enter' });
      expect(asked()).toBeUndefined();
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    });

    it('goes in an open panel too, and leaves the focus alone on a phone', async () => {
      show('sheet');
      fetchMock.mockResolvedValueOnce(answer());
      send();
      await screen.findByText('Thinner it is.');
      expect(field()).not.toHaveFocus();
    });

    it('waits in front of what the reader has begun', () => {
      show();
      fireEvent.change(field(), { target: { value: 'How tall?' } });
      send();
      expect(field()).toHaveValue(`${QUESTION}\nHow tall?`);
      expect(field()).toHaveFocus();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('keeps its part while it waits, and stays in the field while it is too long to send', () => {
      show();
      const begun = 'x'.repeat(3990);
      fireEvent.change(field(), { target: { value: begun } });
      send();
      fireEvent.keyDown(field(), { key: 'Enter' });
      expect(screen.getByRole('alert')).toHaveTextContent('up to 4000 characters');
      expect(field()).toHaveValue(`${QUESTION}\n${begun}`);
      expect(fetchMock).not.toHaveBeenCalled();
      hanging();
      fireEvent.change(field(), { target: { value: `${QUESTION}, please` } });
      expect(screen.queryByRole('alert')).toBeNull();
      fireEvent.keyDown(field(), { key: 'Enter' });
      expect(asked()).toEqual(PART);
      act(() => chatSession().stop());
    });

    it('goes whole into an empty field with its part when it is too long to send', () => {
      show();
      const long = `Left wall: ${'x'.repeat(3990)}`;
      act(() => useAskAiStore.setState({ outgoing: { text: long, part: PART } }));
      expect(screen.getByRole('alert')).toHaveTextContent('up to 4000 characters');
      expect(field()).toHaveValue(long);
      expect(field()).toHaveFocus();
      expect(fetchMock).not.toHaveBeenCalled();
      hanging();
      fireEvent.change(field(), { target: { value: long.slice(0, 4000) } });
      expect(screen.queryByRole('alert')).toBeNull();
      fireEvent.keyDown(field(), { key: 'Enter' });
      expect(asked()).toEqual(PART);
      act(() => chatSession().stop());
    });

    it('says that it is too long also while it waits in the field', () => {
      show();
      const long = `Left wall: ${'x'.repeat(3990)}`;
      act(() => useAskAiPhoto.setState({ photo: { data: '/9j/AAAA', width: 64, height: 48 } }));
      act(() => useAskAiStore.setState({ outgoing: { text: long, part: PART } }));
      expect(screen.getByRole('alert')).toHaveTextContent('up to 4000 characters');
      expect(field()).toHaveValue(long);
      expect(state().partOf(long)).toEqual(PART);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('waits while an answer runs, a photo is attached or the panel rests', () => {
      show();
      const waits = (): void => {
        send();
        expect(state()).toMatchObject({ outgoing: null, draft: QUESTION });
        act(() => state().setDraft(''));
      };
      act(() => useAskAiPhoto.setState({ photo: { data: '/9j/AAAA', width: 64, height: 48 } }));
      waits();
      act(() => useAskAiPhoto.setState({ photo: null }));
      act(() => useAskAiStore.setState({ resting: true }));
      waits();
      act(() => useAskAiStore.setState({ resting: false }));
      expect(fetchMock).not.toHaveBeenCalled();
      hanging();
      act(() => void chatSession().ask('First?', 'app/designer'));
      waits();
      expect(fetchMock).toHaveBeenCalledOnce();
      act(() => chatSession().stop());
    });
  });

  it.each(['', '/check '])(
    'keeps a text of 4,001 characters that starts with %j in the field, and sends 4,000',
    async (start) => {
      render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
      const field = screen.getByRole('textbox', { name: 'Your question' });
      expect(field).not.toHaveAttribute('maxlength');
      const long = start.padEnd(4001, 'x');
      fireEvent.change(field, { target: { value: long } });
      fireEvent.keyDown(field, { key: 'Enter' });
      expect(screen.getByRole('alert')).toHaveTextContent(
        'A question can have up to 4000 characters. Make it shorter.'
      );
      expect(field).toHaveValue(long);
      expect(fetchMock).not.toHaveBeenCalled();
      hanging();
      const longest = 'x'.repeat(4000);
      fireEvent.change(field, { target: { value: longest } });
      fireEvent.keyDown(field, { key: 'Enter' });
      await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
      expect(bodyOf(0)).toMatchObject({ question: longest });
      act(() => chatSession().stop());
    }
  );

  it('says how a question started, which an edit of the ready text keeps', async () => {
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, analyticsEnabled: true } });
    fetchMock.mockImplementation(() =>
      Promise.resolve(sse([['message', { content: [{ type: 'text', text: 'Like this.' }] }]]))
    );
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    const field = screen.getByRole('textbox', { name: 'Your question' });
    act(() => useAskAiStore.getState().prefill('My bin is too large.', 'warning'));
    fireEvent.change(field, { target: { value: 'My bin is too large. Split it?' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(bodyOf(0)).toMatchObject({ client: { from: 'warning' } }));
    await waitFor(() => expect(chatSession().busy()).toBe(false));
    fireEvent.change(field, { target: { value: 'And then?' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(bodyOf(1)).toMatchObject({ client: { from: 'typed' } }));
    await waitFor(() => expect(chatSession().busy()).toBe(false));
    act(() =>
      useAskAiStore.setState({
        outgoing: { text: 'Scoop: make it larger.', part: null, way: 'part' },
      })
    );
    await waitFor(() => expect(bodyOf(2)).toMatchObject({ client: { from: 'part' } }));
  });

  it('offers starter questions in an empty chat', () => {
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    expect(screen.getByText('Add a 1 × 1 bin for M3 screws to this layout.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveFocus();
  });

  it.each([
    ['layout', 'Ask about this layout'],
    ['designer', 'Ask about this bin'],
    ['baseplate', 'Ask about this baseplate'],
  ] as const)(
    'says in the empty field of the %s that it takes a question or a change',
    (mode, heading) => {
      render(<AskAiPanel variant="docked" mode={mode} onClose={() => undefined} />);
      expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveAttribute(
        'placeholder',
        'Ask or describe a change'
      );
      expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
    }
  );

  it('previews a change on the open layout, applies it as one undo step, and shows a label', async () => {
    const jump = vi.fn();
    const findControl = (label: string) => (label === 'Half-grid mode' ? jump : null);
    render(
      <AskAiPanel
        variant="docked"
        mode="layout"
        onClose={() => undefined}
        findControl={findControl}
      />
    );

    fetchMock.mockResolvedValueOnce(
      sse([
        ['message', { content: [call] }],
        [
          'step',
          { id: 'toolu_c', kind: 'change', state: 'waiting', label: 'x', key: 'proposeChanges' },
        ],
        ['pending', { calls: [{ id: 'toolu_c', name: 'propose_changes', input }], pending: {} }],
      ])
    );
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), {
      target: { value: 'Add M3 screws' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    const card = await screen.findByRole('group', { name: input.summary });
    expect(card).toHaveTextContent('Proposed change');
    expect(bodyOf(0)).toMatchObject({ op: 'ask', door: 'app', page: 'app/layout' });
    expect(card).toHaveTextContent('1 bin 1 × 1 × 3u');
    expect(card).toHaveTextContent('M3 screws');
    expect(screen.getByRole('img', { name: 'The layout after the changes' })).toBeInTheDocument();

    const before = useLayoutStore.getState().layout.bins.length;
    const undoBefore = useHistoryStore.getState().past.length;
    fetchMock.mockResolvedValueOnce(
      sse([
        [
          'message',
          {
            content: [
              { type: 'text', text: 'Added. Turn on [[ui:Half-grid mode]] for half bins.' },
            ],
          },
        ],
        [
          'done',
          {
            turn: {
              question: 'Add M3 screws',
              page: 'app/layout',
              locale: 'en',
              signature: 'a'.repeat(64),
            },
          },
        ],
      ])
    );
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));

    const label = await screen.findByRole('button', { name: 'Half-grid mode' });
    expect(useLayoutStore.getState().layout.bins).toHaveLength(before + 1);
    expect(useHistoryStore.getState().past).toHaveLength(undoBefore + 1);
    expect(bodyOf(1)).toMatchObject({
      op: 'resume',
      door: 'app',
      results: [{ callId: 'toolu_c', status: 'shared', data: { outcome: 'applied' } }],
    });
    expect(screen.getByRole('button', { name: 'Prepared changes' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Applied' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    fireEvent.click(label);
    expect(jump).toHaveBeenCalledOnce();
  });

  it('follows a notice to the end of the chat, as it follows an answer', async () => {
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    const scroller = document.querySelector<HTMLElement>('[data-keep-scroll]');
    if (!scroller) throw new Error('no scroller');
    let height = 500;
    let top = 0;
    Object.defineProperty(scroller, 'clientHeight', { get: () => 400 });
    Object.defineProperty(scroller, 'scrollHeight', { get: () => height });
    Object.defineProperty(scroller, 'scrollTop', {
      get: () => top,
      set: (value: number) => {
        top = Math.min(value, height - 400);
      },
    });
    let fail: (error: Error) => void = () => undefined;
    fetchMock.mockReturnValueOnce(
      new Promise<Response>((_, reject) => {
        fail = reject;
      })
    );
    let asked: Promise<unknown> = Promise.resolve();
    await act(async () => {
      asked = chatSession().ask('Q?', 'app/layout');
      await Promise.resolve();
    });
    expect(top).toBe(100);
    height = 600;
    await act(async () => {
      fail(new Error('down'));
      await asked;
    });
    expect(screen.getByText(/Ask AI did not answer/)).toBeInTheDocument();
    expect(top).toBe(200);
  });

  it('keeps the end of the chat in view when the question field takes room from it', () => {
    const resized: (() => void)[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(onResize: () => void) {
          resized.push(onResize);
        }
        observe(): void {}
        disconnect(): void {}
      }
    );
    let clientHeight = 400;
    let top = 600;
    const heights = vi
      .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
      .mockImplementation(() => clientHeight);
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    const scroller = document.querySelector<HTMLElement>('[data-keep-scroll]');
    if (!scroller) throw new Error('no scroller');
    Object.defineProperty(scroller, 'scrollHeight', { get: () => 1000 });
    Object.defineProperty(scroller, 'scrollTop', {
      get: () => top,
      set: (value: number) => {
        top = Math.min(value, 1000 - clientHeight);
      },
    });
    clientHeight = 340;
    for (const onResize of resized) onResize();
    expect(top).toBe(660);
    // A reader who scrolled up to read stays there.
    top = 100;
    clientHeight = 300;
    for (const onResize of resized) onResize();
    expect(top).toBe(100);
    heights.mockRestore();
    vi.unstubAllGlobals();
  });

  it('runs /help in the app, and names a command that it does not know', () => {
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(field, { target: { value: '/help' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    const card = screen.getByRole('region', { name: 'What Ask AI can do here' });
    expect(field).toHaveValue('');
    // In a new chat the card takes the place of the start text, which says the same.
    expect(screen.queryByRole('heading', { name: 'Ask about this layout' })).toBeNull();
    within(card).getByRole('button', { name: 'Close' }).focus();
    fireEvent.click(within(card).getByRole('button', { name: 'Close' }));
    expect(screen.getByRole('heading', { name: 'Ask about this layout' })).toBeInTheDocument();
    expect(field).toHaveFocus();
    fireEvent.change(field, { target: { value: '/wipe' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.getByRole('alert')).toHaveTextContent('There is no /wipe command here.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('names the part of the tool on screen as the reader asks, from the adapter', async () => {
    let section = 'app/designer/shape';
    const adapter = { place: () => section, openDesign: () => null };
    render(
      <AskAiPanel variant="docked" mode="designer" onClose={() => undefined} adapter={adapter} />
    );
    section = 'app/designer/interior';
    fetchMock.mockResolvedValueOnce(
      sse([['message', { content: [{ type: 'text', text: 'Like this.' }] }]])
    );
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(field, { target: { value: 'How deep?' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await screen.findAllByText('How deep?');
    expect(bodyOf(0)).toMatchObject({ page: 'app/designer/interior' });
  });

  it("fits the starters to the tool's situation, and runs its checks from the fix starter", async () => {
    useAskAiPrefs.setState({ readsAlways: true });
    useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, analyticsEnabled: true } });
    const finding: CheckFinding = { code: 'binsOverlap', severity: 'problem', count: 2 };
    const adapter = {
      place: () => 'app/layout',
      openDesign: () => null,
      check: vi.fn(() => Promise.resolve([finding])),
      situation: { subscribe: () => () => undefined, get: () => 'stash' as const },
    };
    render(
      <AskAiPanel variant="docked" mode="layout" onClose={() => undefined} adapter={adapter} />
    );
    fetchMock.mockResolvedValueOnce(
      sse([['message', { content: [{ type: 'text', text: 'Two bins overlap.' }] }]])
    );
    const stash = 'Find room on the grid for the bins in my stash.';
    expect(screen.queryByRole('button', { name: stash })).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: stash })).toBeInTheDocument();
    const fix = 'Fix 1 problem in this layout.';
    fireEvent.click(await screen.findByRole('button', { name: fix }, { timeout: 3000 }));
    await screen.findAllByText(`/check ${fix}`);
    // The click checks again, because the work can change after the starter shows.
    expect(adapter.check).toHaveBeenCalledTimes(2);
    expect(bodyOf(0)).toMatchObject({
      question: `/check ${fix}`,
      client: { from: 'suggestion', starter: 'fix' },
      command: { name: 'check', mode: 'layout', findings: [finding] },
    });
  });

  describe('an example that needs a read', () => {
    const ADD = 'Add a 1 × 1 bin for M3 screws to this layout.';
    const adapter: AskAiAdapter = { place: () => 'app/layout', openDesign: () => null };
    const panel = (mode: AskAiMode = 'layout', own: AskAiAdapter = adapter) => (
      <AskAiPanel variant="docked" mode={mode} onClose={() => undefined} adapter={own} />
    );
    const card = () =>
      screen.queryByRole('group', { name: 'Ask AI wants to read your saved data' });
    const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    const pick = async (name: string) =>
      fireEvent.click(await screen.findByRole('button', { name }));
    const field = () => screen.getByRole('textbox', { name: 'Your question' });
    const says = (text: string) =>
      sse([
        ['message', { content: [{ type: 'text', text }] }],
        [
          'done',
          { turn: { question: ADD, page: 'app/layout', locale: 'en', signature: 'b'.repeat(64) } },
        ],
      ]);
    const readFirst = () => {
      const read = { id: 'toolu_r', name: 'read_my_settings', input: {} };
      return sse([
        ['message', { content: [{ type: 'tool_use', ...read }] }],
        ['step', { id: read.id, kind: 'yours', state: 'waiting', label: 'x', key: 'readSettings' }],
        ['pending', { calls: [read], pending: {} }],
      ]);
    };

    it('asks for the permission at the click, with no request and no list of reads', async () => {
      render(panel());
      await pick(ADD);
      expect(card()).toHaveTextContent(/Your permission also covers your other layouts/);
      expect(within(card() as HTMLElement).getByRole('link')).toHaveAttribute(
        'href',
        '/docs/introduction/your-data#ask-ai'
      );
      expect(card()).not.toHaveTextContent(/To answer, it needs this|What it shares/);
      expect(within(card() as HTMLElement).queryByRole('list')).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each([
      ['Allow for this chat', { readsChat: true, readsAlways: false }],
      ['Always allow', { readsChat: false, readsAlways: true }],
    ])('sends the request after %s, and its reads show no second card', async (button, saved) => {
      useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, analyticsEnabled: true } });
      render(panel());
      await pick(ADD);
      fetchMock.mockResolvedValueOnce(readFirst()).mockResolvedValueOnce(says('Fine.'));
      screen.getByRole('button', { name: button }).focus();
      press(button);
      expect(useAskAiPrefs.getState()).toMatchObject(saved);
      expect(card()).toBeNull();
      expect(field()).toHaveFocus();
      await screen.findByText('Fine.');
      expect(bodyOf(0)).toMatchObject({
        question: ADD,
        client: { from: 'suggestion', starter: 'add' },
      });
      expect(bodyOf(1)).toMatchObject({
        op: 'resume',
        results: [{ callId: 'toolu_r', status: 'shared' }],
      });
      expect(card()).toBeNull();
      expect(screen.getByText('Read your printer settings')).toBeInTheDocument();
    });

    it('puts the request in the field after Not now, and its answer asks as before', async () => {
      render(panel());
      fireEvent.change(field(), { target: { value: 'My own words' } });
      for (let click = 0; click < 2; click++) {
        await pick(ADD);
        screen.getByRole('button', { name: 'Not now' }).focus();
        press('Not now');
      }
      expect(card()).toBeNull();
      expect(field()).toHaveValue(`${ADD}\nMy own words`);
      expect(field()).toHaveFocus();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(useAskAiPrefs.getState()).toMatchObject({ readsChat: false, readsAlways: false });
      fetchMock.mockResolvedValueOnce(readFirst());
      fireEvent.keyDown(field(), { key: 'Enter' });
      await waitFor(() => expect(card()).toHaveTextContent('To answer, it needs this'));
      expect(fetchMock).toHaveBeenCalledOnce();
    });

    it.each([
      ['layout', 'Plan a drawer for pens, screws and tape.'],
      ['designer', 'Design a 2 × 2 bin with 4 compartments.'],
    ] as const)('sends the example of the %s that needs no read at once', async (mode, text) => {
      const situation = { subscribe: () => () => undefined, get: () => 'other' as const };
      render(panel(mode, { ...adapter, situation }));
      fetchMock.mockResolvedValueOnce(says('Fine.'));
      await pick(text);
      expect(card()).toBeNull();
      await screen.findByText('Fine.');
      expect(bodyOf(0)).toMatchObject({ question: text });
    });

    it('sends an example at once with reads allowed before', async () => {
      useAskAiPrefs.setState({ readsAlways: true });
      render(panel());
      fetchMock.mockResolvedValueOnce(says('Fine.'));
      await pick(ADD);
      expect(card()).toBeNull();
      await screen.findByText('Fine.');
    });

    it('ends the card on an edit, new text in the field and a tool switch', async () => {
      const { rerender } = render(panel());
      const ends: (() => void)[] = [
        () => fireEvent.change(field(), { target: { value: 'x' } }),
        () => act(() => useAskAiStore.getState().prefill('My bin is too large.', 'warning')),
        () => rerender(panel('designer')),
      ];
      for (const end of ends) {
        rerender(panel());
        await pick(ADD);
        expect(card()).not.toBeNull();
        end();
        expect(card()).toBeNull();
      }
      rerender(panel());
      expect(card()).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('keeps the card while the panel is closed, and ends it when the panel opens in another tool', async () => {
      const first = render(panel());
      await pick(ADD);
      first.unmount();
      const second = render(panel());
      expect(card()).not.toBeNull();
      second.unmount();
      const other = render(panel('designer'));
      expect(card()).toBeNull();
      other.unmount();
      render(panel());
      expect(card()).toBeNull();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('sends the example from a card that waited while the panel was closed', async () => {
      const { unmount } = render(panel());
      await pick(ADD);
      unmount();
      render(panel());
      fetchMock.mockResolvedValueOnce(says('Fine.'));
      press('Allow for this chat');
      expect(card()).toBeNull();
      await screen.findByText('Fine.');
      expect(bodyOf(0)).toMatchObject({
        question: ADD,
        client: { from: 'suggestion', starter: 'add' },
      });
    });

    it('runs the checks of a fix request after the permission', async () => {
      const found = (count: number): CheckFinding => ({
        code: 'binsOverlap',
        severity: 'problem',
        count,
      });
      let count = 1;
      const check = vi.fn(() => Promise.resolve([found(count)]));
      render(panel('layout', { ...adapter, check }));
      const fix = 'Fix 1 problem in this layout.';
      fireEvent.click(await screen.findByRole('button', { name: fix }, { timeout: 3000 }));
      const before = check.mock.calls.length;
      expect(card()).not.toBeNull();
      count = 2;
      fetchMock.mockResolvedValueOnce(says('Fine.'));
      press('Allow for this chat');
      await screen.findByText('Fine.');
      expect(check).toHaveBeenCalledTimes(before + 1);
      expect(bodyOf(0)).toMatchObject({
        question: `/check ${fix}`,
        command: { findings: [found(2)] },
      });
    });

    it('asks for the photo permission after the read permission', async () => {
      act(() => useAskAiPhoto.setState({ photo: { data: '/9j/AAAA', width: 64, height: 48 } }));
      render(panel());
      await pick(ADD);
      press('Allow for this chat');
      expect(card()).toBeNull();
      expect(screen.getByRole('group', { name: /photos that you send/ })).toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  it('sends why an answer was bad on its trace, and shows no thumbs with Help improve off', async () => {
    const traceId = '00000000-0000-4000-8000-000000000002';
    fetchMock.mockResolvedValueOnce(
      sse([
        ['start', { traceId }],
        ['message', { content: [{ type: 'text', text: 'Use a 2x3 bin.' }] }],
        [
          'done',
          { turn: { question: 'Q?', page: 'app/layout', locale: 'en', signature: 'a'.repeat(64) } },
        ],
      ])
    );
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    await act(() => chatSession().ask('Q?', 'app/layout'));
    fireEvent.click(await screen.findByRole('button', { name: 'Bad answer' }));
    expect(bodyOf(1)).toMatchObject({ op: 'feedback', traceId, value: -1, analytics: true });
    expect(bodyOf(1)).not.toHaveProperty('reason');
    fireEvent.click(screen.getByRole('button', { name: 'Wrong' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Add a note (optional)' }), {
      target: { value: 'My drawer is 3 wide.' },
    });
    // The first send meets the hourly limit: the card says so and keeps the note.
    fetchMock.mockResolvedValueOnce(new Response('{}', { status: 429 }));
    fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Your feedback did not arrive.');
    fireEvent.click(screen.getByRole('button', { name: 'Send feedback' }));
    expect(await screen.findByText(/^Thanks\./)).toBeInTheDocument();
    for (const call of [2, 3]) {
      expect(bodyOf(call)).toMatchObject({
        op: 'feedback',
        traceId,
        value: -1,
        reason: 'wrong',
        note: 'My drawer is 3 wide.',
      });
    }
    expect(fetchMock).toHaveBeenCalledTimes(4);
    act(() =>
      useSettingsStore.setState({ settings: { ...DEFAULT_SETTINGS, analyticsEnabled: false } })
    );
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Bad answer' })).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('runs the tool checks for /check and sends their findings with the question', async () => {
    const finding: CheckFinding = {
      code: 'pieceOverBed',
      severity: 'problem',
      count: 1,
      names: ['A1'],
    };
    const adapter = {
      place: () => 'app/baseplate',
      openDesign: () => null,
      check: vi.fn(() => Promise.resolve([finding])),
    };
    render(
      <AskAiPanel variant="docked" mode="baseplate" onClose={() => undefined} adapter={adapter} />
    );
    fetchMock.mockResolvedValueOnce(
      sse([['message', { content: [{ type: 'text', text: 'One piece is too big.' }] }]])
    );
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(field, { target: { value: '/check' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await screen.findAllByText('/check');
    expect(adapter.check).toHaveBeenCalledOnce();
    expect(bodyOf(0)).toMatchObject({
      question: '/check',
      command: { name: 'check', mode: 'baseplate', findings: [finding] },
    });
  });

  describe('a /check that finds nothing', () => {
    const clean = 'No problems found in this bin.';
    const checkBin = (
      extra: Partial<AskAiAdapter> = {},
      check: () => Promise<CheckFinding[]> = () => Promise.resolve([])
    ): HTMLElement => {
      const adapter = { place: () => 'app/designer', openDesign: () => null, check, ...extra };
      render(
        <AskAiPanel variant="docked" mode="designer" onClose={() => undefined} adapter={adapter} />
      );
      const field = screen.getByRole('textbox', { name: 'Your question' });
      fireEvent.change(field, { target: { value: '/check' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      return field;
    };

    it('answers in the app: no request, no question of the day, and a count with no text', async () => {
      const field = checkBin();
      expect(await screen.findByText(new RegExp(clean))).toHaveTextContent('The checks looked at');
      expect(screen.getAllByText('/check').length).toBeGreaterThan(0);
      expect(field).toHaveValue('');
      expect(fetchMock).not.toHaveBeenCalled();
      expect(trackAskAiCheckClean).toHaveBeenCalledExactlyOnceWith('designer', 'typed');
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    });

    it('asks Ask AI when the tool shows a failed build or a warning, or a photo goes with it', async () => {
      hanging();
      checkBin({ onScreen: () => 'failedBuild' });
      await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
      expect(bodyOf(0)).toMatchObject({ command: { name: 'check', findings: [] } });
      act(() => chatSession().newChat());
      await waitFor(() => expect(chatSession().busy()).toBe(false));
      cleanup();
      hanging();
      useAskAiPrefs.setState({ photosAllowed: true });
      useAskAiPhoto.setState({ photo: { data: '/9j/AAAA', width: 64, height: 48 } });
      checkBin();
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      expect(screen.queryByText(new RegExp(clean))).not.toBeInTheDocument();
      expect(trackAskAiCheckClean).not.toHaveBeenCalled();
      act(() => chatSession().newChat());
    });

    it('keeps the command in the field while a card of the chat sends its answer', async () => {
      const busy = vi.spyOn(chatSession(), 'answerHere').mockReturnValue(false);
      const field = checkBin();
      await waitFor(() => expect(busy).toHaveBeenCalledOnce());
      expect(field).toHaveValue('/check');
      expect(trackAskAiCheckClean).not.toHaveBeenCalled();
      busy.mockRestore();
    });
  });

  it('drops a check that ends after New chat, and sends nothing', async () => {
    let finish: (findings: CheckFinding[]) => void = () => undefined;
    const adapter = {
      place: () => 'app/layout',
      openDesign: () => null,
      check: vi.fn(() => new Promise<CheckFinding[]>((resolve) => (finish = resolve))),
    };
    useAskAiPrefs.getState().allowReadsForChat();
    fetchMock.mockResolvedValueOnce(
      sse([['message', { content: [{ type: 'text', text: 'Hi.' }] }]])
    );
    render(
      <AskAiPanel variant="docked" mode="layout" onClose={() => undefined} adapter={adapter} />
    );
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(field, { target: { value: 'Hello?' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await screen.findAllByText('Hello?');
    fireEvent.change(field, { target: { value: '/check' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.click(screen.getAllByRole('button', { name: 'New chat' })[0]);
    finish([{ code: 'binsInStash', severity: 'warning', count: 1, names: ['Spare'] }]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('says when there is nothing to check here, and sends nothing', async () => {
    const adapter = {
      place: () => 'app/designer',
      openDesign: () => null,
      check: vi.fn(() => Promise.reject(new CheckUnavailable())),
    };
    render(
      <AskAiPanel variant="docked" mode="designer" onClose={() => undefined} adapter={adapter} />
    );
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(field, { target: { value: '/check' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(await screen.findByRole('alert')).toHaveTextContent('There is nothing to check here');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('drops a check that a newer question passes', async () => {
    let finish: (findings: CheckFinding[]) => void = () => undefined;
    const adapter = {
      place: () => 'app/layout',
      openDesign: () => null,
      check: vi.fn(() => new Promise<CheckFinding[]>((resolve) => (finish = resolve))),
    };
    fetchMock.mockResolvedValueOnce(
      sse([['message', { content: [{ type: 'text', text: 'Hi.' }] }]])
    );
    render(
      <AskAiPanel variant="docked" mode="layout" onClose={() => undefined} adapter={adapter} />
    );
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(field, { target: { value: '/check' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.change(field, { target: { value: 'Hello?' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await screen.findAllByText('Hello?');
    finish([]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('says when the checks could not run, and sends nothing', async () => {
    const adapter = {
      place: () => 'app/layout',
      openDesign: () => null,
      check: vi.fn(() => Promise.reject(new Error('offline'))),
    };
    render(
      <AskAiPanel variant="docked" mode="layout" onClose={() => undefined} adapter={adapter} />
    );
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(field, { target: { value: '/check' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(await screen.findByRole('alert')).toHaveTextContent('The checks could not run');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  describe('Retry on a /check', () => {
    const stale: CheckFinding = { code: 'plateOverDrawer', severity: 'problem', mm: 252 };
    const turn = { question: '/check', page: 'app/baseplate', locale: 'en', v: 2 };
    const reply = () =>
      fetchMock.mockResolvedValueOnce(
        sse([
          ['message', { content: [{ type: 'text', text: 'The plate is too big.' }] }],
          ['done', { turn: { ...turn, signature: 'c'.repeat(64) } }],
        ])
      );

    async function checked(check: () => Promise<CheckFinding[]>): Promise<void> {
      const adapter = { place: () => 'app/baseplate', openDesign: () => null, check };
      render(
        <AskAiPanel variant="docked" mode="baseplate" onClose={() => undefined} adapter={adapter} />
      );
      reply();
      const field = screen.getByRole('textbox', { name: 'Your question' });
      fireEvent.change(field, { target: { value: '/check' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      await screen.findByText('The plate is too big.');
    }

    it('runs the checks again, so the findings are of the tool as it is now', async () => {
      const now: CheckFinding = { ...stale, mm: 4 };
      const check = vi
        .fn<() => Promise<CheckFinding[]>>()
        .mockResolvedValueOnce([stale])
        .mockResolvedValueOnce([now]);
      await checked(check);
      reply();
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      expect(check).toHaveBeenCalledTimes(2);
      expect(bodyOf(1)).toMatchObject({
        question: '/check',
        command: { name: 'check', mode: 'baseplate', findings: [now] },
      });
    });

    it('answers in the app when the checks find nothing now, and keeps the earlier answer', async () => {
      const check = vi
        .fn<() => Promise<CheckFinding[]>>()
        .mockResolvedValueOnce([stale])
        .mockResolvedValueOnce([]);
      await checked(check);
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(await screen.findByText(/No problems found in this baseplate/)).toBeInTheDocument();
      expect(screen.getByText('The plate is too big.')).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('sends a question with a photo again, also when the checks find nothing now', async () => {
      const check = vi
        .fn<() => Promise<CheckFinding[]>>()
        .mockResolvedValueOnce([stale])
        .mockResolvedValueOnce([]);
      useAskAiPrefs.setState({ photosAllowed: true });
      useAskAiPhoto.setState({ photo: { data: '/9j/AAAA', width: 64, height: 48 } });
      await checked(check);
      reply();
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      expect(bodyOf(1)).toMatchObject({ command: { findings: [] }, photo: {} });
    });

    it('asks nothing and says so when the checks cannot run now', async () => {
      const check = vi
        .fn<() => Promise<CheckFinding[]>>()
        .mockResolvedValueOnce([stale])
        .mockRejectedValueOnce(new Error('offline'));
      await checked(check);
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      expect(await screen.findByRole('alert')).toHaveTextContent('The checks could not run');
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(screen.getByText('The plate is too big.')).toBeInTheDocument();
    });

    it('clears the error of a failed Retry when a later Retry runs', async () => {
      const check = vi
        .fn<() => Promise<CheckFinding[]>>()
        .mockResolvedValueOnce([stale])
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValueOnce([stale]);
      await checked(check);
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await screen.findByRole('alert');
      reply();
      fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      expect(screen.queryByRole('alert')).toBeNull();
      expect(bodyOf(1)).toMatchObject({ command: { name: 'check', findings: [stale] } });
    });
  });

  it('asks before reads again after New chat, unless the reader chose Always allow', async () => {
    useAskAiPrefs.getState().allowReadsForChat();
    fetchMock.mockResolvedValueOnce(
      sse([['message', { content: [{ type: 'text', text: 'Hi.' }] }]])
    );
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(field, { target: { value: 'Hello?' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await screen.findAllByText('Hello?');
    fireEvent.click(screen.getAllByRole('button', { name: 'New chat' })[0]);
    expect(useAskAiPrefs.getState().readsChat).toBe(false);
  });

  it('sends /plan with its drawer, and says what it needs without a size', async () => {
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(field, { target: { value: '/plan spices' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.getByRole('alert')).toHaveTextContent('Give the drawer size after /plan');
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(
      sse([['message', { content: [{ type: 'text', text: 'Planned.' }] }]])
    );
    fireEvent.change(field, { target: { value: '/plan 6x4 screws' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await screen.findAllByText('/plan 6x4 screws');
    expect(bodyOf(0)).toMatchObject({
      question: '/plan 6x4 screws',
      command: { name: 'plan', width: 6, depth: 4, unit: 'u', holds: 'screws' },
    });
  });

  it('holds the question of a scan from the first paint, while the photo of the scan is on the way', () => {
    const question = 'Cut a pocket for each tool in this scan.';
    useAskAiPrefs.setState({ photosAllowed: true });
    useAskAiStore.setState({
      draft: question,
      scan: {
        file: new Blob(['scan']),
        scene: { shapes: [], units: 'mm', card: null, grid: null, reference: null },
        width: 1280,
        height: 960,
      },
    });

    render(<AskAiPanel variant="docked" mode="designer" onClose={() => undefined} />);
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(useAskAiStore.getState().scan).toBeNull();
    expect(useAskAiPhoto.getState().preparing).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(field).toHaveValue(question);
  });

  it('asks once on this device before a photo goes, then sends it with its question', async () => {
    const photo = { data: '/9j/AAAA', width: 640, height: 480 };
    useAskAiPrefs.setState({ photosAllowed: false });
    useAskAiPhoto.setState({ photo, preparing: true });
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(field, { target: { value: 'What is this tool?' } });
    // A photo that is still being made ready holds the question back.
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.queryByRole('group', { name: /photos that you send/ })).not.toBeInTheDocument();
    act(() => useAskAiPhoto.setState({ preparing: false }));
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(fetchMock).not.toHaveBeenCalled();
    const card = screen.getByRole('group', { name: 'Ask AI sees the photos that you send' });
    // The card asks in the chat and leaves the focus in the field.
    expect(card).toBeInTheDocument();
    expect(field).toHaveFocus();
    expect(field).toHaveValue('What is this tool?');
    // An edit ends the card; Send shows it again.
    fireEvent.change(field, { target: { value: 'What is this tool?!' } });
    expect(screen.queryByRole('group', { name: /photos that you send/ })).not.toBeInTheDocument();
    fireEvent.change(field, { target: { value: 'What is this tool?' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(field).toHaveValue('What is this tool?');
    expect(useAskAiPhoto.getState().photo).toEqual(photo);
    expect(useAskAiPrefs.getState().photosAllowed).toBe(false);

    fetchMock.mockImplementation(() =>
      Promise.resolve(sse([['message', { content: [{ type: 'text', text: 'A caliper.' }] }]]))
    );
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Send photos to Ask AI' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(bodyOf(0)).toMatchObject({
      question: 'What is this tool?',
      photo: { mediaType: 'image/jpeg', data: '/9j/AAAA' },
    });
    expect(useAskAiPrefs.getState().photosAllowed).toBe(true);
    expect(useAskAiPhoto.getState().photo).toBeNull();
    expect(screen.queryByRole('group', { name: /photos that you send/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: 'Your photo' })).toHaveLength(1);

    useAskAiPhoto.setState({ photo });
    fireEvent.change(field, { target: { value: 'And this one?' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(bodyOf(1)).toMatchObject({ question: 'And this one?', photo: { data: '/9j/AAAA' } });
  });

  describe('the length of the longest tool in a photo', () => {
    const photo = { data: '/9j/AAAA', width: 640, height: 480 };
    const line = 'The longest tool in the photo is 152.4 mm long.';
    function ready(
      length: string,
      question = 'Cut a pocket for each tool.',
      beforeSend?: () => void
    ): HTMLElement {
      useAskAiPrefs.setState({ photosAllowed: true });
      act(() => {
        useAskAiPhoto.getState().remove();
        useAskAiPhoto.setState({ photo });
      });
      render(<AskAiPanel variant="docked" mode="designer" onClose={() => undefined} />);
      fireEvent.change(screen.getByRole('textbox', { name: /^Length of the longest tool/ }), {
        target: { value: length },
      });
      beforeSend?.();
      const field = screen.getByRole('textbox', { name: 'Your question' });
      fireEvent.change(field, { target: { value: question } });
      fireEvent.keyDown(field, { key: 'Enter' });
      return field;
    }

    it('goes with the question, where the reader sees it', async () => {
      hanging();
      ready('152,4');
      await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
      expect(bodyOf(0)).toMatchObject({
        question: `Cut a pocket for each tool.\n\n${line}`,
        photo: { data: '/9j/AAAA' },
      });
      expect(screen.getAllByText(new RegExp(line)).length).toBeGreaterThan(0);
      act(() => chatSession().newChat());
    });

    it('goes in mm too when the reader types it in inches', async () => {
      act(() => setMeasureUnit('in'));
      hanging();
      ready('6');
      await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
      expect(bodyOf(0)).toMatchObject({
        question:
          'Cut a pocket for each tool.\n\nThe longest tool in the photo is 6 in (152.4 mm) long.',
      });
      act(() => chatSession().newChat());
    });

    it('sends the length that the field shows when the unit changes before the question goes', async () => {
      act(() => setMeasureUnit('in'));
      hanging();
      ready('6.5', undefined, () => {
        act(() => setMeasureUnit('mm'));
        expect(
          screen.getByRole('textbox', { name: 'Length of the longest tool (mm)' })
        ).toHaveValue('165.1');
      });
      await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
      expect(bodyOf(0)).toMatchObject({
        question: 'Cut a pocket for each tool.\n\nThe longest tool in the photo is 165.1 mm long.',
      });
      act(() => chatSession().newChat());
    });

    it('is optional: an empty field adds nothing', async () => {
      hanging();
      ready(' ');
      await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
      expect(bodyOf(0)).toMatchObject({ question: 'Cut a pocket for each tool.' });
      act(() => chatSession().newChat());
    });

    it.each(['0', 'long', '-3', '1001'])('holds the question for the length %s', (length) => {
      const field = ready(length);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(field).toHaveValue('Cut a pocket for each tool.');
      const lengthField = screen.getByRole('textbox', { name: /^Length of the longest tool/ });
      expect(lengthField).toHaveFocus();
      expect(lengthField).toHaveAccessibleDescription(/from 1 to 1000/);
      expect(screen.getAllByText(/from 1 to 1000/)).toHaveLength(1);
      expect(useAskAiPhoto.getState()).toMatchObject({ photo, length: { text: length } });
      fireEvent.change(lengthField, { target: { value: '150' } });
      expect(screen.queryByText(/from 1 to 1000/)).not.toBeInTheDocument();
    });

    it('counts toward the length that a question may have', () => {
      const field = ready('152.4', 'x'.repeat(3990));
      expect(fetchMock).not.toHaveBeenCalled();
      expect(field).toHaveValue('x'.repeat(3990));
      expect(screen.getByRole('alert')).toHaveTextContent(String(4000 - line.length - 2));
    });

    it('takes its warning away with the photo, or with a newer photo', () => {
      const attach = vi.spyOn(useAskAiPhoto.getState(), 'attach').mockResolvedValue();
      const field = ready('152.4', 'x'.repeat(3990));
      expect(screen.getByRole('alert')).toBeInTheDocument();
      fireEvent.paste(field, {
        clipboardData: {
          files: [new File(['x'], 'tools.jpg', { type: 'image/jpeg' })],
          getData: () => '',
        },
      });
      expect(attach).toHaveBeenCalledOnce();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      attach.mockRestore();
      fireEvent.keyDown(field, { key: 'Enter' });
      expect(screen.getByRole('alert')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Remove the photo' }));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(field).toHaveValue('x'.repeat(3990));
    });

    it('goes back to its field when the session does not take the question', async () => {
      const ask = vi.spyOn(chatSession(), 'ask').mockResolvedValue(false);
      const field = ready('152.4');
      await waitFor(() => expect(useAskAiPhoto.getState().photo).toEqual(photo));
      expect(ask.mock.calls[0]?.[0]).toContain(line);
      expect(field).toHaveValue('Cut a pocket for each tool.');
      expect(useAskAiPhoto.getState().length.text).toBe('152.4');
      ask.mockRestore();
    });
  });

  describe('a file that a person drags onto the panel', () => {
    const jpg = new File(['x'], 'tools.jpg', { type: 'image/jpeg' });
    const text = new File(['x'], 'notes.txt', { type: 'text/plain' });
    const carrying = (...files: File[]) => ({
      dataTransfer: {
        files,
        types: ['Files'],
        items: files.map(({ type }) => ({ kind: 'file', type })),
        dropEffect: 'none',
      },
    });
    const panel = () => screen.getByRole('region', { name: 'Ask AI' });
    const box = () =>
      screen.getByRole('textbox', { name: 'Your question' }).closest('[data-focus-ring]');
    const spyAttach = () =>
      vi.spyOn(useAskAiPhoto.getState(), 'attach').mockImplementation(() => {
        useAskAiPhoto.setState({ photo: { data: '/9j/AAAA', width: 64, height: 48 } });
        return Promise.resolve();
      });
    let attach: ReturnType<typeof spyAttach>;

    beforeEach(() => {
      attach = spyAttach();
      return () => attach.mockRestore();
    });

    const show = () =>
      render(<AskAiPanel variant="docked" mode="designer" onClose={() => undefined} />);

    it('adds the first photo of a drop, and asks for the permission before it goes out', () => {
      show();
      const png = new File(['x'], 'more.png', { type: 'image/png' });
      const drop = createEvent.drop(panel(), carrying(text, jpg, png));
      fireEvent(panel(), drop);
      expect(drop.defaultPrevented).toBe(true);
      expect(attach).toHaveBeenCalledExactlyOnceWith(jpg);
      expect(screen.getByRole('img', { name: 'Your photo' })).toBeInTheDocument();

      const field = screen.getByRole('textbox', { name: 'Your question' });
      fireEvent.change(field, { target: { value: 'make a pocket for these pliers' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      expect(screen.getByRole('group', { name: /photos that you send/ })).toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('lets no photo of its own be dragged, which would drop as a new photo', () => {
      hanging();
      show();
      fireEvent.drop(panel(), carrying(jpg));
      const field = screen.getByRole('textbox', { name: 'Your question' });
      fireEvent.change(field, { target: { value: 'What is this?' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      const shown = screen.getAllByRole('img', { name: 'Your photo' });
      expect(shown).toHaveLength(2);
      for (const img of shown) expect(img).toHaveAttribute('draggable', 'false');
      fireEvent.click(screen.getByRole('button', { name: 'Send photos to Ask AI' }));
      expect(screen.getByRole('img', { name: 'Your photo' })).toHaveAttribute('draggable', 'false');
    });

    it('marks the question field while a photo is over the panel', () => {
      show();
      expect(box()).not.toHaveClass('border-accent');
      fireEvent.dragOver(panel(), carrying(jpg));
      expect(box()).toHaveClass('border-accent');
      const leaveTo = (relatedTarget: Element | null) =>
        fireEvent(
          panel(),
          Object.defineProperty(createEvent.dragLeave(panel()), 'relatedTarget', {
            value: relatedTarget,
          })
        );
      leaveTo(box());
      expect(box()).toHaveClass('border-accent');
      leaveTo(document.body);
      expect(box()).not.toHaveClass('border-accent');
      fireEvent.dragOver(panel(), carrying(jpg));
      fireEvent.drop(panel(), carrying(jpg));
      expect(box()).not.toHaveClass('border-accent');
    });

    it('claims a file that is not a photo, and changes nothing in the chat', () => {
      show();
      const over = createEvent.dragOver(panel(), carrying(text));
      fireEvent(panel(), over);
      const drop = createEvent.drop(panel(), carrying(text));
      fireEvent(panel(), drop);
      expect([over.defaultPrevented, drop.defaultPrevented]).toEqual([true, true]);
      expect(box()).not.toHaveClass('border-accent');
      expect(attach).not.toHaveBeenCalled();
    });

    it('leaves a drag of text to the question field', () => {
      show();
      const field = screen.getByRole('textbox', { name: 'Your question' });
      const words = { dataTransfer: { files: [], items: [], types: ['text/plain'] } };
      const over = createEvent.dragOver(field, words);
      fireEvent(field, over);
      const drop = createEvent.drop(field, words);
      fireEvent(field, drop);
      expect([over.defaultPrevented, drop.defaultPrevented]).toEqual([false, false]);
    });

    it('takes a HEIC photo that came with no type', () => {
      show();
      const heic = new File(['x'], 'IMG_4890.HEIC', { type: '' });
      fireEvent.drop(panel(), carrying(heic));
      expect(attach).toHaveBeenCalledExactlyOnceWith(heic);
    });

    it('adds no photo while Ask AI rests, and the browser does not open it', () => {
      useAskAiStore.setState({ resting: true });
      show();
      expect(screen.queryByRole('textbox', { name: 'Your question' })).not.toBeInTheDocument();
      const over = createEvent.dragOver(panel(), carrying(jpg));
      fireEvent(panel(), over);
      const drop = createEvent.drop(panel(), carrying(jpg));
      fireEvent(panel(), drop);
      expect([over.defaultPrevented, drop.defaultPrevented]).toEqual([true, true]);
      expect(attach).not.toHaveBeenCalled();
    });
  });

  it('holds the photo card while an answer streams, and ends it on a tool switch or New chat', async () => {
    useAskAiPhoto.setState({ photo: { data: '/9j/AAAA', width: 64, height: 48 } });
    const { rerender } = render(
      <AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />
    );
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(field, { target: { value: 'What is this tool?' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    const send = screen.getByRole('button', { name: 'Send photos to Ask AI' });
    // An Apply in flight holds the session with no answer live yet: Send keeps the card.
    const busy = vi.spyOn(chatSession(), 'busy').mockReturnValue(true);
    fireEvent.click(send);
    busy.mockRestore();
    expect(useAskAiPrefs.getState().photosAllowed).toBe(false);
    expect(screen.getByRole('group', { name: /photos that you send/ })).toBeInTheDocument();
    hanging();
    act(() => void chatSession().ask('Something else?', 'app/layout'));
    expect(send).toBeDisabled();
    fireEvent.click(send);
    expect(field).toHaveValue('What is this tool?');
    expect(useAskAiPrefs.getState().photosAllowed).toBe(false);
    act(() => chatSession().stop());
    await waitFor(() => expect(chatSession().busy()).toBe(false));
    rerender(<AskAiPanel variant="docked" mode="designer" onClose={() => undefined} />);
    expect(screen.queryByRole('group', { name: /photos that you send/ })).not.toBeInTheDocument();
    rerender(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    expect(screen.queryByRole('group', { name: /photos that you send/ })).not.toBeInTheDocument();
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.getByRole('group', { name: /photos that you send/ })).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'New chat' })[0]);
    expect(screen.queryByRole('group', { name: /photos that you send/ })).not.toBeInTheDocument();
  });

  it('runs /check again after the photo card, so the findings are of the tool as it is then', async () => {
    const finding = (count: number): CheckFinding => ({
      code: 'pieceOverBed',
      severity: 'problem',
      count,
      names: [],
    });
    let over = 1;
    const check = () => Promise.resolve([finding(over)]);
    const adapter = { place: () => 'app/baseplate', openDesign: () => null, check };
    useAskAiPhoto.setState({ photo: { data: '/9j/AAAA', width: 64, height: 48 } });
    render(
      <AskAiPanel variant="docked" mode="baseplate" onClose={() => undefined} adapter={adapter} />
    );
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(field, { target: { value: '/check' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    const send = await screen.findByRole('button', { name: 'Send photos to Ask AI' });
    // The question waits in the field, so a card that goes without a send loses nothing.
    expect(field).toHaveValue('/check');
    over = 2;
    fireEvent.click(send);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(bodyOf(0)).toMatchObject({ command: { findings: [finding(2)] }, photo: {} });
  });

  it('puts the question and the photo back when the session does not take the question', async () => {
    const photo = { data: '/9j/AAAA', width: 64, height: 48 };
    useAskAiPrefs.setState({ photosAllowed: true });
    useAskAiPhoto.setState({ photo });
    let refuse: (taken: boolean) => void = () => undefined;
    const ask = vi
      .spyOn(chatSession(), 'ask')
      .mockImplementation(() => new Promise<boolean>((resolve) => (refuse = resolve)));
    try {
      render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
      const field = screen.getByRole('textbox', { name: 'Your question' });
      fireEvent.change(field, { target: { value: 'What is this tool?' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      expect(field).toHaveValue('');
      expect(useAskAiPhoto.getState().photo).toBeNull();
      // Stop during the compaction before an ask ends it with no exchange.
      await act(async () => refuse(false));
      expect(field).toHaveValue('What is this tool?');
      expect(useAskAiPhoto.getState().photo).toEqual(photo);

      // A newer edit and a newer pick stay as the reader left them.
      fireEvent.keyDown(field, { key: 'Enter' });
      fireEvent.change(field, { target: { value: 'Newer' } });
      const newer = { data: '/9j/BBBB', width: 64, height: 48 };
      act(() => {
        // A newer pick counts as one, as `attach` does.
        useAskAiPhoto.getState().remove();
        useAskAiPhoto.setState({ photo: newer });
      });
      await act(async () => refuse(false));
      expect(field).toHaveValue('Newer');
      expect(useAskAiPhoto.getState().photo).toEqual(newer);

      // A field that the reader typed in and cleared again stays clear.
      fireEvent.keyDown(field, { key: 'Enter' });
      fireEvent.change(field, { target: { value: 'x' } });
      fireEvent.change(field, { target: { value: '' } });
      await act(async () => refuse(false));
      expect(field).toHaveValue('');
    } finally {
      ask.mockRestore();
    }
  });

  it('holds a /check whose findings arrive while a new photo is made ready', async () => {
    let found: (findings: CheckFinding[]) => void = () => undefined;
    const check = vi.fn(() => new Promise<CheckFinding[]>((resolve) => (found = resolve)));
    const adapter = { place: () => 'app/baseplate', openDesign: () => null, check };
    useAskAiPrefs.setState({ photosAllowed: true });
    useAskAiPhoto.setState({ photo: { data: '/9j/AAAA', width: 64, height: 48 } });
    render(
      <AskAiPanel variant="docked" mode="baseplate" onClose={() => undefined} adapter={adapter} />
    );
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(field, { target: { value: '/check' } });
    // A command waits too, before its checks run.
    act(() => useAskAiPhoto.setState({ preparing: true }));
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(check).not.toHaveBeenCalled();
    act(() => useAskAiPhoto.setState({ preparing: false }));
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(check).toHaveBeenCalledOnce();
    act(() => useAskAiPhoto.setState({ preparing: true }));
    await act(async () => found([]));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(field).toHaveValue('/check');
  });

  it('drops a /check whose findings arrive after the reader edited the field', async () => {
    let found: (findings: CheckFinding[]) => void = () => undefined;
    const check = vi.fn(() => new Promise<CheckFinding[]>((resolve) => (found = resolve)));
    const adapter = { place: () => 'app/baseplate', openDesign: () => null, check };
    useAskAiPrefs.setState({ photosAllowed: true });
    render(
      <AskAiPanel variant="docked" mode="baseplate" onClose={() => undefined} adapter={adapter} />
    );
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(field, { target: { value: '/check' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(check).toHaveBeenCalledOnce();
    fireEvent.change(field, { target: { value: 'A newer question' } });
    act(() => useAskAiPhoto.setState({ photo: { data: '/9j/AAAA', width: 64, height: 48 } }));
    await act(async () => found([]));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(field).toHaveValue('A newer question');
    expect(useAskAiPhoto.getState().photo).not.toBeNull();
  });

  it('clears the reason a photo could not go once a question goes', async () => {
    useAskAiPhoto.setState({ problem: 'tooLarge' });
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    expect(screen.getByRole('alert')).toHaveTextContent('too large');
    hanging();
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(field, { target: { value: 'Hello?' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    act(() => chatSession().stop());
  });

  it('keeps an unsent question when the panel closes, and clears it on send', async () => {
    const first = render(<AskAiPanel variant="overlay" mode="layout" onClose={() => undefined} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), {
      target: { value: 'Which bins fit a 3 × 2 gap?' },
    });
    first.unmount();
    render(<AskAiPanel variant="overlay" mode="layout" onClose={() => undefined} />);
    const field = screen.getByRole('textbox', { name: 'Your question' });
    expect(field).toHaveValue('Which bins fit a 3 × 2 gap?');
    expect(sessionStorage.getItem('gridfinity:ask-ai-draft')).toBe('Which bins fit a 3 × 2 gap?');

    fetchMock.mockResolvedValueOnce(
      sse([
        ['message', { content: [{ type: 'text', text: 'A 3 × 2 bin.' }] }],
        [
          'done',
          { turn: { question: 'q', page: 'app/layout', locale: 'en', signature: 'a'.repeat(64) } },
        ],
      ])
    );
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(field).toHaveValue('');
    expect(sessionStorage.getItem('gridfinity:ask-ai-draft')).toBeNull();
    await screen.findByText('A 3 × 2 bin.');
  });

  describe('the chat size', () => {
    const size = { used: 90_000, budget: 150_000, bodyLimit: 524_288 };
    const signature = (question: string) => question.charCodeAt(1).toString(16).repeat(32);
    const answered = (question: string, text: string): Response =>
      sse([
        ['message', { content: [{ type: 'text', text }] }],
        [
          'done',
          {
            turn: {
              question,
              page: 'app/layout',
              locale: 'en',
              v: 2,
              signature: signature(question),
            },
            size,
          },
        ],
      ]);
    async function chatOf(count: number): Promise<void> {
      for (let i = 0; i < count; i++) {
        fetchMock.mockResolvedValueOnce(answered(`Q${i}?`, `Answer ${i}.`));
        await act(() => chatSession().ask(`Q${i}?`, 'app/layout'));
      }
    }
    const condensedReply = (kept: string[]): Response =>
      new Response(
        JSON.stringify({
          summary: { text: 'A 412 x 318 mm drawer.', tokens: 900, signature: 'f'.repeat(64) },
          turns: kept.map((question) => ({
            question,
            page: 'app/layout',
            locale: 'en',
            v: 2,
            signature: `e${signature(question).slice(1)}`,
            messages: [[{ type: 'text', text: 'Kept.' }]],
          })),
          size,
        }),
        { headers: { 'content-type': 'application/json' } }
      );

    it('condenses from the meter, and keeps the condensed messages behind a divider', async () => {
      render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
      await chatOf(5);
      fetchMock.mockResolvedValueOnce(condensedReply(['Q1?', 'Q2?', 'Q3?', 'Q4?']));
      fireEvent.click(screen.getByRole('button', { name: 'Chat 60% full' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Compact now' }));
      const show = await screen.findByRole('button', { name: 'Show' });
      expect(bodyOf(5)).toMatchObject({ op: 'compact', door: 'app' });
      expect(screen.getByText('Earlier messages condensed')).toBeInTheDocument();
      expect(screen.queryByText('Answer 0.')).not.toBeInTheDocument();
      // The chat keeps its title, from the first question.
      expect(screen.getByRole('heading', { name: 'Q0?' })).toBeInTheDocument();
      fireEvent.click(show);
      expect(screen.getByText('Answer 0.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Hide' })).toHaveAttribute('aria-expanded', 'true');
    });

    it('keeps Allow for this chat through /compact and a switch to each tool', async () => {
      useAskAiPrefs.getState().allowReadsForChat();
      // The app gives each tool its own adapter, so a switch changes both.
      const adapterOf = (mode: AskAiMode) => ({
        place: () => `app/${mode}`,
        openDesign: () => null,
      });
      const { rerender } = render(
        <AskAiPanel
          variant="docked"
          mode="layout"
          onClose={() => undefined}
          adapter={adapterOf('layout')}
        />
      );
      await chatOf(5);
      fetchMock.mockResolvedValueOnce(condensedReply(['Q1?', 'Q2?', 'Q3?', 'Q4?']));
      const field = screen.getByRole('textbox', { name: 'Your question' });
      fireEvent.change(field, { target: { value: '/compact ' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      await screen.findByText('Earlier messages condensed');
      expect(bodyOf(5)).toMatchObject({ op: 'compact' });

      let sent = 6;
      for (const [mode, question] of [
        ['designer', 'Rd?'],
        ['baseplate', 'Rb?'],
        ['layout', 'Rl?'],
      ] as const) {
        rerender(
          <AskAiPanel
            variant="docked"
            mode={mode}
            onClose={() => undefined}
            adapter={adapterOf(mode)}
          />
        );
        const id = `toolu_${mode}`;
        const read = { type: 'tool_use', id, name: 'read_my_settings', input: {} };
        fetchMock.mockResolvedValueOnce(
          sse([
            ['message', { content: [read] }],
            ['step', { id, kind: 'yours', state: 'waiting', label: 'Reading your settings' }],
            ['pending', { calls: [{ id, name: 'read_my_settings', input: {} }], pending: {} }],
          ])
        );
        fetchMock.mockResolvedValueOnce(answered(question, 'Fine.'));
        await act(() => chatSession().ask(question, `app/${mode}`));
        sent += 2;
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(sent));
        expect(bodyOf(sent - 1)).toMatchObject({
          op: 'resume',
          results: [{ callId: id, status: 'shared' }],
        });
      }
      expect(useAskAiPrefs.getState().readsChat).toBe(true);
    });

    it('condenses with /compact and its focus, and says when there is nothing to condense', async () => {
      render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
      const field = screen.getByRole('textbox', { name: 'Your question' });
      fireEvent.change(field, { target: { value: '/compact ' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      expect(screen.getByRole('alert')).toHaveTextContent('There is nothing to condense yet.');
      await chatOf(5);
      fetchMock.mockResolvedValueOnce(condensedReply(['Q1?', 'Q2?', 'Q3?', 'Q4?']));
      fireEvent.change(field, { target: { value: '/compact the drawer size' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      expect(field).toHaveValue('');
      await screen.findByText('Earlier messages condensed');
      expect(bodyOf(5)).toMatchObject({ op: 'compact', focus: 'the drawer size' });
    });

    it('says when a compaction failed, and gives the typed command back', async () => {
      render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
      await chatOf(5);
      const field = screen.getByRole('textbox', { name: 'Your question' });
      fetchMock.mockResolvedValueOnce(new Response('{}', { status: 502 }));
      fireEvent.change(field, { target: { value: '/compact the drawer size' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      expect(field).toHaveValue('');
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Ask AI could not condense this chat. Try again.'
      );
      expect(field).toHaveValue('/compact the drawer size');
      expect(screen.queryByText('Earlier messages condensed')).not.toBeInTheDocument();

      fireEvent.change(field, { target: { value: '' } });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'));
      fireEvent.click(screen.getByRole('button', { name: 'Chat 60% full' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Compact now' }));
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Ask AI could not condense this chat. Make sure that you are online, then try again.'
      );
      expect(field).toHaveValue('');
    });

    it.each([
      [502, { code: 'SERVER_ERROR', kind: 'unavailable' }, 'Ask AI is not available now.'],
      [429, { code: 'RATE_LIMITED' }, 'You condensed chats many times in the last hour.'],
    ])('words a compaction that ends with %i %o', async (status, body, text) => {
      render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
      await chatOf(5);
      const field = screen.getByRole('textbox', { name: 'Your question' });
      fetchMock.mockResolvedValueOnce(Response.json(body, { status }));
      fireEvent.change(field, { target: { value: '/compact the drawer size' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      expect(await screen.findByRole('alert')).toHaveTextContent(text);
    });

    it('keeps what the reader typed during a compaction that fails', async () => {
      render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
      await chatOf(5);
      const field = screen.getByRole('textbox', { name: 'Your question' });
      let answer: (response: Response) => void = () => undefined;
      fetchMock.mockImplementationOnce(
        () => new Promise<Response>((resolve) => (answer = resolve))
      );
      fireEvent.change(field, { target: { value: '/compact the drawer size' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      await screen.findByRole('button', { name: 'Stop' });
      fireEvent.change(field, { target: { value: 'How tall can a bin be?' } });
      await act(async () => {
        answer(new Response('{}', { status: 502 }));
        await Promise.resolve();
      });
      expect(await screen.findByRole('alert')).toHaveTextContent('could not condense');
      expect(field).toHaveValue('How tall can a bin be?');
    });

    it('says nothing when the reader stops a compaction', async () => {
      render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
      await chatOf(5);
      const field = screen.getByRole('textbox', { name: 'Your question' });
      fetchMock.mockImplementationOnce(
        (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError'))
            );
          })
      );
      fireEvent.change(field, { target: { value: '/compact the drawer size' } });
      fireEvent.keyDown(field, { key: 'Enter' });
      fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));
      await waitFor(() => expect(chatSession().busy()).toBe(false));
      await screen.findByRole('button', { name: 'Send' });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(field).toHaveValue('');
    });

    it('takes the line of a failed compaction away when the next one starts, and on New chat', async () => {
      render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
      await chatOf(5);
      const compactNow = async (): Promise<void> => {
        fireEvent.click(screen.getByRole('button', { name: 'Chat 60% full' }));
        fireEvent.click(await screen.findByRole('button', { name: 'Compact now' }));
      };
      fetchMock.mockResolvedValueOnce(new Response('{}', { status: 502 }));
      await compactNow();
      await screen.findByRole('alert');

      fetchMock.mockImplementationOnce(
        (_url, init) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError'))
            );
          })
      );
      await compactNow();
      const stop = await screen.findByRole('button', { name: 'Stop' });
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      fireEvent.click(stop);
      await waitFor(() => expect(chatSession().busy()).toBe(false));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();

      fetchMock.mockResolvedValueOnce(new Response('{}', { status: 502 }));
      await compactNow();
      await screen.findByRole('alert');
      fireEvent.click(screen.getAllByRole('button', { name: 'New chat' })[0]);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('shows the chat, not the starters, when only condensed messages are left', async () => {
      render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
      await chatOf(5);
      fetchMock.mockResolvedValueOnce(
        new Response('{"code":"UNVERIFIED"}', {
          status: 409,
          headers: { 'content-type': 'application/json' },
        })
      );
      await act(async () => {
        await chatSession().compact();
      });
      expect(screen.getByText('Earlier messages condensed')).toBeInTheDocument();
      expect(
        screen.queryByText('Add a 1 × 1 bin for M3 screws to this layout.')
      ).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Q0?' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'New chat' })).toBeInTheDocument();
    });
  });

  it('shows a maker who used the day the count and the time in place of the question field', () => {
    const backAt = Date.now() + 60 * 60 * 1000;
    useAskAiStore.setState({ resting: true, rest: { own: true, limit: 15, backAt } });
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    const block = screen.getByRole('status');
    expect(block).toHaveTextContent('You reached your limit of questions for today.');
    expect(block).toHaveTextContent('Each maker can ask 15 questions a day.');
    expect(block).toHaveTextContent(/You can ask again at \d/);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByText('Fill the empty space in this drawer with plain bins.')).toBeDisabled();
  });

  it('takes questions again when the time of the rest is past', () => {
    useAskAiStore.setState({
      resting: true,
      rest: { own: false, limit: null, backAt: Date.now() - 1000 },
    });
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    expect(screen.getByRole('textbox', { name: 'Your question' })).toBeInTheDocument();
    expect(screen.queryByText(/reached its limit/)).toBeNull();
  });

  // The session stays resting until a reload, so this test runs last.
  it('says that Ask AI rests, where to look now and who pays, and takes no question', async () => {
    useAskAiPrefs.setState({ readsAlways: true });
    fetchMock.mockResolvedValueOnce(new Response('{"code":"RESTING"}', { status: 429 }));
    render(<AskAiPanel variant="overlay" mode="layout" onClose={() => undefined} />);
    fireEvent.click(screen.getByText('Fill the empty space in this drawer with plain bins.'));
    const block = await screen.findByRole('status');
    expect(block).toHaveTextContent("Ask AI used today's share of its monthly budget.");
    expect(within(block).getByRole('link', { name: 'Search the docs' })).toBeInTheDocument();
    expect(within(block).getByRole('link', { name: 'Support on Ko-fi' })).toBeInTheDocument();
    // The answer says it too, with no Retry: a new try gets the same refusal.
    expect(screen.getAllByText("Ask AI used today's share of its monthly budget.")).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });

  it('keeps an answer whose events all arrive in one task', async () => {
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    const words: [string, unknown][] = Array.from({ length: 80 }, () => [
      'text',
      { text: 'word ' },
    ]);
    fetchMock.mockResolvedValueOnce(
      sse([
        ...words,
        ['message', { content: [{ type: 'text', text: 'word '.repeat(80) }] }],
        ['done', {}],
      ])
    );
    const actEnvironment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previous = actEnvironment.IS_REACT_ACT_ENVIRONMENT;
    // act() renders the whole stream at once, and the browser renders once for each event.
    actEnvironment.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      await chatSession().ask('Q?', 'app/layout');
    } finally {
      actEnvironment.IS_REACT_ACT_ENVIRONMENT = previous;
    }
    expect(chatSnapshot().exchanges.at(-1)?.status).toBe('done');
  });
});
