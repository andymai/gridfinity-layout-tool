import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore, useSelectionStore, useToastStore } from '@/core/store';
import { binId } from '@/core/types';
import type { BinId } from '@/core/types';
import { getStaticTranslation } from '@/i18n';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import type { DeleteMethod } from '@/shared/analytics/useMLTracking';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { layoutCommands } from '@/test/layoutCommands';
import { removeBins } from './removeBins';

const HERE = binId('here');
const GONE = binId('gone');

describe('removeBins', () => {
  beforeEach(() => {
    resetAllStores();
    useLayoutStore.setState({ layout: createTestLayout({ bins: [createTestBin({ id: HERE })] }) });
    useHistoryStore.getState().clear();
  });

  function remove(ids: readonly BinId[], method: DeleteMethod = 'bulk') {
    const record = vi.spyOn(mlTracking, 'trackBinsDeletion');
    onTestFinished(() => record.mockRestore());
    useSelectionStore.getState().setSelectedBins([...ids]);
    removeBins(ids, method, {
      deleteBins: layoutCommands.deleteBins,
      addToast: useToastStore.getState().addToast,
      t: getStaticTranslation,
    });
    return {
      recorded: record.mock.calls.map(([bins]) => bins.map((bin) => bin.id)),
      left: useLayoutStore.getState().layout.bins.map((bin) => bin.id),
      toasts: useToastStore.getState().toasts.map((toast) => toast.message),
      undoSteps: useHistoryStore.getState().past.length,
      selected: useSelectionStore.getState().selectedBinIds,
    };
  }

  it('reports nothing when each bin is already gone', () => {
    expect(remove([GONE])).toEqual({
      recorded: [],
      left: [HERE],
      toasts: [],
      undoSteps: 0,
      selected: [],
    });
  });

  it('counts only the bins that it deletes', () => {
    expect(remove([GONE, HERE])).toEqual({
      recorded: [[HERE]],
      left: [],
      toasts: ['Deleted 1 bin'],
      undoSteps: 1,
      selected: [],
    });
  });

  it('records the bins while the layout still has them', () => {
    const inLayout: BinId[][] = [];
    const record = vi.spyOn(mlTracking, 'trackBinsDeletion').mockImplementation(() => {
      inLayout.push(useLayoutStore.getState().layout.bins.map((bin) => bin.id));
    });
    onTestFinished(() => record.mockRestore());

    removeBins([HERE], 'key', {
      deleteBins: layoutCommands.deleteBins,
      addToast: useToastStore.getState().addToast,
      t: getStaticTranslation,
    });

    expect(inLayout).toEqual([[HERE]]);
    expect(useLayoutStore.getState().layout.bins).toEqual([]);
  });

  it('shows the message of a bulk delete for a short time', () => {
    remove([HERE]);

    expect(useToastStore.getState().toasts).toMatchObject([{ type: 'success', duration: 2000 }]);
  });

  it.each(['key', 'context_menu', 'inspector'] as const)(
    'deletes without a message when the method is %s',
    (method) => {
      expect(remove([HERE], method)).toEqual({
        recorded: [[HERE]],
        left: [],
        toasts: [],
        undoSteps: 1,
        selected: [],
      });
    }
  );
});
