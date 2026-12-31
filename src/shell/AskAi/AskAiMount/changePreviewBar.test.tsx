import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { layoutId } from '@/core/types';
import type { DesignId } from '@/core/types';
import { useLayoutStore, useSettingsStore } from '@/core/store';
import { useToastStore } from '@/core/store/toast';
import { useAskAiDecisions } from '@/features/ask-ai/store/askAiDecisions';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { chatSession, chatSnapshot } from '@/features/ask-ai/utils/askAiChat';
import { useDesignerStore } from '@/features/bin-designer';
import { DesignPreviewLayer } from '@/features/bin-designer/components/DesignPreviewLayer';
import type { buildDesignPreview } from '@/features/bin-designer/utils/designPreviewBuild';
import { hostBuilds } from '@/features/bin-designer/utils/buildHost';
import { _resetDesignPreview } from '@/features/bin-designer/utils/designPreview';
import { ProposalBar } from '@/shared/components/preview/bars/ProposalBar';
import { ToastContainer } from '@/shared/components/Toast';
import { shownAppearance } from '@/shared/hooks/appearancePreview';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { AskAiMount } from './AskAiMount';

const MESH = vi.hoisted(() => ({
  vertices: new Float32Array(9),
  normals: new Float32Array(9),
  indices: new Uint32Array([0, 1, 2]),
  edgeVertices: new Float32Array(0),
  error: null,
  timingMs: 1,
}));
vi.mock('@/features/bin-designer/utils/designPreviewBuild', () => ({
  buildDesignPreview: ({ onBuilt }: Parameters<typeof buildDesignPreview>[0]) => {
    onBuilt(MESH, { isDraft: false, splitPieceMeshes: [] });
    return Promise.resolve();
  },
}));
vi.mock('@/features/bin-designer/components/PreviewCanvas', () => ({
  PreviewCanvas: ({ answerBar }: { answerBar?: ReactNode }) => <>{answerBar}</>,
}));
vi.mock('@/features/ask-ai/utils/chatTitle', () => ({ nameChat: () => Promise.resolve() }));

const sse = (events: [string, unknown][]): Response =>
  new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });
const said = (text: string) =>
  sse([
    ['message', { content: [{ type: 'text', text }] }],
    [
      'done',
      {
        turn: { question: 'Q', page: 'app/designer', locale: 'en', signature: 'a'.repeat(64) },
      },
    ],
  ]);
const proposed = (
  id = 'toolu_d',
  value = 6,
  input: object = { summary: 'Make it taller', target: 'open', set: [{ path: 'height', value }] },
  name = 'propose_design_changes'
) => {
  const call = { id, name, input };
  return sse([
    ['message', { content: [{ type: 'tool_use', ...call }] }],
    ['pending', { calls: [call], pending: { nonce: 'n' } }],
  ]);
};

const BEHIND = 'Close Ask AI to see these changes in 3D.';

const answers: Response[] = [];
const sent: Record<string, unknown>[] = [];
const bar = () => screen.queryByRole('group', { name: 'Preview, not applied yet' });
const press = (name: string) => {
  fireEvent.click(within(bar() as HTMLElement).getByRole('button', { name }));
};
const height = () => useDesignerStore.getState().params.height;
const undoSteps = () => useDesignerStore.getState().history.past.length;

async function propose(first = proposed()): Promise<void> {
  render(
    <>
      <AskAiMount variant="phone" mode="designer" />
      <DesignPreviewLayer />
      <ToastContainer />
    </>
  );
  act(() => useAskAiStore.getState().setOpen(true));
  await screen.findByRole('textbox', { name: 'Your question' });
  answers.push(first);
  await act(() => chatSession().ask('Make it taller', 'app/designer'));
  act(() => useAskAiStore.getState().setOpen(false));
  await waitFor(() => expect(bar()).toBeInTheDocument());
}

beforeEach(() => {
  resetAllStores();
  sessionStorage.clear();
  localStorage.clear();
  answers.length = 0;
  sent.length = 0;
  vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
    const posted = init?.method === 'POST' ? answers.shift() : undefined;
    if (posted) sent.push(JSON.parse(init?.body as string) as Record<string, unknown>);
    return Promise.resolve(posted ?? new Response(null, { status: 404 }));
  });
  _resetDesignPreview();
  act(() => chatSession().newChat());
  useAskAiDecisions.setState({ decisions: {} });
  useAskAiStore.setState({ available: true, open: false });
  useSettingsStore.setState((s) => ({ settings: { ...s.settings, reduceMotion: true } }));
  useDesignerStore.setState({ currentDesignId: 'd1', designName: 'Screw bin' });
  useDesignerStore.getState().setParams({ width: 2, depth: 1, height: 3 });
  useDesignerStore.setState({ history: { past: [], future: [] } });
});

describe('the card on a phone, where the chat covers the model', () => {
  it('says that closing Ask AI shows the change', async () => {
    await propose();
    act(() => useAskAiStore.getState().setOpen(true));
    expect(await screen.findByText(BEHIND)).toBeInTheDocument();
    expect(screen.queryByText(/shows these changes until you choose/)).toBeNull();
  });

  it('says the same of an appearance change, which stays on screen as Ask AI closes', async () => {
    useSettingsStore.getState().updateSetting('theme', 'dark');
    render(<AskAiMount variant="phone" mode="layout" />);
    act(() => useAskAiStore.getState().setOpen(true));
    await screen.findByRole('textbox', { name: 'Your question' });
    const input = { summary: 'Light', set: [{ path: 'theme', value: 'light' }] };
    answers.push(proposed('toolu_a', 0, input, 'propose_appearance_changes'));
    await act(() => chatSession().ask('Light theme', 'app/layout'));
    expect(await screen.findByText('Close Ask AI to see these changes.')).toBeInTheDocument();
    act(() => useAskAiStore.getState().setOpen(false));
    expect(shownAppearance('theme')).toBe('light');
  });
});

describe('the bar on the preview of a design change', () => {
  it('writes the change as one undo step, and Undo takes it back', async () => {
    await propose();
    expect(height()).toBe(3);
    answers.push(said('Taller now.'));
    press('Apply');
    await waitFor(() => expect(height()).toBe(6));
    expect(bar()).toBeNull();
    expect(undoSteps()).toBe(1);
    expect(useAskAiDecisions.getState().decisions.toolu_d).toMatchObject({ outcome: 'applied' });
    act(() => useDesignerStore.getState().undo());
    expect(height()).toBe(3);
  });

  it('goes on with the turn while Ask AI is closed', async () => {
    useSettingsStore.setState((s) => ({ settings: { ...s.settings, analyticsEnabled: true } }));
    await propose();
    answers.push(proposed('toolu_e', 9));
    press('Apply');
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toMatchObject({ op: 'resume', analytics: true });
    await waitFor(() => expect(bar()).toBeInTheDocument());
    answers.push(said('Taller again.'));
    press('Apply');
    await waitFor(() => expect(height()).toBe(9));
  });

  it("writes nothing on Don't apply", async () => {
    await propose();
    answers.push(said('As it was.'));
    press("Don't apply");
    await waitFor(() => expect(bar()).toBeNull());
    expect(screen.queryByTestId('design-preview-layer')).toBeNull();
    expect([height(), undoSteps()]).toEqual([3, 0]);
  });

  it.each([
    ['a hand edit', () => useDesignerStore.getState().setParams({ width: 3 })],
    ['Undo', () => useDesignerStore.getState().undo()],
    ['New chat', () => chatSession().newChat()],
  ])('goes with the preview on %s', async (_name, move) => {
    useDesignerStore.getState().setParams({ width: 1 });
    await propose();
    act(move);
    expect(bar()).toBeNull();
    await waitFor(() => expect(screen.queryByTestId('design-preview-layer')).toBeNull());
    expect(height()).toBe(3);
  });

  it('does not take a typed ok for an answer', async () => {
    await propose();
    answers.push(said('Press Apply to change the bin.'));
    await act(() => chatSession().ask('ok', 'app/designer'));
    expect(chatSnapshot().exchanges.at(-1)?.question).toBe('ok');
    expect([height(), undoSteps()]).toEqual([3, 0]);
    expect(useAskAiDecisions.getState().decisions).toEqual({});
  });
});

describe('the message after an Apply with Ask AI closed', () => {
  const FAILED = 'The app could not apply this change. Try again.';
  const undoButton = () => screen.queryByRole('button', { name: 'Undo' });
  const applied = () => screen.queryByText('Applied');

  async function applyClosed(): Promise<void> {
    await propose();
    answers.push(said('Taller now.'));
    press('Apply');
  }

  it('has an Undo that takes back exactly this Apply', async () => {
    useDesignerStore.getState().setParams({ width: 1 });
    await applyClosed();
    expect(await screen.findByText('Applied')).toBeInTheDocument();
    expect(height()).toBe(6);
    fireEvent.click(undoButton() as HTMLElement);
    expect(height()).toBe(3);
    expect(useDesignerStore.getState().params.width).toBe(1);
    await waitFor(() => expect(applied()).toBeNull());
  });

  it.each([
    ['another edit', () => useDesignerStore.getState().setParams({ width: 3 })],
    ['an Undo elsewhere', () => useDesignerStore.getState().undo()],
    ['the open panel, whose row says it', () => useAskAiStore.getState().setOpen(true)],
  ])('goes with %s', async (_name, move) => {
    await applyClosed();
    await screen.findByText('Applied');
    act(move);
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it('does not show while the panel is open', async () => {
    await propose();
    act(() => useAskAiStore.getState().setOpen(true));
    answers.push(said('Taller now.'));
    press('Apply');
    await waitFor(() => expect(height()).toBe(6));
    await screen.findByText('Taller now.');
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it('offers no Undo for a new design, as its row offers none', async () => {
    const set = [{ path: 'height', value: 5 }];
    const input = { summary: 'A pen bin', target: 'new', name: 'Pens', set };
    await propose(proposed('toolu_n', 5, input));
    answers.push(said('Made it.'));
    press('Make a new design');
    expect(await screen.findByText('New design created')).toBeInTheDocument();
    expect(undoButton()).toBeNull();
  });

  it('says that a refused change was not applied', async () => {
    await propose();
    answers.push(said('The bins changed.'));
    const { layout } = useLayoutStore.getState();
    const linked = { ...createTestBin(), linkedDesignId: 'd1' as DesignId };
    act(() => useLayoutStore.setState({ layout: { ...layout, bins: [linked] } }));
    press('Apply');
    expect(await screen.findByText(FAILED)).toBeInTheDocument();
    expect(height()).toBe(3);
    expect([applied(), undoButton()]).toEqual([null, null]);
  });

  it('waits for the build, and tells of a failed one with an Undo', async () => {
    const leave = hostBuilds();
    await applyClosed();
    await waitFor(() => expect(height()).toBe(6));
    expect(useToastStore.getState().toasts).toEqual([]);
    act(() =>
      useDesignerStore.setState(({ generation }) => ({
        generation: {
          ...generation,
          status: 'error',
          builtEpoch: generation.epoch,
          mesh: { ...MESH, error: 'The walls are too thin.' },
        },
      }))
    );
    expect(
      await screen.findByText('The preview did not build: The walls are too thin.')
    ).toBeInTheDocument();
    expect(applied()).toBeNull();
    fireEvent.click(undoButton() as HTMLElement);
    expect(height()).toBe(3);
    leave();
  });

  it('tells the same of a baseplate', async () => {
    useLayoutStore.setState({ layout: createTestLayout(), activeLayoutId: layoutId('desk') });
    render(
      <>
        <AskAiMount variant="phone" mode="baseplate" />
        <ProposalBar />
        <ToastContainer />
      </>
    );
    act(() => useAskAiStore.getState().setOpen(true));
    await screen.findByRole('textbox', { name: 'Your question' });
    const holes = () => useLayoutStore.getState().layout.baseplateParams?.magnetHoles === true;
    const was = holes();
    const set = [{ path: 'magnetHoles', value: !was }];
    answers.push(proposed('toolu_p', 0, { summary: 'Magnets', set }, 'propose_baseplate_changes'));
    await act(() => chatSession().ask('Magnets', 'app/baseplate'));
    expect(await screen.findByText(BEHIND)).toBeInTheDocument();
    expect(screen.queryByText(/shows these changes until you choose/)).toBeNull();
    act(() => useAskAiStore.getState().setOpen(false));
    await waitFor(() => expect(bar()).toBeInTheDocument());
    answers.push(said('Done.'));
    press('Apply');
    expect(await screen.findByText('Applied')).toBeInTheDocument();
    expect(holes()).toBe(!was);
    fireEvent.click(undoButton() as HTMLElement);
    expect(holes()).toBe(was);
  });
});
