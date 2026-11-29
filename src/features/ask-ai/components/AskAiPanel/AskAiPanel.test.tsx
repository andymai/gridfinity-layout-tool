import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useLayoutStore } from '@/core/store';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { layoutId } from '@/core/types';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { useAskAiStore } from '../../store/askAiStore';
import { chatSession } from '../../utils/askAiChat';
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
const fetchMock = vi.fn<typeof fetch>();
const bodyOf = (n: number): Record<string, unknown> =>
  JSON.parse(fetchMock.mock.calls[n]?.[1]?.body as string) as Record<string, unknown>;

beforeEach(() => {
  resetAllStores();
  sessionStorage.clear();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  useLayoutStore.setState({ layout: createTestLayout(), activeLayoutId: layoutId('desk') });
  act(() => chatSession().newChat());
  useAskAiStore.setState({ draft: '' });
});

describe('AskAiPanel', () => {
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
    render(<AskAiPanel variant="docked" onClose={() => undefined} />);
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

  it('offers starter questions in an empty chat', () => {
    render(<AskAiPanel variant="docked" onClose={() => undefined} />);
    expect(screen.getByText('Add a 1 × 1 bin for M3 screws to this layout.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveFocus();
  });

  it('previews a change on the open layout, applies it as one undo step, and shows a label', async () => {
    const jump = vi.fn();
    const findControl = (label: string) => (label === 'Half-grid mode' ? jump : null);
    render(<AskAiPanel variant="docked" onClose={() => undefined} findControl={findControl} />);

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

    expect(await screen.findByText('Ask AI suggests changes to this layout')).toBeInTheDocument();
    expect(bodyOf(0)).toMatchObject({ op: 'ask', door: 'app', page: 'app/layout' });
    expect(screen.getByText('Add “M3 screws”: 1 × 1 at 3, 0, height 3u')).toBeInTheDocument();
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
    // The folded steps count the change in the reader's language.
    expect(screen.getByRole('button', { name: '1 change set' })).toBeInTheDocument();
    fireEvent.click(label);
    expect(jump).toHaveBeenCalledOnce();
  });

  it('keeps an unsent question when the panel closes, and clears it on send', async () => {
    const first = render(<AskAiPanel variant="overlay" onClose={() => undefined} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Your question' }), {
      target: { value: 'Which bins fit a 3 × 2 gap?' },
    });
    first.unmount();
    render(<AskAiPanel variant="overlay" onClose={() => undefined} />);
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

  it('says that Ask AI is off until tomorrow, and takes no question', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"code":"RESTING"}', { status: 429 }));
    render(<AskAiPanel variant="overlay" onClose={() => undefined} />);
    fireEvent.click(screen.getByText('Where is there room for another 2 × 2 bin?'));
    await waitFor(() =>
      expect(screen.getAllByText('Ask AI is off until tomorrow.').length).toBeGreaterThan(0)
    );
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});
