import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore, useSelectionStore, useToastStore } from '@/core/store';
import { binId } from '@/core/types';
import type { BinId } from '@/core/types';
import { getStaticTranslation } from '@/i18n';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { layoutCommands } from '@/test/layoutCommands';
import { removeBins } from './removeBins';

const HERE = binId('here');
const GONE = binId('gone');

describe('removeBins with the id of a bin that is already gone', () => {
  beforeEach(() => {
    resetAllStores();
    useLayoutStore.setState({ layout: createTestLayout({ bins: [createTestBin({ id: HERE })] }) });
    useHistoryStore.getState().clear();
  });

  function remove(ids: readonly BinId[]) {
    const record = vi.spyOn(mlTracking, 'trackBinsDeletion');
    onTestFinished(() => record.mockRestore());
    useSelectionStore.getState().setSelectedBins([...ids]);
    removeBins(ids, 'bulk', {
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

  it('reports nothing when no bin is left to delete', () => {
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
});
