import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { SyncDimensionsDialog } from './SyncDimensionsDialog';
import { useLinkingStore } from '../../../store';
import type { SyncResult } from '../../../types';
import { binId, designId } from '@/core/types';

const executeSyncFromDesign = vi.hoisted(() => vi.fn<() => Promise<SyncResult>>());

vi.mock('../../../hooks', () => ({
  useBinLinking: () => ({ executeSyncFromDesign }),
}));

function ask(design: string): void {
  useLinkingStore.getState().showSyncDialog(
    [binId(`${design}-bin`)],
    designId(design),
    design,
    {
      matched: false,
      design: { width: 3, depth: 3, height: 4 },
      bin: { width: 2, depth: 2, height: 4 },
      differences: { width: true, depth: true, height: false },
    },
    [{ binId: binId(`${design}-bin`), canSync: true }],
    false
  );
}

describe('SyncDimensionsDialog with prompts for several designs', () => {
  beforeEach(() => {
    useLinkingStore.setState({ pendingSync: null, queuedSyncs: [], declinedSyncs: {} });
    executeSyncFromDesign.mockReset();
  });

  it('updates once for a double click, and leaves the next prompt open', async () => {
    let finish: () => void = () => undefined;
    executeSyncFromDesign.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ synced: [], unlinked: [], totalLinked: 1 });
        })
    );
    ask('parent');
    ask('variant');
    render(<SyncDimensionsDialog />);

    const update = screen.getByRole('button', { name: 'Update bins' });
    fireEvent.click(update);
    fireEvent.click(update);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await act(async () => finish());

    expect(executeSyncFromDesign).toHaveBeenCalledTimes(1);
    expect(useLinkingStore.getState().pendingSync?.designId).toBe('variant');
    expect(useLinkingStore.getState().declinedSyncs).toEqual({});
  });

  it('waits until the notice about the design is closed', () => {
    useLinkingStore
      .getState()
      .showDesignerUpdatedDialog(binId('resized'), designId('parent'), 'parent', {});
    ask('parent');
    render(<SyncDimensionsDialog />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    act(() => useLinkingStore.getState().hideDesignerUpdatedDialog());

    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
