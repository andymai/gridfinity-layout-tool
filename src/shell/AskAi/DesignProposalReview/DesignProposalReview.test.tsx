import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store';
import { useToastStore } from '@/core/store/toast';
import { binId, designId } from '@/core/types';
import { useAskAiStore } from '@/features/ask-ai/store/askAiStore';
import { useDesignerStore } from '@/features/bin-designer';
import { closeDesignerDb } from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import { useProposalReviewStore } from '@/shared/changes/proposalReview';
import { LocalMutationsProvider } from '@/shared/contexts';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { DesignProposalReview } from './DesignProposalReview';

const designs = vi.hoisted(() => ({ ids: ['d1', 'd2'] }));
vi.mock('@/features/bin-designer/hooks/designSaveGate', () => ({
  settleDesignSaves: () => Promise.resolve(true),
}));
vi.mock('@/features/bin-designer/storage/DesignerStorage', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listDesigns: () =>
    Promise.resolve({ ok: true, value: designs.ids.map((id) => ({ id, name: id })) }),
}));

function start(
  set: { path: string; value: unknown }[] = [{ path: 'width', value: 3 }],
  designId = 'd1'
) {
  const onApplied = vi.fn();
  act(() =>
    useProposalReviewStore.getState().startReview({
      kind: 'design',
      designId,
      name: 'Screw bin',
      summary: 'Make it wider',
      set,
      pockets: [],
      onApplied,
    })
  );
  return onApplied;
}

const show = () =>
  render(
    <LocalMutationsProvider>
      <DesignProposalReview />
    </LocalMutationsProvider>
  );

beforeEach(() => {
  resetAllStores();
  useHistoryStore.getState().clear();
  closeDesignerDb();
  designs.ids = ['d1', 'd2'];
  useProposalReviewStore.setState({ review: null });
  useAskAiStore.setState({ available: false, open: false });
  useDesignerStore.setState({ currentDesignId: 'd1', designName: 'Screw bin' });
  useDesignerStore.getState().setParams({ width: 1, depth: 1, height: 3 });
  useDesignerStore.setState({ history: { past: [], future: [] } });
});

describe('DesignProposalReview', () => {
  it('shows the changes on the open design, and applies them as one undo step', async () => {
    // The open design needs no read of the saved ones.
    designs.ids = [];
    show();
    const onApplied = start();
    fireEvent.click(await screen.findByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(onApplied).toHaveBeenCalledTimes(1));
    expect(useDesignerStore.getState().params.width).toBe(3);
    expect(useProposalReviewStore.getState().review).toBeNull();
    expect(useToastStore.getState().toasts.map((toast) => toast.type)).toEqual(['success']);
    act(() => useDesignerStore.getState().undo());
    expect(useDesignerStore.getState().params.width).toBe(1);
  });

  it("shows the design after the changes in the canvas, and the open one again on Don't apply", async () => {
    show();
    const onApplied = start();
    await screen.findByRole('button', { name: 'Apply' });
    expect(useDesignPreviewStore.getState().session?.params.width).toBe(3);
    expect(useDesignerStore.getState().params.width).toBe(1);
    fireEvent.click(screen.getByRole('button', { name: "Don't apply" }));
    expect(useProposalReviewStore.getState().review).toBeNull();
    expect(useDesignPreviewStore.getState().session).toBeNull();
    expect(useDesignerStore.getState().params.width).toBe(1);
    expect(onApplied).not.toHaveBeenCalled();
  });

  it('waits while another design is open, and shows the changes once the design opens', async () => {
    useDesignerStore.setState({ currentDesignId: 'd2' });
    show();
    start();
    expect(await screen.findByRole('status')).toHaveTextContent('Opening the design');
    await act(async () => {});
    expect(screen.queryByText(/is not on this device yet/)).not.toBeInTheDocument();
    act(() => useDesignerStore.setState({ currentDesignId: 'd1' }));
    expect(await screen.findByRole('button', { name: 'Apply' })).toBeInTheDocument();
  });

  it('says that a design is not on this device, and changes nothing', async () => {
    designs.ids = ['d2'];
    useDesignerStore.setState({ currentDesignId: 'd2' });
    show();
    start();
    expect(await screen.findByText(/is not on this device yet/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
    expect(useDesignerStore.getState().params.width).toBe(1);
  });

  it('shows the refusal of the designer for changes that the design cannot take', async () => {
    show();
    start([{ path: 'width', value: 'wide' }]);
    expect(await screen.findByRole('status')).toHaveTextContent(
      /These changes do not fit the design now/
    );
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
  });

  it('shows the changes on the design as a hand edit leaves it', async () => {
    show();
    start();
    await screen.findByRole('button', { name: 'Apply' });
    act(() => useDesignerStore.getState().setParams({ width: 3 }));
    expect(await screen.findByRole('status')).toHaveTextContent(/already has these values/);
  });

  it('ends the review when the maker opens another design', async () => {
    show();
    start();
    await screen.findByRole('button', { name: 'Apply' });
    act(() => useDesignerStore.setState({ currentDesignId: 'd2' }));
    await waitFor(() => expect(useProposalReviewStore.getState().review).toBeNull());
    expect(useDesignPreviewStore.getState().session).toBeNull();
  });

  it('offers Apply again after a hand edit, when Apply refused the changes before', async () => {
    show();
    start();
    const apply = await screen.findByRole('button', { name: 'Apply' });
    // The card showed no placed bin, so Apply refuses the plan that a new linked bin makes.
    act(() =>
      useLayoutStore.setState({
        layout: createTestLayout({
          bins: [createTestBin({ id: binId('a'), linkedDesignId: designId('d1') })],
        }),
      })
    );
    fireEvent.click(apply);
    expect(await screen.findByText(/changed since the card showed/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
    expect(useDesignerStore.getState().params.width).toBe(1);
    act(() => useDesignerStore.getState().setParams({ depth: 2 }));
    expect(await screen.findByRole('button', { name: 'Apply' })).toBeInTheDocument();
  });

  it('closes Ask AI for the review, and ends the review when the maker opens Ask AI', async () => {
    useAskAiStore.setState({ available: true, open: true });
    show();
    start();
    await screen.findByRole('button', { name: 'Apply' });
    expect(useAskAiStore.getState().open).toBe(false);
    expect(useProposalReviewStore.getState().review).not.toBeNull();
    act(() => useAskAiStore.getState().setOpen(true));
    expect(useProposalReviewStore.getState().review).toBeNull();
    expect(useDesignPreviewStore.getState().session).toBeNull();
  });
});
