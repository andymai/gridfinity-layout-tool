import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { connectSelectionPruning, eventBus } from '@/core/cqrs';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore, useSelectionStore, useToastStore } from '@/core/store';
import { binId, gridUnits } from '@/core/types';
import type { Bin } from '@/core/types';
import { useBinInspector } from '@/features/bin-inspector';
import { useActionHandlers } from '@/features/command-palette/components/CommandPalette/commandPaletteActionHandlers';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import type { DeleteMethod } from '@/shared/analytics/useMLTracking';
import { useKeyboard } from '@/shell/keyboard';
import { BinContextMenu } from '@/shell/Mobile/BinContextMenu';
import { MultiBinContextMenu } from '@/shell/Mobile/MultiBinContextMenu';
import {
  createTestBin,
  createTestKnifePair,
  createTestLayout,
  resetAllStores,
} from '@/test/testUtils';
import { useSelectionActions } from './useSelectionActions';

interface EntryPoint {
  readonly name: string;
  readonly method: DeleteMethod;
  readonly remove: (bin: Bin) => void;
}

const MENU = { position: { x: 0, y: 0 }, onClose: () => {} };

const ENTRY_POINTS: readonly EntryPoint[] = [
  {
    name: 'the Delete key',
    method: 'key',
    remove: () => {
      renderHook(() => useKeyboard());
      fireEvent.keyDown(window, { key: 'Delete' });
    },
  },
  {
    name: 'the menu of one bin',
    method: 'context_menu',
    remove: (bin) => {
      render(<BinContextMenu bin={bin} {...MENU} />);
      fireEvent.click(screen.getByText('Delete'));
    },
  },
  {
    name: 'the menu of a selection',
    method: 'bulk',
    remove: (bin) => {
      render(<MultiBinContextMenu binIds={[bin.id]} {...MENU} />);
      fireEvent.click(screen.getByText('Delete all'));
    },
  },
  {
    name: 'the inspector',
    method: 'inspector',
    remove: () => {
      const { result } = renderHook(() => useBinInspector());
      act(() => result.current.confirmDelete());
    },
  },
  {
    name: 'the selection bar',
    method: 'bulk',
    remove: () => {
      const { result } = renderHook(() => useSelectionActions());
      act(() => result.current.deleteAll());
    },
  },
  {
    name: 'the command palette',
    method: 'bulk',
    remove: () => {
      const { result } = renderHook(() => useActionHandlers());
      act(() => result.current['delete-selected']?.());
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
    disconnectPruning = connectSelectionPruning(eventBus);
    useLayoutStore.setState({ layout: createTestLayout({ bins: [block, rest, kept] }) });
    useSelectionStore.getState().setSelectedBins([rest.id]);
    useHistoryStore.getState().clear();
  });

  afterEach(() => {
    disconnectPruning();
    vi.restoreAllMocks();
  });

  it.each(ENTRY_POINTS)('from $name is one delete of both halves', ({ method, remove }) => {
    const record = vi.spyOn(mlTracking, 'trackBinsDeletion');

    remove(rest);

    expect(binIds()).toEqual(['kept']);
    expect(useSelectionStore.getState().selectedBinIds).toEqual([]);
    expect(record.mock.calls).toEqual([[[block, rest], method]]);
    expect(useToastStore.getState().toasts).toMatchObject([
      { message: 'Deleted 2 bins', type: 'success', duration: 2000 },
    ]);
    expect(useHistoryStore.getState().past).toHaveLength(1);

    act(() => useHistoryStore.getState().undo());

    expect(binIds()).toEqual(['block', 'rest', 'kept']);
    expect(useSelectionStore.getState().selectedBinIds).toEqual([rest.id]);
  });
});
