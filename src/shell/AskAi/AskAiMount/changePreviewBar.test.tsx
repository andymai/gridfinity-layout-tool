import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { useSettingsStore } from '@/core/store';
import { useAskAiDecisions } from '@/features/ask-ai/store/askAiDecisions';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { chatSession, chatSnapshot } from '@/features/ask-ai/utils/askAiChat';
import { useDesignerStore } from '@/features/bin-designer';
import { DesignPreviewLayer } from '@/features/bin-designer/components/DesignPreviewLayer';
import type { buildDesignPreview } from '@/features/bin-designer/utils/designPreviewBuild';
import { _resetDesignPreview } from '@/features/bin-designer/utils/designPreview';
import { resetAllStores } from '@/test/testUtils';
import { AskAiMount } from './AskAiMount';

vi.mock('@/features/bin-designer/utils/designPreviewBuild', () => ({
  buildDesignPreview: ({ onBuilt }: Parameters<typeof buildDesignPreview>[0]) => {
    const mesh = {
      vertices: new Float32Array(9),
      normals: new Float32Array(9),
      indices: new Uint32Array([0, 1, 2]),
      edgeVertices: new Float32Array(0),
      error: null,
      timingMs: 1,
    };
    onBuilt(mesh, { isDraft: false, splitPieceMeshes: [] });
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
const proposed = (id = 'toolu_d', value = 6) => {
  const call = {
    id,
    name: 'propose_design_changes',
    input: { summary: 'Make it taller', target: 'open', set: [{ path: 'height', value }] },
  };
  return sse([
    ['message', { content: [{ type: 'tool_use', ...call }] }],
    ['pending', { calls: [call], pending: { nonce: 'n' } }],
  ]);
};

const answers: Response[] = [];
const sent: Record<string, unknown>[] = [];
const bar = () => screen.queryByRole('group', { name: 'Preview, not applied yet' });
const press = (name: string) => {
  fireEvent.click(within(bar() as HTMLElement).getByRole('button', { name }));
};
const height = () => useDesignerStore.getState().params.height;
const undoSteps = () => useDesignerStore.getState().history.past.length;

async function propose(): Promise<void> {
  render(
    <>
      <AskAiMount variant="phone" mode="designer" />
      <DesignPreviewLayer />
    </>
  );
  act(() => useAskAiStore.getState().setOpen(true));
  await screen.findByRole('textbox', { name: 'Your question' });
  answers.push(proposed());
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

  it('writes nothing on Discard', async () => {
    await propose();
    answers.push(said('As it was.'));
    press('Discard');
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
