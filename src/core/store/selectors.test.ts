// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useLayoutStore } from '@/core/store/layout';
import { useSelectionStore } from '@/core/store/selection';
import { selectBins, useSelectedBins } from '@/core/store/selectors';
import { resetAllStores, createTestLayout, createTestBin, expectOk } from '@/test/testUtils';
import { STAGING_ID } from '@/core/constants';
import { binId, gridUnits, layerId as toLayerId } from '@/core/types';
import { layoutCommands } from '@/test/layoutCommands';

describe('store selectors', () => {
  beforeEach(() => {
    resetAllStores();
  });

  describe('selectBins', () => {
    it('extracts bins from layout state', () => {
      const state = useLayoutStore.getState();
      expect(selectBins(state)).toBe(state.layout.bins);
    });
  });

  describe('useSelectedBins', () => {
    it('returns full bin objects for selected IDs', () => {
      const layout = createTestLayout();
      const layerId = layout.layers[0].id;
      useLayoutStore.setState({ layout });

      const r1 = layoutCommands.addBin(
        createTestBin({ layerId, x: gridUnits(0), y: gridUnits(0) })
      );
      const r2 = layoutCommands.addBin(
        createTestBin({ layerId, x: gridUnits(1), y: gridUnits(0) })
      );
      const id1 = expectOk(r1);
      const id2 = expectOk(r2);

      useSelectionStore.setState({ selectedBinIds: [id1, id2] });

      const { result } = renderHook(() => useSelectedBins());
      expect(result.current).toHaveLength(2);
      expect(result.current.map((b) => b.id)).toContain(id1);
      expect(result.current.map((b) => b.id)).toContain(id2);
    });

    it('returns empty array when nothing selected', () => {
      useSelectionStore.setState({ selectedBinIds: [] });

      const { result } = renderHook(() => useSelectedBins());
      expect(result.current).toHaveLength(0);
    });

    it('filters out IDs that no longer exist in layout', () => {
      const layout = createTestLayout();
      const layerId = layout.layers[0].id;
      useLayoutStore.setState({ layout });

      const r1 = layoutCommands.addBin(
        createTestBin({ layerId, x: gridUnits(0), y: gridUnits(0) })
      );
      const id1 = expectOk(r1);

      // Select a valid ID and a fake one
      useSelectionStore.setState({ selectedBinIds: [id1, binId('nonexistent')] });

      const { result } = renderHook(() => useSelectedBins());
      expect(result.current).toHaveLength(1);
      expect(result.current[0].id).toBe(id1);
    });
  });
});
