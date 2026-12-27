import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { layoutRevision } from '@/core/cqrs/changeSet';
import type { ChangeSet } from '@/core/cqrs/changeSet';
import { err, ok } from '@/core/result';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { useToastStore } from '@/core/store/toast';
import { layoutId } from '@/core/types';
import { useProposalReviewStore } from '@/shared/changes/proposalReview';
import type * as Hooks from '@/shared/hooks';
import { PREVIEW_KEPT } from '@/shared/utils/previewEdits';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { AskAiProposalReview } from './AskAiProposalReview';

const switcher = vi.hoisted(() => ({ switchLayout: vi.fn() }));
vi.mock('@/shared/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof Hooks>()),
  useLayoutSwitcher: () => switcher,
}));

const layout = createTestLayout({ name: 'Desk' });

const changeSet = (forLayout: string): ChangeSet => ({
  v: 1,
  layoutId: forLayout,
  baseRev: layoutRevision(layout),
  summary: 'Add a bin for M3 screws',
  ops: [
    {
      op: 'addBin',
      layer: { id: layout.layers[0]?.id ?? '' },
      x: 2,
      y: 1,
      width: 1,
      depth: 1,
      height: 3,
      label: 'M3 screws',
    },
  ],
});

const entry = (id: string) => ({
  id: layoutId(id),
  name: id,
  createdAt: 1,
  modifiedAt: 2,
  preview: {
    drawerWidth: layout.drawer.width,
    drawerDepth: layout.drawer.depth,
    drawerHeight: layout.drawer.height,
    binCount: 0,
    layerCount: 1,
    binMap: [],
  },
});

function start(forLayout: string): () => void {
  const onApplied = vi.fn();
  useProposalReviewStore
    .getState()
    .startReview({ kind: 'layout', changeSet: changeSet(forLayout), onApplied });
  return onApplied;
}

beforeEach(() => {
  resetAllStores();
  useProposalReviewStore.setState({ review: null });
  switcher.switchLayout.mockReset();
  switcher.switchLayout.mockImplementation(async (id: string) => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    useLayoutStore.setState({ activeLayoutId: layoutId(id) });
    return ok(undefined);
  });
  useLayoutStore.setState({ layout, activeLayoutId: layoutId('desk') });
  useLibraryStore.setState({
    library: {
      ...useLibraryStore.getState().library,
      activeLayoutId: layoutId('desk'),
      entries: [entry('desk'), entry('bench')],
    },
  });
});

describe('AskAiProposalReview', () => {
  it('shows nothing while the maker reviews no proposal', () => {
    const { container } = render(<AskAiProposalReview />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the changes on the open layout, applies them as the maker says, and ends the review', async () => {
    render(<AskAiProposalReview />);
    const onApplied = start('desk');
    expect(await screen.findByText('Add a bin for M3 screws')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Changes from an assistant' })).toBeInTheDocument();
    expect(switcher.switchLayout).not.toHaveBeenCalled();
    const before = useLayoutStore.getState().layout.bins.length;
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(useLayoutStore.getState().layout.bins).toHaveLength(before + 1);
    expect(onApplied).toHaveBeenCalledTimes(1);
    expect(useProposalReviewStore.getState().review).toBeNull();
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
      'Applied the changes from the assistant. One Undo reverts them.',
    ]);
  });

  it('opens the layout that the proposal is for before it shows the changes', async () => {
    render(<AskAiProposalReview />);
    start('bench');
    expect(await screen.findByRole('button', { name: 'Apply' })).toBeInTheDocument();
    expect(switcher.switchLayout).toHaveBeenCalledWith(layoutId('bench'));
  });

  it('ends without a dialog when the maker keeps the open preview', async () => {
    switcher.switchLayout.mockResolvedValue(err(PREVIEW_KEPT));
    const onApplied = start('bench');
    render(<AskAiProposalReview />);
    await waitFor(() => expect(useProposalReviewStore.getState().review).toBeNull());
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onApplied).not.toHaveBeenCalled();
  });

  it('keeps the proposal pending when the maker does not apply it', async () => {
    render(<AskAiProposalReview />);
    const onApplied = start('desk');
    const before = useLayoutStore.getState().layout.bins.length;
    fireEvent.click(await screen.findByRole('button', { name: "Don't apply" }));
    expect(useLayoutStore.getState().layout.bins).toHaveLength(before);
    expect(onApplied).not.toHaveBeenCalled();
    expect(useProposalReviewStore.getState().review).toBeNull();
  });

  it('says that the layout is not on this device, and applies nothing', async () => {
    render(<AskAiProposalReview />);
    const onApplied = start('garage');
    expect(await screen.findByText(/is not on this device yet/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onApplied).not.toHaveBeenCalled();
    expect(useProposalReviewStore.getState().review).toBeNull();
  });

  it('shows a second proposal after the first one ends', async () => {
    render(<AskAiProposalReview />);
    start('desk');
    fireEvent.click(await screen.findByRole('button', { name: "Don't apply" }));
    const second = start('desk');
    fireEvent.click(await screen.findByRole('button', { name: 'Apply' }));
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('shows nothing of the last proposal while the layout of a new one opens', async () => {
    render(<AskAiProposalReview />);
    start('desk');
    fireEvent.click(await screen.findByRole('button', { name: "Don't apply" }));
    act(() => void start('garage'));
    expect(screen.queryByRole('button', { name: 'Apply' })).not.toBeInTheDocument();
    expect(await screen.findByText(/is not on this device yet/)).toBeInTheDocument();
  });
});
