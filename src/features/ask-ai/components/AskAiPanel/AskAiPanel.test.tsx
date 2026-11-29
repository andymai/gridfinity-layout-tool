import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useLayoutStore } from '@/core/store';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { layoutId } from '@/core/types';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { useAskAiStore } from '../../store/askAiStore';
import { chatSession } from '../../utils/askAiChat';
import type { CheckFinding } from '@/agent/contract';
import { CheckUnavailable } from '../../adapter';
import { useAskAiPrefs } from '../../store/askAiPrefs';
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
  it('offers starter questions in an empty chat', () => {
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    expect(screen.getByText('Add a 1 × 1 bin for M3 screws to this layout.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Your question' })).toHaveFocus();
  });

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

  it('runs /help in the app, and names a command that it does not know', () => {
    render(<AskAiPanel variant="docked" mode="layout" onClose={() => undefined} />);
    const field = screen.getByRole('textbox', { name: 'Your question' });
    fireEvent.change(field, { target: { value: '/help' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.getByRole('region', { name: 'What Ask AI can do here' })).toBeInTheDocument();
    expect(field).toHaveValue('');
    fireEvent.change(field, { target: { value: '/wipe' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(screen.getByRole('alert')).toHaveTextContent('There is no /wipe command here.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('closes the side sheet on Escape from inside it only', () => {
    const onClose = vi.fn();
    render(<AskAiPanel variant="side" mode="layout" onClose={onClose} />);
    const sheet = screen.getByRole('complementary', { name: 'Ask AI' });
    expect(sheet).not.toHaveAttribute('aria-modal');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Your question' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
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

  it('says that Ask AI is off until tomorrow, and takes no question', async () => {
    fetchMock.mockResolvedValueOnce(new Response('{"code":"RESTING"}', { status: 429 }));
    render(<AskAiPanel variant="overlay" mode="layout" onClose={() => undefined} />);
    fireEvent.click(screen.getByText('Where is there room for another 2 × 2 bin?'));
    await waitFor(() =>
      expect(screen.getAllByText(/Ask AI reached its limit for today/).length).toBeGreaterThan(0)
    );
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});
