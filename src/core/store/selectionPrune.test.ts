import { describe, it, expect } from 'vitest';
import { fallbackActiveLayerId, pruneSelection } from './selectionPrune';
import { INITIAL_SELECTION_STATE } from './selection';
import type { SelectionState } from './selection';
import { binId, categoryId, heightUnits, layerId } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';

const layout = createTestLayout({
  layers: [
    { id: layerId('bottom'), name: 'Bottom', height: heightUnits(1) },
    { id: layerId('top'), name: 'Top', height: heightUnits(1) },
  ],
  bins: [createTestBin({ id: binId('kept'), layerId: layerId('bottom') })],
});

function selection(overrides: Partial<SelectionState>): SelectionState {
  return { ...INITIAL_SELECTION_STATE, ...overrides };
}

describe('pruneSelection', () => {
  it('drops only the ids that the layout no longer holds', () => {
    const pruned = pruneSelection(
      layout,
      selection({
        selectedBinIds: [binId('kept'), binId('gone')],
        focusedBinId: binId('gone'),
        quickLabelBinId: binId('kept'),
        activeLayerId: layerId('bottom'),
        activeCategoryId: layout.categories[0].id,
      })
    );

    expect(pruned).toEqual({ selectedBinIds: ['kept'], focusedBinId: null });
  });

  it('moves a missing active layer to the top layer and a missing category to the first', () => {
    const pruned = pruneSelection(
      layout,
      selection({ activeLayerId: layerId('gone'), activeCategoryId: categoryId('gone') })
    );

    expect(pruned.activeLayerId).toBe('top');
    expect(pruned.activeCategoryId).toBe(layout.categories[0].id);
    expect(fallbackActiveLayerId(layout)).toBe('top');
  });
});
