import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { connectSelectionPruning, eventBus } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore, useSelectionStore, useToastStore } from '@/core/store';
import { binId, gridUnits } from '@/core/types';
import type { Bin } from '@/core/types';
import { useBinInspector } from '@/features/bin-inspector';
import { CommandPalette } from '@/features/command-palette';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import type { DeleteMethod } from '@/shared/analytics/useMLTracking';
import { useSelectionActions } from '@/shared/hooks/useSelectionActions';
import { useKeyboard } from '@/shell/keyboard';
import { BinContextMenu } from '@/shell/Mobile/BinContextMenu';
import { MultiBinContextMenu } from '@/shell/Mobile/MultiBinContextMenu';
import {
  createTestBin,
  createTestKnifePair,
  createTestLayout,
  resetAllStores,
} from '@/test/testUtils';

interface EntryPoint {
  readonly name: string;
  readonly method: DeleteMethod;
  readonly messages: readonly string[];
  readonly remove: (bin: Bin) => void | Promise<void>;
}

const MENU = { position: { x: 0, y: 0 }, onClose: () => {} };

const ENTRY_POINTS: readonly EntryPoint[] = [
  {
    name: 'the Delete key',
    method: 'key',
    messages: [],
    remove: () => {
      renderHook(() => useKeyboard());
      fireEvent.keyDown(window, { key: 'Delete' });
    },
  },
  {
    name: 'the menu of one bin',
    method: 'context_menu',
    messages: [],
    remove: (bin) => {
      render(<BinContextMenu bin={bin} {...MENU} />);
      fireEvent.click(screen.getByText('Delete'));
    },
  },
  {
    name: 'the menu of a selection',
    method: 'bulk',
    messages: ['Deleted 2 bins'],
    remove: (bin) => {
      render(<MultiBinContextMenu binIds={[bin.id]} {...MENU} />);
      fireEvent.click(screen.getByText('Delete all'));
    },
  },
  {
    name: 'the inspector',
    method: 'inspector',
    messages: [],
    remove: () => {
      const { result } = renderHook(() => useBinInspector());
      act(() => result.current.confirmDelete());
    },
  },
  {
    name: 'the selection bar',
    method: 'bulk',
    messages: ['Deleted 2 bins'],
    remove: () => {
      const { result } = renderHook(() => useSelectionActions());
      act(() => result.current.deleteAll());
    },
  },
  {
    name: 'the command palette',
    method: 'bulk',
    messages: ['Deleted 2 bins'],
    remove: async () => {
      render(<CommandPalette open onOpenChange={() => {}} />);
      await act(async () => {
        fireEvent.click(screen.getByText('Delete selected'));
        // The palette runs a command one frame after it closes.
        await new Promise(requestAnimationFrame);
      });
    },
  },
];

const binIds = (): string[] => useLayoutStore.getState().layout.bins.map((bin) => bin.id);

describe('a delete of one half of a pair', () => {
  const [block, rest] = createTestKnifePair();
  const kept = createTestBin({ id: binId('kept'), x: gridUnits(6) });
  let disconnectPruning: () => void;

  beforeEach(() => {
    resetAllStores();
    // cmdk scrolls to the active item, and jsdom has no scrollIntoView.
    Element.prototype.scrollIntoView = vi.fn();
    disconnectPruning = connectSelectionPruning(eventBus);
    useLayoutStore.setState({ layout: createTestLayout({ bins: [block, rest, kept] }) });
    useSelectionStore.getState().setSelectedBins([rest.id]);
    useHistoryStore.getState().clear();
  });

  afterEach(() => {
    disconnectPruning();
    vi.restoreAllMocks();
  });

  it.each(ENTRY_POINTS)('from $name is one delete of both halves', async (entryPoint) => {
    const { method, messages, remove } = entryPoint;
    const record = vi.spyOn(mlTracking, 'trackBinsDeletion');

    await remove(rest);

    expect(binIds()).toEqual(['kept']);
    expect(useSelectionStore.getState().selectedBinIds).toEqual([]);
    expect(record.mock.calls).toEqual([[[block, rest], method]]);
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual(messages);
    expect(useHistoryStore.getState().past).toHaveLength(1);

    act(() => useHistoryStore.getState().undo());

    expect(binIds()).toEqual(['block', 'rest', 'kept']);
    expect(useSelectionStore.getState().selectedBinIds).toEqual([rest.id]);
  });
});
