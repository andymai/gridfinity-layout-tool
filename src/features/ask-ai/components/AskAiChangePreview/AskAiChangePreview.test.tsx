import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import { usePreviewAnswer } from '@/shared/askAi/previewAnswer';
import type * as analyticsEvents from '@/shared/analytics/posthog/events';
import { trackAskAiChange } from '@/shared/analytics/posthog/events';
import { ProposalBar } from '@/shared/components/preview/bars/ProposalBar';
import { useLayoutStore, useSettingsStore } from '@/core/store';
import { layoutId } from '@/core/types';
import { shownAppearance } from '@/shared/hooks/appearancePreview';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import type { AskAiAdapter } from '../../adapter';
import { useAskAiDecisions } from '../../store/askAiDecisions';
import { useAskAiPrefs } from '../../store/askAiPrefs';
import { useReadsAnswers } from '../../store/readsAnswers';
import type { AskAiMode } from '../../utils/askAiMode';
import { chatSession } from '../../utils/askAiChat';
import { AskAiPanel } from '../AskAiPanel';
import { AskAiChangePreview } from './AskAiChangePreview';

vi.mock('../../utils/chatTitle', () => ({ nameChat: () => Promise.resolve() }));
vi.mock('@/shared/analytics/posthog/events', async (original) => ({
  ...(await original<typeof analyticsEvents>()),
  trackAskAiChange: vi.fn(),
}));

const sse = (events: [string, unknown][]): Response =>
  new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });
const fetchMock = vi.fn<typeof fetch>();
const bodies = (): Record<string, unknown>[] =>
  fetchMock.mock.calls.map(([, init]) => JSON.parse(init?.body as string));

const DESIGN: BrowserCall = { id: 'toolu_d', name: 'propose_design_changes', input: {} };
const READ: BrowserCall = { id: 'toolu_r', name: 'read_my_design', input: {} };

const prepared = (data: object = {}): PreparedCall => ({
  id: DESIGN.id,
  kind: 'change',
  title: 'Make it taller',
  preview: null,
  data: { tool: 'design', input: {}, target: 'open', changes: [], plan: null, ...data },
  unavailable: false,
});

function designer(call = prepared()) {
  return {
    place: () => 'app/designer',
    openDesign: () => ({ id: 'd1', name: 'Screws', kind: 'assembly' }),
    preview: vi.fn(),
    clearPreview: vi.fn(),
    prepareChange: vi.fn(() => Promise.resolve(call)),
    applyChange: vi.fn(() => Promise.resolve({ outcome: 'applied', created: false })),
  };
}

interface HostProps {
  readonly tool: ReturnType<typeof designer>;
  readonly mode?: AskAiMode;
  readonly open?: boolean;
  readonly paused?: boolean;
  readonly coversTool?: boolean;
}

function Host({
  tool,
  mode = 'designer',
  open = true,
  paused = false,
  coversTool = false,
}: HostProps) {
  const adapter = tool as unknown as AskAiAdapter;
  return (
    <>
      <div data-testid="view">
        <ProposalBar />
      </div>
      <AskAiChangePreview
        mode={mode}
        adapter={adapter}
        panelOpen={open}
        coversTool={coversTool}
        paused={paused}
      />
      {open && (
        <AskAiPanel variant="docked" mode={mode} adapter={adapter} onClose={() => undefined} />
      )}
    </>
  );
}

const view = () => within(screen.getByTestId('view'));
const barButton = (name: string) => view().queryByRole('button', { name });

async function propose(calls: readonly BrowserCall[] = [DESIGN]): Promise<void> {
  fetchMock.mockResolvedValueOnce(
    sse([
      ['message', { content: calls.map((call) => ({ type: 'tool_use', ...call })) }],
      ...calls.map(({ id }): [string, unknown] => [
        'step',
        { id, kind: id === DESIGN.id ? 'change' : 'yours', state: 'waiting', label: 'x' },
      ]),
      ['pending', { calls, pending: { nonce: 'n' } }],
    ])
  );
  await act(async () => {
    await chatSession().ask('Make it taller', 'app/designer');
  });
}

const DONE: [string, unknown][] = [
  ['message', { content: [{ type: 'text', text: 'Done.' }] }],
  [
    'done',
    {
      turn: { question: 'Q', page: 'app/designer', locale: 'en', signature: 'a'.repeat(64) },
    },
  ],
];

beforeEach(() => {
  resetAllStores();
  sessionStorage.clear();
  localStorage.clear();
  vi.mocked(trackAskAiChange).mockClear();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  act(() => chatSession().newChat());
  useAskAiDecisions.setState({ decisions: {} });
  useAskAiPrefs.setState({ readsAlways: false, readsChat: false });
  useReadsAnswers.setState({ answers: {} });
});

const card = () => screen.getByRole('group', { name: 'Make it taller' });

describe('AskAiChangePreview', () => {
  it.each([
    { onView: 'Apply', onCard: 'Apply', row: 'Applied', writes: 1 },
    { onView: "Don't apply", onCard: "Don't apply", row: 'Not applied', writes: 0 },
  ])('answers $onView on the view as the card answers', async ({ onView, onCard, row, writes }) => {
    const answerFrom = async (find: () => HTMLElement | null): Promise<unknown> => {
      act(() => chatSession().newChat());
      useAskAiDecisions.setState({ decisions: {} });
      const tool = designer();
      const { unmount } = render(<Host tool={tool} />);
      await propose();
      fetchMock.mockResolvedValueOnce(sse(DONE));
      fireEvent.click(find() as HTMLElement);
      await screen.findByText('Done.');
      expect(tool.applyChange).toHaveBeenCalledTimes(writes);
      expect(screen.getByRole('region', { name: row })).toBeInTheDocument();
      expect(barButton(onView)).toBeNull();
      unmount();
      return [bodies().at(-1)?.results, useAskAiDecisions.getState().decisions];
    };
    const fromView = await answerFrom(() => barButton(onView));
    const fromCard = await answerFrom(() => within(card()).getByRole('button', { name: onCard }));
    expect(fromView).toEqual(fromCard);
  });

  it("offers the card's main way for a new design that can also change the open one", async () => {
    const into = { designId: 'd1', session: 1, name: 'Screws', plan: null };
    const tool = designer(prepared({ target: 'new', name: 'Pens', into }));
    render(<Host tool={tool} />);
    await propose();
    expect(barButton('Apply')).toBeNull();
    fetchMock.mockResolvedValueOnce(sse(DONE));
    fireEvent.click(barButton('Make a new design') as HTMLElement);
    await screen.findByText('Done.');
    const [applied] = tool.applyChange.mock.calls[0] as unknown as [PreparedCall];
    expect(applied.alternative).toBeUndefined();
  });

  it('turns off while the answer goes, and takes one press only', async () => {
    let finish: (value: { outcome: string; created: boolean }) => void = () => undefined;
    const tool = designer();
    tool.applyChange.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    render(<Host tool={tool} />);
    await propose();
    const apply = barButton('Apply') as HTMLElement;
    fetchMock.mockResolvedValueOnce(sse(DONE));
    fireEvent.click(apply);
    fireEvent.click(apply);
    await waitFor(() => expect(tool.applyChange).toHaveBeenCalledOnce());
    expect(barButton('Apply')).toBeDisabled();
    expect(barButton("Don't apply")).toBeDisabled();
    await act(async () => finish({ outcome: 'applied', created: false }));
    await screen.findByText('Done.');
    expect(tool.applyChange).toHaveBeenCalledOnce();
  });

  it.each([
    ['New chat', () => chatSession().newChat()],
    ['a new question', () => void chatSession().ask('And wider?', 'app/designer')],
  ])('goes with the card on %s, and an old press then does nothing', async (_name, end) => {
    const tool = designer();
    render(<Host tool={tool} />);
    await propose();
    const old = usePreviewAnswer.getState().answer;
    expect(barButton('Apply')).toBeEnabled();
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
        )
    );
    act(end);
    const sent = fetchMock.mock.calls.length;
    expect(barButton('Apply')).toBeNull();
    expect(tool.clearPreview).toHaveBeenCalled();
    act(() => {
      old?.apply?.();
      old?.discard?.();
    });
    expect(tool.applyChange).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(sent);
    expect(useAskAiDecisions.getState().decisions).toEqual({});
    act(() => chatSession().stop());
  });

  it('stays off after Stop during Apply, and goes when the write ends', async () => {
    let finish: (value: { outcome: string; created: boolean }) => void = () => undefined;
    const tool = designer();
    tool.applyChange.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    render(<Host tool={tool} />);
    await propose();
    fireEvent.click(barButton('Apply') as HTMLElement);
    await waitFor(() => expect(tool.applyChange).toHaveBeenCalled());
    await act(async () => chatSession().stop());
    expect(barButton('Apply')).toBeDisabled();
    expect(barButton("Don't apply")).toBeDisabled();
    await act(async () => finish({ outcome: 'applied', created: false }));
    expect(barButton('Apply')).toBeNull();
    expect(screen.getByRole('region', { name: 'Applied' })).toBeInTheDocument();
  });

  it('is gone in another tool, and comes back with the tool of the card', async () => {
    const tool = designer();
    const { rerender } = render(<Host tool={tool} />);
    await propose();
    rerender(<Host tool={tool} mode="layout" />);
    expect(barButton('Apply')).toBeNull();
    expect(tool.clearPreview).toHaveBeenCalledOnce();
    rerender(<Host tool={tool} mode="designer" />);
    expect(barButton('Apply')).toBeEnabled();
    expect(tool.preview).toHaveBeenCalledTimes(2);
  });

  it('keeps the change on the view when the panel closes, and applies it from there', async () => {
    const tool = designer();
    const { rerender } = render(<Host tool={tool} />);
    await propose();
    rerender(<Host tool={tool} open={false} />);
    expect(tool.preview).toHaveBeenCalledOnce();
    expect(tool.clearPreview).not.toHaveBeenCalled();
    fetchMock.mockResolvedValueOnce(sse(DONE));
    fireEvent.click(barButton('Apply') as HTMLElement);
    await waitFor(() =>
      expect(bodies().at(-1)).toMatchObject({
        op: 'resume',
        results: [{ callId: 'toolu_d', status: 'shared', data: { outcome: 'applied' } }],
      })
    );
    await waitFor(() => expect(barButton('Apply')).toBeNull());
  });

  it.each([
    { what: 'keeps', where: 'covers', coversTool: true, clears: 0, theme: 'light' },
    { what: 'ends', where: 'sits beside', coversTool: false, clears: 1, theme: 'dark' },
  ])(
    '$what a layout and an appearance preview as a chat that $where the tool closes',
    async ({ coversTool, clears, theme }) => {
      useLayoutStore.setState({ layout: createTestLayout(), activeLayoutId: layoutId('desk') });
      useSettingsStore.getState().updateSetting('theme', 'dark');
      const tool = designer();
      const host = (open: boolean) => (
        <Host tool={tool} mode="layout" open={open} coversTool={coversTool} />
      );
      const { rerender } = render(host(true));
      const bin = { op: 'addBin', layer: { id: 'layer1' }, x: 0, y: 0, width: 1, depth: 1 };
      await propose([
        {
          id: 'toolu_l',
          name: 'propose_changes',
          input: { summary: 'Add a bin', ops: [{ ...bin, height: 3 }] },
        },
      ]);
      expect(tool.preview).toHaveBeenCalledOnce();
      rerender(host(false));
      expect(tool.clearPreview).toHaveBeenCalledTimes(clears);

      rerender(host(true));
      act(() => chatSession().newChat());
      await propose([
        {
          id: 'toolu_a',
          name: 'propose_appearance_changes',
          input: { summary: 'Light', set: [{ path: 'theme', value: 'light' }] },
        },
      ]);
      expect(shownAppearance('theme')).toBe('light');
      rerender(host(false));
      expect(shownAppearance('theme')).toBe(theme);
    }
  );

  it('applies in the tool on screen after a tool switch with the panel closed', async () => {
    const tool = designer();
    const other = designer();
    const { rerender } = render(<Host tool={tool} />);
    await propose();
    rerender(<Host tool={other} mode="layout" />);
    rerender(<Host tool={other} mode="layout" open={false} />);
    rerender(<Host tool={tool} mode="designer" open={false} />);
    fetchMock.mockResolvedValueOnce(sse(DONE));
    fireEvent.click(barButton('Apply') as HTMLElement);
    await waitFor(() => expect(tool.applyChange).toHaveBeenCalledOnce());
    expect(other.applyChange).not.toHaveBeenCalled();
  });

  it('counts a change that only the view showed', async () => {
    const tool = designer();
    const { rerender } = render(<Host tool={tool} />);
    rerender(<Host tool={tool} open={false} />);
    await propose();
    expect(barButton('Apply')).toBeEnabled();
    expect(trackAskAiChange).toHaveBeenCalledWith(
      expect.objectContaining({ tool: DESIGN.name, outcome: 'shown' })
    );
  });

  it('gives the view to the review of a proposal', async () => {
    const tool = designer();
    const { rerender } = render(<Host tool={tool} />);
    await propose();
    rerender(<Host tool={tool} open={false} paused />);
    expect(barButton('Apply')).toBeNull();
    expect(tool.clearPreview).toHaveBeenCalledOnce();
  });

  it('leaves the answer to the card while the card asks to read data first', async () => {
    const tool = designer();
    render(<Host tool={tool} />);
    await propose([READ, DESIGN]);
    expect(within(card()).getByRole('button', { name: 'Allow for this chat' })).toBeEnabled();
    expect(barButton('Apply')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Allow for this chat' }));
    fetchMock.mockResolvedValueOnce(sse(DONE));
    fireEvent.click(barButton('Apply') as HTMLElement);
    await screen.findByText('Done.');
    expect(bodies().at(-1)?.results).toMatchObject([{ status: 'shared' }, { status: 'shared' }]);
  });
});
