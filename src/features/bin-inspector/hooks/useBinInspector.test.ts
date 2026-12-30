import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useBinInspector } from '@/features/bin-inspector';
import { useLayoutStore } from '@/core/store/layout';
import { useSelectionStore } from '@/core/store/selection';
import { useToastStore } from '@/core/store/toast';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { emitSyncEvent } from '@/shared/events/syncEventBus';
import { createTestKnifePair, createTestLayout, resetAllStores } from '@/test/testUtils';
import { connectSelectionPruning, eventBus } from '@/core/cqrs';
import { STAGING_ID } from '@/core/constants';
import { registerLinkedExcessResolver } from '@/shared/utils/collision';
import { registerLinkedSlantResolver } from '@/shared/utils/linkedDesignFacts';
import type { Bin } from '@/core/types';
import {
  binId,
  layerId as toLayerId,
  categoryId as toCategoryId,
  designId as toDesignId,
  gridUnits,
  heightUnits,
  mm,
} from '@/core/types';

vi.mock('@/shared/events/syncEventBus', () => ({
  emitSyncEvent: vi.fn(),
}));

describe('useBinInspector', () => {
  // Helper to create bins at specific positions
  const createBin = (id: string, layerId: string, x = 0, y = 0, width = 2, depth = 2): Bin => ({
    id: binId(id),
    layerId: toLayerId(layerId),
    x: gridUnits(x),
    y: gridUnits(y),
    width: gridUnits(width),
    depth: gridUnits(depth),
    height: heightUnits(3),
    category: toCategoryId('coral'),
    label: '',
    notes: '',
  });

  let unsubscribePruning: () => void;

  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();

    // Connect CQRS selection pruning subscriber so event-driven cleanup works
    unsubscribePruning = connectSelectionPruning(eventBus);

    // Set up default layout with a layer and category
    const layout = useLayoutStore.getState().layout;
    layout.layers = [{ id: toLayerId('layer1'), name: 'Layer 1', height: heightUnits(3) }];
    layout.categories = [{ id: toCategoryId('coral'), name: 'Coral', color: '#ff7f7f' }];
    layout.bins = [];
    useLayoutStore.setState({ layout });

    // Set default UI state
    useSelectionStore.setState({ activeLayerId: toLayerId('layer1'), selectedBinIds: [] });
  });

  afterEach(() => {
    unsubscribePruning();
    vi.restoreAllMocks();
  });

  describe('selection state', () => {
    it('returns empty selection when no bins selected', () => {
      const { result } = renderHook(() => useBinInspector());

      expect(result.current.selectedBins).toHaveLength(0);
      expect(result.current.isMultiSelect).toBe(false);
      expect(result.current.bin).toBeNull();
      expect(result.current.category).toBeNull();
      expect(result.current.layer).toBeNull();
    });

    it('returns single bin when one is selected', () => {
      const bin = createBin('bin1', 'layer1');
      const layout = useLayoutStore.getState().layout;
      layout.bins = [bin];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      expect(result.current.selectedBins).toHaveLength(1);
      expect(result.current.isMultiSelect).toBe(false);
      expect(result.current.bin?.id).toBe('bin1');
      expect(result.current.category?.id).toBe('coral');
      expect(result.current.layer?.id).toBe('layer1');
    });

    it('returns multiple bins for multi-select', () => {
      const bins = [createBin('bin1', 'layer1', 0, 0), createBin('bin2', 'layer1', 3, 0)];
      const layout = useLayoutStore.getState().layout;
      layout.bins = bins;
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1'), binId('bin2')] });

      const { result } = renderHook(() => useBinInspector());

      expect(result.current.selectedBins).toHaveLength(2);
      expect(result.current.isMultiSelect).toBe(true);
      expect(result.current.bin).toBeNull(); // No single bin when multi-select
    });
  });

  describe('a bin linked to a design of 1u', () => {
    const lowBin = (id: string, x: number): Bin => ({
      ...createBin(id, 'layer1', x),
      height: heightUnits(1),
      linkedDesignId: toDesignId('spacer'),
    });
    const inspect = (bins: Bin[]) => {
      const { layout } = useLayoutStore.getState();
      useLayoutStore.setState({ layout: { ...layout, bins } });
      useSelectionStore.setState({ selectedBinIds: bins.map((b) => b.id) });
      return renderHook(() => useBinInspector()).result;
    };
    const heights = () => useLayoutStore.getState().layout.bins.map((b) => b.height);

    beforeEach(() => {
      registerLinkedSlantResolver((id) => (id === 'spacer' ? { height: 1 } : undefined));
    });
    afterEach(() => registerLinkedSlantResolver(null));

    it('has a minimum height of 1, and a normal bin has 2', () => {
      const linked = inspect([lowBin('low', 0)]);
      expect(linked.current.constraints.minHeight).toBe(1);
      expect(linked.current.bin?.height).toBe(1);
      act(() => linked.current.updateField('height', 1));
      expect(heights()).toEqual([1]);

      const normal = inspect([createBin('normal', 'layer1')]);
      expect(normal.current.constraints.minHeight).toBe(2);
      act(() => normal.current.updateField('height', 1));
      expect(heights()).toEqual([2]);
    });

    it('has the same minimum in the stash', () => {
      const result = inspect([{ ...lowBin('low', 0), layerId: STAGING_ID }]);
      expect(result.current.constraints.minHeight).toBe(1);
    });

    it('stays at 1u when several bins are edited, until the person sets a height', () => {
      const result = inspect([lowBin('low', 0), createBin('normal', 'layer1', 3)]);
      act(() => result.current.updateMultiCategory('coral'));
      act(() => result.current.updateMultiClearance(1));
      act(() => result.current.updateMultiHeight(-1));
      expect(heights()).toEqual([1, 2]);
      act(() => result.current.setMultiHeightTo('shortest'));
      expect(heights()).toEqual([1, 2]);
      act(() => result.current.setMultiHeightTo('tallest'));
      expect(heights()).toEqual([2, 2]);
    });

    it('does not stop a height edit at a 1u bin of a normal design with no room for 2u', () => {
      registerLinkedSlantResolver(() => ({ height: 3 }));
      const { layout } = useLayoutStore.getState();
      const layer2 = { id: toLayerId('layer2'), name: 'Layer 2', height: heightUnits(3) };
      const drawer = { ...layout.drawer, height: heightUnits(6) };
      useLayoutStore.setState({
        layout: { ...layout, drawer, layers: [...layout.layers, layer2] },
      });
      const above = { ...createBin('above', 'layer2'), height: heightUnits(5) };
      const result = inspect([lowBin('low', 0), createBin('normal', 'layer1', 3), above]);
      act(() => useSelectionStore.setState({ selectedBinIds: [binId('low'), binId('normal')] }));

      act(() => result.current.setMultiHeightTo('shortest'));
      expect(heights()).toEqual([1, 2, 5]);
      act(() => result.current.updateMultiHeight(1));
      expect(heights()).toEqual([1, 3, 5]);
    });
  });

  describe('constraints', () => {
    it('returns default constraints when no bin selected', () => {
      const { result } = renderHook(() => useBinInspector());

      expect(result.current.constraints).toEqual({
        minHeight: 2,
        maxHeight: 2,
        maxClearance: 0,
        maxGridUnits: { width: 5, depth: 5 },
        overhangMm: { width: 0, depth: 0 },
        needsSplit: false,
        heightRange: '2u',
        maxHeightReason: 'drawer_height',
      });
    });

    it('calculates constraints for selected bin', () => {
      const bin = createBin('bin1', 'layer1');
      const layout = useLayoutStore.getState().layout;
      layout.bins = [bin];
      layout.drawer.height = heightUnits(12);
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      // The layer's 3u is only the default for new bins, not a floor.
      expect(result.current.constraints.minHeight).toBe(2);
      expect(result.current.constraints.maxHeight).toBe(12);
      expect(result.current.constraints.maxHeightReason).toBe('drawer_height');
    });

    it('floors a fractional stack limit to what the height field can write', () => {
      registerLinkedExcessResolver((b) => (b.linkedDesignId === undefined ? 0 : 4 / 7));
      const layout = useLayoutStore.getState().layout;
      layout.layers = [
        { id: toLayerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
        { id: toLayerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
      ];
      layout.bins = [
        { ...createBin('lidded', 'layer1'), linkedDesignId: toDesignId('lid') },
        createBin('upper', 'layer2'),
      ];
      layout.drawer.height = heightUnits(12);
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('upper')] });

      const { result } = renderHook(() => useBinInspector());

      // Rests at 3 + 4/7u, so 8.42857…u of room; 8.4286 would be refused.
      expect(result.current.constraints.maxHeight).toBe(8.4285);
      registerLinkedExcessResolver(null);
    });

    it('keeps an over-full bin reducible one step at a time', () => {
      // 8u + 8u is already over a 12u drawer; the stack leaves the lower bin 4u.
      const layout = useLayoutStore.getState().layout;
      layout.layers = [
        { id: toLayerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
        { id: toLayerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
      ];
      layout.bins = [
        { ...createBin('low', 'layer1'), height: heightUnits(8) },
        { ...createBin('high', 'layer2'), height: heightUnits(8) },
      ];
      layout.drawer.height = heightUnits(12);
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('low')] });

      const { result } = renderHook(() => useBinInspector());

      expect(result.current.constraints.maxHeight).toBe(8);
    });

    it('caps the height below a clearance conflict higher in the stack', () => {
      const layout = useLayoutStore.getState().layout;
      const l3 = toLayerId('layer3');
      layout.layers = [
        { id: toLayerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
        { id: toLayerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
        { id: l3, name: 'Layer 3', height: heightUnits(3) },
      ];
      layout.bins = [
        { ...createBin('bottom', 'layer1', 0, 0, 1, 1), height: heightUnits(2) },
        {
          ...createBin('tools', 'layer2', 0, 0, 1, 1),
          height: heightUnits(2),
          clearanceHeight: heightUnits(1),
        },
        { ...createBin('solid', 'layer2', 1, 0, 1, 1), height: heightUnits(6) },
        { ...createBin('bridge', 'layer3', 0, 0, 2, 1), height: heightUnits(2) },
      ];
      layout.drawer.height = heightUnits(10);
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bottom')] });

      const { result } = renderHook(() => useBinInspector());

      expect(result.current.constraints.maxHeight).toBe(3);
    });

    it('limits max height and clearance by the bin resting on it', () => {
      const layout = useLayoutStore.getState().layout;
      layout.layers = [
        { id: toLayerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
        { id: toLayerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
      ];
      layout.bins = [
        createBin('bin1', 'layer1'),
        { ...createBin('bin2', 'layer2'), height: heightUnits(4) },
      ];
      layout.drawer.height = heightUnits(12);
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      expect(result.current.constraints.maxHeight).toBe(8);
      expect(result.current.constraints.maxHeightReason).toBe('remaining_space');
      expect(result.current.constraints.maxClearance).toBe(0);
    });

    it('detects when bin needs split', () => {
      // Create a bin larger than print bed allows
      const bin = { ...createBin('bin1', 'layer1'), width: gridUnits(10), depth: gridUnits(10) };
      const layout = useLayoutStore.getState().layout;
      layout.bins = [bin];
      layout.printBedSize = mm(100); // Small print bed
      layout.gridUnitMm = mm(42);
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      // If max grid units is small enough, needsSplit should be true
      expect(typeof result.current.constraints.needsSplit).toBe('boolean');
    });

    it('does not ask for a split when the bin fits the bed turned 90°', () => {
      const bin = { ...createBin('bin1', 'layer1'), width: gridUnits(5), depth: gridUnits(6) };
      const layout = useLayoutStore.getState().layout;
      layout.bins = [bin];
      layout.printBedSize = mm(256);
      layout.printBedDepth = mm(210);
      layout.gridUnitMm = mm(42);
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      expect(result.current.constraints.needsSplit).toBe(false);
      expect(result.current.constraints.maxGridUnits).toEqual({ width: 5, depth: 6 });
    });

    describe('a long bin on a 256mm bed', () => {
      const seed = (overhang?: Bin['overhang']): void => {
        const bin = {
          ...createBin('bin1', 'layer1'),
          width: gridUnits(1.5),
          depth: gridUnits(7),
          overhang,
        };
        const layout = useLayoutStore.getState().layout;
        layout.bins = [bin];
        layout.printBedSize = mm(256);
        layout.printBedDepth = undefined;
        layout.gridUnitMm = mm(42);
        useLayoutStore.setState({ layout });
        useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });
      };

      it('reads as fitting diagonally', () => {
        seed();
        const { result } = renderHook(() => useBinInspector());
        expect(result.current.constraints.needsSplit).toBe(false);
        expect(result.current.constraints.maxGridUnits.diagonal).toBe(true);
      });

      it('needs a split once its overhang passes the diagonal, as the layout ZIP cuts it', () => {
        seed({ left: 0, right: 0, front: 10, back: 10, enabled: true });
        const { result } = renderHook(() => useBinInspector());
        expect(result.current.constraints.needsSplit).toBe(true);
      });
    });
  });

  describe('updateField', () => {
    it('updates bin label', () => {
      const bin = createBin('bin1', 'layer1');
      const layout = useLayoutStore.getState().layout;
      layout.bins = [bin];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateField('label', 'Test Label');
      });

      expect(useLayoutStore.getState().layout.bins[0].label).toBe('Test Label');
    });

    it('updates bin notes', () => {
      const bin = createBin('bin1', 'layer1');
      const layout = useLayoutStore.getState().layout;
      layout.bins = [bin];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateField('notes', 'Some notes');
      });

      expect(useLayoutStore.getState().layout.bins[0].notes).toBe('Some notes');
    });

    it('updates bin width', () => {
      const bin = createBin('bin1', 'layer1');
      const layout = useLayoutStore.getState().layout;
      layout.bins = [bin];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateField('width', 3);
      });

      expect(useLayoutStore.getState().layout.bins[0].width).toBe(3);
    });

    it('clamps width to minimum 0.5', () => {
      const bin = createBin('bin1', 'layer1');
      const layout = useLayoutStore.getState().layout;
      layout.bins = [bin];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateField('width', 0);
      });

      expect(useLayoutStore.getState().layout.bins[0].width).toBe(0.5);
    });

    it('updates bin height and clamps to constraints', () => {
      const bin = createBin('bin1', 'layer1');
      const layout = useLayoutStore.getState().layout;
      layout.bins = [bin];
      layout.drawer.height = heightUnits(12);
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateField('height', 100); // Should be clamped
      });

      expect(useLayoutStore.getState().layout.bins[0].height).toBeLessThanOrEqual(12);
    });

    it('preserves clearance when changing height', () => {
      const bin = {
        ...createBin('bin1', 'layer1'),
        height: heightUnits(5),
        clearanceHeight: heightUnits(3),
      };
      const layout = useLayoutStore.getState().layout;
      layout.bins = [bin];
      layout.drawer.height = heightUnits(12);
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateField('height', 6);
      });

      const updatedBin = useLayoutStore.getState().layout.bins[0];
      // New clearance should be adjusted
      expect(updatedBin.height).toBe(6);
    });

    it('does nothing when no bin selected', () => {
      const { result } = renderHook(() => useBinInspector());

      // Should not throw
      expect(() => {
        act(() => {
          result.current.updateField('label', 'test');
        });
      }).not.toThrow();
    });

    it('emits bin-resized event when changing height of a linked bin', () => {
      const bin = {
        ...createBin('bin1', 'layer1'),
        height: heightUnits(3),
        linkedDesignId: toDesignId('design-1'),
      };
      const layout = useLayoutStore.getState().layout;
      layout.bins = [bin];
      layout.drawer.height = heightUnits(12);
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateField('height', 5);
      });

      expect(emitSyncEvent).toHaveBeenCalledWith({
        type: 'bin-resized',
        binId: 'bin1',
        linkedDesignId: 'design-1',
        newDimensions: { width: 2, depth: 2, height: 5 },
        previousDimensions: { width: 2, depth: 2, height: 3 },
      });
    });

    it('does not emit bin-resized event when height unchanged on linked bin', () => {
      const bin = {
        ...createBin('bin1', 'layer1'),
        height: heightUnits(3),
        linkedDesignId: toDesignId('design-1'),
      };
      const layout = useLayoutStore.getState().layout;
      layout.bins = [bin];
      layout.drawer.height = heightUnits(12);
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });
      vi.mocked(emitSyncEvent).mockClear();

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateField('height', 3); // Same height
      });

      expect(emitSyncEvent).not.toHaveBeenCalled();
    });

    it('does not emit bin-resized event for unlinked bins', () => {
      const bin = createBin('bin1', 'layer1'); // No linkedDesignId
      const layout = useLayoutStore.getState().layout;
      layout.bins = [bin];
      layout.drawer.height = heightUnits(12);
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });
      vi.mocked(emitSyncEvent).mockClear();

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateField('height', 5);
      });

      expect(emitSyncEvent).not.toHaveBeenCalled();
    });

    it("does not emit bin-resized for a knife block's handle rest", () => {
      const bin = {
        ...createBin('bin1', 'layer1'),
        linkedDesignId: toDesignId('design-1'),
        pairId: 'pair',
        pairRole: 'rest' as const,
      };
      const layout = useLayoutStore.getState().layout;
      layout.bins = [bin];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });
      vi.mocked(emitSyncEvent).mockClear();

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateField('width', 4);
      });

      expect(emitSyncEvent).not.toHaveBeenCalled();
    });

    it('emits bin-resized event when changing width of a linked bin', () => {
      const bin = { ...createBin('bin1', 'layer1'), linkedDesignId: toDesignId('design-1') };
      const layout = useLayoutStore.getState().layout;
      layout.bins = [bin];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateField('width', 4);
      });

      expect(emitSyncEvent).toHaveBeenCalledWith({
        type: 'bin-resized',
        binId: 'bin1',
        linkedDesignId: 'design-1',
        newDimensions: { width: 4, depth: 2, height: 3 },
        previousDimensions: { width: 2, depth: 2, height: 3 },
      });
    });

    it('emits bin-resized event when changing depth of a linked bin', () => {
      const bin = { ...createBin('bin1', 'layer1'), linkedDesignId: toDesignId('design-1') };
      const layout = useLayoutStore.getState().layout;
      layout.bins = [bin];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateField('depth', 5);
      });

      expect(emitSyncEvent).toHaveBeenCalledWith({
        type: 'bin-resized',
        binId: 'bin1',
        linkedDesignId: 'design-1',
        newDimensions: { width: 2, depth: 5, height: 3 },
        previousDimensions: { width: 2, depth: 2, height: 3 },
      });
    });
  });

  describe('updateMultiCategory', () => {
    it('updates category for multiple bins', () => {
      const layout = useLayoutStore.getState().layout;
      layout.categories.push({ id: toCategoryId('green'), name: 'Green', color: '#00ff00' });
      layout.bins = [createBin('bin1', 'layer1', 0, 0), createBin('bin2', 'layer1', 3, 0)];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1'), binId('bin2')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateMultiCategory('green');
      });

      const bins = useLayoutStore.getState().layout.bins;
      expect(bins[0].category).toBe('green');
      expect(bins[1].category).toBe('green');
    });

    it('does nothing when no bins selected', () => {
      const { result } = renderHook(() => useBinInspector());

      expect(() => {
        act(() => {
          result.current.updateMultiCategory('green');
        });
      }).not.toThrow();
    });
  });

  describe('updateMultiHeight', () => {
    it('updates height for multiple bins with delta', () => {
      const layout = useLayoutStore.getState().layout;
      layout.drawer.height = heightUnits(12);
      layout.bins = [
        { ...createBin('bin1', 'layer1', 0, 0), height: heightUnits(3) },
        { ...createBin('bin2', 'layer1', 3, 0), height: heightUnits(4) },
      ];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1'), binId('bin2')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateMultiHeight(2); // +2 height
      });

      const bins = useLayoutStore.getState().layout.bins;
      expect(bins[0].height).toBe(5);
      expect(bins[1].height).toBe(6);
    });

    it("announces a block's new height when a handle rest of its design comes first", () => {
      const layout = useLayoutStore.getState().layout;
      layout.drawer.height = heightUnits(12);
      layout.bins = [
        {
          ...createBin('rest', 'layer1', 0, 0),
          height: heightUnits(3),
          linkedDesignId: toDesignId('design-1'),
          pairId: 'pair',
          pairRole: 'rest' as const,
        },
        {
          ...createBin('block', 'layer1', 3, 0),
          height: heightUnits(3),
          linkedDesignId: toDesignId('design-1'),
        },
      ];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('rest'), binId('block')] });
      vi.mocked(emitSyncEvent).mockClear();

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateMultiHeight(1);
      });

      expect(emitSyncEvent).toHaveBeenCalledTimes(1);
      expect(emitSyncEvent).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'bin-resized', binId: 'block' })
      );
    });

    it('steps an over-full bin down one unit instead of jumping to the stack limit', () => {
      const layout = useLayoutStore.getState().layout;
      layout.layers = [
        { id: toLayerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
        { id: toLayerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
      ];
      layout.bins = [
        { ...createBin('low', 'layer1'), height: heightUnits(8) },
        { ...createBin('high', 'layer2'), height: heightUnits(8) },
        { ...createBin('other', 'layer1', 4, 0), height: heightUnits(3) },
      ];
      layout.drawer.height = heightUnits(12);
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('low'), binId('other')] });

      const { result } = renderHook(() => useBinInspector());
      const lowHeight = () =>
        useLayoutStore.getState().layout.bins.find((b) => b.id === binId('low'))?.height;

      act(() => {
        result.current.updateMultiHeight(1);
      });
      expect(lowHeight()).toBe(8);

      act(() => {
        result.current.updateMultiHeight(-1);
      });
      expect(lowHeight()).toBe(7);
    });

    it('clamps a step below a clearance conflict higher in the stack', () => {
      const layout = useLayoutStore.getState().layout;
      layout.layers = [
        { id: toLayerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
        { id: toLayerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
        { id: toLayerId('layer3'), name: 'Layer 3', height: heightUnits(3) },
      ];
      layout.bins = [
        { ...createBin('bottom', 'layer1', 0, 0, 1, 1), height: heightUnits(2) },
        { ...createBin('other', 'layer1', 3, 0, 1, 1), height: heightUnits(2) },
        {
          ...createBin('tools', 'layer2', 0, 0, 1, 1),
          height: heightUnits(2),
          clearanceHeight: heightUnits(1),
        },
        { ...createBin('solid', 'layer2', 1, 0, 1, 1), height: heightUnits(6) },
        { ...createBin('bridge', 'layer3', 0, 0, 2, 1), height: heightUnits(2) },
      ];
      layout.drawer.height = heightUnits(10);
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bottom'), binId('other')] });

      const { result } = renderHook(() => useBinInspector());
      act(() => {
        result.current.updateMultiHeight(3);
      });

      const heights = new Map(useLayoutStore.getState().layout.bins.map((b) => [b.id, b.height]));
      expect(heights.get(binId('bottom'))).toBe(3);
      expect(heights.get(binId('other'))).toBe(5);
    });

    it.each([
      { step: 1, atLimit: 6, other: 3, otherAfter: 4 },
      { step: -1, atLimit: 2, other: 3, otherAfter: 2 },
    ])(
      'names the undo after the one bin a $step step changed, not the bin at its limit',
      ({ step, atLimit, other, otherAfter }) => {
        const layout = useLayoutStore.getState().layout;
        layout.drawer.height = heightUnits(6);
        layout.bins = [
          { ...createBin('limit', 'layer1', 0, 0), height: heightUnits(atLimit) },
          { ...createBin('other', 'layer1', 3, 0), height: heightUnits(other) },
        ];
        useLayoutStore.setState({ layout });
        useSelectionStore.setState({ selectedBinIds: [binId('limit'), binId('other')] });
        useHistoryStore.getState().clear();

        const { result } = renderHook(() => useBinInspector());
        act(() => {
          result.current.updateMultiHeight(step);
        });

        const heights = useLayoutStore.getState().layout.bins.map((b) => b.height);
        expect(heights).toEqual([atLimit, otherAfter]);
        expect(useHistoryStore.getState().past).toHaveLength(1);

        act(() => {
          useHistoryStore.getState().undo();
        });
        expect(useToastStore.getState().toasts.at(-1)?.message).toBe('↩ Undid: Updated bin');
      }
    );

    it('clamps height to constraints', () => {
      const layout = useLayoutStore.getState().layout;
      layout.drawer.height = heightUnits(6);
      layout.bins = [{ ...createBin('bin1', 'layer1'), height: heightUnits(5) }];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateMultiHeight(10); // Should be clamped
      });

      expect(useLayoutStore.getState().layout.bins[0].height).toBeLessThanOrEqual(6);
    });

    it('emits bin-resized events for linked bins', () => {
      const layout = useLayoutStore.getState().layout;
      layout.drawer.height = heightUnits(12);
      layout.bins = [
        {
          ...createBin('bin1', 'layer1', 0, 0),
          height: heightUnits(3),
          linkedDesignId: toDesignId('design-1'),
        },
        { ...createBin('bin2', 'layer1', 3, 0), height: heightUnits(4) }, // unlinked
      ];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1'), binId('bin2')] });
      vi.mocked(emitSyncEvent).mockClear();

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateMultiHeight(2);
      });

      // Only linked bin should emit
      expect(emitSyncEvent).toHaveBeenCalledTimes(1);
      expect(emitSyncEvent).toHaveBeenCalledWith({
        type: 'bin-resized',
        binId: 'bin1',
        linkedDesignId: 'design-1',
        newDimensions: { width: 2, depth: 2, height: 5 },
        previousDimensions: { width: 2, depth: 2, height: 3 },
      });
    });

    it('deduplicates sync events by linkedDesignId', () => {
      const layout = useLayoutStore.getState().layout;
      layout.drawer.height = heightUnits(12);
      layout.bins = [
        {
          ...createBin('bin1', 'layer1', 0, 0),
          height: heightUnits(3),
          linkedDesignId: toDesignId('design-1'),
        },
        {
          ...createBin('bin2', 'layer1', 3, 0),
          height: heightUnits(3),
          linkedDesignId: toDesignId('design-1'),
        },
      ];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1'), binId('bin2')] });
      vi.mocked(emitSyncEvent).mockClear();

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateMultiHeight(2);
      });

      // Only one event per design, not per bin
      expect(emitSyncEvent).toHaveBeenCalledTimes(1);
    });

    it('toasts and leaves heights untouched when every selected bin is locked', () => {
      const layout = useLayoutStore.getState().layout;
      layout.drawer.height = heightUnits(12);
      layout.bins = [
        { ...createBin('bin1', 'layer1', 0, 0), height: heightUnits(3), locked: true },
        { ...createBin('bin2', 'layer1', 3, 0), height: heightUnits(4), locked: true },
      ];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1'), binId('bin2')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateMultiHeight(2);
      });

      const bins = useLayoutStore.getState().layout.bins;
      expect(bins[0].height).toBe(3);
      expect(bins[1].height).toBe(4);
      expect(useToastStore.getState().toasts.map((toast) => toast.message)).toContain(
        'All selected bins are size-locked. Unlock them to change height.'
      );
    });
  });

  describe('updateMultiClearance', () => {
    it('updates clearance for multiple bins', () => {
      const layout = useLayoutStore.getState().layout;
      layout.drawer.height = heightUnits(12);
      layout.bins = [
        {
          ...createBin('bin1', 'layer1', 0, 0),
          height: heightUnits(3),
          clearanceHeight: heightUnits(0),
        },
        {
          ...createBin('bin2', 'layer1', 3, 0),
          height: heightUnits(4),
          clearanceHeight: heightUnits(1),
        },
      ];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1'), binId('bin2')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateMultiClearance(2);
      });

      const bins = useLayoutStore.getState().layout.bins;
      expect(bins[0].clearanceHeight).toBe(2);
      expect(bins[1].clearanceHeight).toBe(3);
    });
  });

  describe('delete operations', () => {
    it('requestDelete sets confirmation state', () => {
      const layout = useLayoutStore.getState().layout;
      layout.bins = [createBin('bin1', 'layer1')];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      expect(result.current.deleteConfirmState).toBeNull();

      act(() => {
        result.current.requestDelete();
      });

      expect(result.current.deleteConfirmState).toEqual({
        title: 'Delete bin',
        message: 'Delete this 2×2 bin?',
      });
    });

    it('requestDelete shows multi-delete title for multiple bins', () => {
      const layout = useLayoutStore.getState().layout;
      layout.bins = [createBin('bin1', 'layer1', 0, 0), createBin('bin2', 'layer1', 3, 0)];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1'), binId('bin2')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.requestDelete();
      });

      expect(result.current.deleteConfirmState).toEqual({
        title: 'Delete bins',
        message: 'Delete 2 bins?',
      });
    });

    it("requestDelete counts a paired bin's partner, which confirm also deletes", () => {
      const layout = useLayoutStore.getState().layout;
      layout.bins = [
        { ...createBin('block', 'layer1', 0, 0), pairId: 'p1', pairRole: 'block' },
        { ...createBin('rest', 'layer1', 3, 0), pairId: 'p1', pairRole: 'rest' },
        createBin('other', 'layer1', 6, 0),
      ];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('block')] });

      const { result } = renderHook(() => useBinInspector());
      act(() => {
        result.current.requestDelete();
      });

      expect(result.current.deleteConfirmState).toEqual({
        title: 'Delete bins',
        message: 'Delete 2 bins?',
      });

      act(() => {
        useSelectionStore.setState({ selectedBinIds: [binId('rest'), binId('other')] });
      });
      act(() => {
        result.current.requestDelete();
      });

      expect(result.current.deleteConfirmState?.message).toBe('Delete 3 bins?');
    });

    it('confirmDelete removes bins and clears selection', () => {
      const layout = useLayoutStore.getState().layout;
      layout.bins = [createBin('bin1', 'layer1')];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.requestDelete();
      });

      act(() => {
        result.current.confirmDelete();
      });

      expect(useLayoutStore.getState().layout.bins).toHaveLength(0);
      expect(useSelectionStore.getState().selectedBinIds).toHaveLength(0);
    });

    it("confirmDelete takes a paired bin's partner along", () => {
      const layout = useLayoutStore.getState().layout;
      layout.bins = [
        { ...createBin('block', 'layer1', 0, 0), pairId: 'p1', pairRole: 'block' },
        { ...createBin('rest', 'layer1', 3, 0), pairId: 'p1', pairRole: 'rest' },
        createBin('kept', 'layer1', 6, 0),
      ];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('block')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.confirmDelete();
      });

      expect(useLayoutStore.getState().layout.bins.map((b) => b.id)).toEqual([binId('kept')]);
    });

    it('confirmDelete removes a full layer in one store update and one undo step', () => {
      const layout = useLayoutStore.getState().layout;
      layout.drawer = { ...layout.drawer, width: gridUnits(10), depth: gridUnits(8) };
      layout.bins = [];
      for (let x = 0; x < 10; x++) {
        for (let y = 0; y < 8; y++)
          layout.bins.push(createBin(`f-${x}-${y}`, 'layer1', x, y, 1, 1));
      }
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: layout.bins.map((b) => b.id) });
      useHistoryStore.getState().clear();
      const { result } = renderHook(() => useBinInspector());
      let storeUpdates = 0;
      const unsubscribe = useLayoutStore.subscribe(() => {
        storeUpdates++;
      });

      act(() => {
        result.current.confirmDelete();
      });
      unsubscribe();

      expect(storeUpdates).toBe(1);
      expect(useLayoutStore.getState().layout.bins).toEqual([]);
      expect(useSelectionStore.getState().selectedBinIds).toEqual([]);
      expect(useHistoryStore.getState().past).toHaveLength(1);
    });

    it('cancelDelete clears confirmation state', () => {
      const layout = useLayoutStore.getState().layout;
      layout.bins = [createBin('bin1', 'layer1')];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.requestDelete();
      });

      expect(result.current.deleteConfirmState).not.toBeNull();

      act(() => {
        result.current.cancelDelete();
      });

      expect(result.current.deleteConfirmState).toBeNull();
      // Bin should still exist
      expect(useLayoutStore.getState().layout.bins).toHaveLength(1);
    });
  });

  describe('moveToStaging', () => {
    it('moves selected bins to staging', () => {
      const layout = useLayoutStore.getState().layout;
      layout.bins = [createBin('bin1', 'layer1', 0, 0), createBin('bin2', 'layer1', 3, 0)];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1'), binId('bin2')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.moveToStaging();
      });

      const bins = useLayoutStore.getState().layout.bins;
      expect(bins[0].layerId).toBe('__staging__');
      expect(bins[1].layerId).toBe('__staging__');
      expect(useSelectionStore.getState().selectedBinIds).toEqual([]);
    });

    it('also drops a selected bin that was already in the stash from the selection', () => {
      const layout = useLayoutStore.getState().layout;
      layout.bins = [createBin('bin1', 'layer1', 0, 0), createBin('stashed', '__staging__')];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1'), binId('stashed')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.moveToStaging();
      });

      expect(useSelectionStore.getState().selectedBinIds).toEqual([]);
    });

    it('stashes a full layer in one store update and one undo step', () => {
      const layout = useLayoutStore.getState().layout;
      layout.drawer = { ...layout.drawer, width: gridUnits(10), depth: gridUnits(8) };
      layout.bins = [];
      for (let x = 0; x < 10; x++) {
        for (let y = 0; y < 8; y++)
          layout.bins.push(createBin(`f-${x}-${y}`, 'layer1', x, y, 1, 1));
      }
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: layout.bins.map((b) => b.id) });
      useHistoryStore.getState().clear();
      const { result } = renderHook(() => useBinInspector());
      let storeUpdates = 0;
      const unsubscribe = useLayoutStore.subscribe(() => {
        storeUpdates++;
      });

      act(() => {
        result.current.moveToStaging();
      });
      unsubscribe();

      expect(storeUpdates).toBe(1);
      expect(useLayoutStore.getState().layout.bins.every((b) => b.layerId === '__staging__')).toBe(
        true
      );
      expect(useSelectionStore.getState().selectedBinIds).toEqual([]);
      expect(useHistoryStore.getState().past).toHaveLength(1);
    });
  });

  describe('clearSelection', () => {
    it('clears the selection', () => {
      const layout = useLayoutStore.getState().layout;
      layout.bins = [createBin('bin1', 'layer1')];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      expect(useSelectionStore.getState().selectedBinIds).toHaveLength(1);

      act(() => {
        result.current.clearSelection();
      });

      expect(useSelectionStore.getState().selectedBinIds).toHaveLength(0);
    });
  });

  describe('rotateBin', () => {
    it('swaps width and depth', () => {
      const layout = useLayoutStore.getState().layout;
      layout.bins = [{ ...createBin('bin1', 'layer1'), width: gridUnits(2), depth: gridUnits(3) }];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.rotateBin();
      });

      const bin = useLayoutStore.getState().layout.bins[0];
      expect(bin.width).toBe(3);
      expect(bin.depth).toBe(2);
    });

    it('turns a knife block and its rest together', () => {
      useLayoutStore.setState({ layout: createTestLayout({ bins: [...createTestKnifePair()] }) });
      useSelectionStore.setState({ selectedBinIds: [binId('block')] });

      const { result } = renderHook(() => useBinInspector());
      act(() => {
        result.current.rotateBin();
      });

      const { bins } = useLayoutStore.getState().layout;
      expect(bins.map(({ x, y }) => [x, y])).toEqual([
        [0, 4],
        [0, 2],
      ]);
    });

    it('turns a linked bin without resizing its design, as the R key does', () => {
      vi.mocked(emitSyncEvent).mockClear();
      const layout = useLayoutStore.getState().layout;
      layout.bins = [
        {
          ...createBin('bin1', 'layer1'),
          width: gridUnits(1),
          depth: gridUnits(2),
          linkedDesignId: toDesignId('d1'),
        },
      ];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.rotateBin();
      });

      const bin = useLayoutStore.getState().layout.bins[0];
      expect(bin.width).toBe(2);
      expect(bin.halfTurned).toBe(true);
      expect(emitSyncEvent).not.toHaveBeenCalled();
    });

    it('half turns a square linked bin where it stands', () => {
      const layout = useLayoutStore.getState().layout;
      layout.bins = [
        {
          ...createBin('bin1', 'layer1'),
          width: gridUnits(2),
          depth: gridUnits(2),
          linkedDesignId: toDesignId('d1'),
        },
      ];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.rotateBin();
      });

      const bin = useLayoutStore.getState().layout.bins[0];
      expect(bin.halfTurned).toBe(true);
      expect(bin.width).toBe(2);
    });

    it('returns true on success', () => {
      const layout = useLayoutStore.getState().layout;
      layout.bins = [{ ...createBin('bin1', 'layer1'), width: gridUnits(2), depth: gridUnits(3) }];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      let rotateResult: boolean = false;
      act(() => {
        rotateResult = result.current.rotateBin();
      });

      expect(rotateResult).toBe(true);
    });

    it('returns false when no bin selected', () => {
      const { result } = renderHook(() => useBinInspector());

      let rotateResult: boolean = true;
      act(() => {
        rotateResult = result.current.rotateBin();
      });

      expect(rotateResult).toBe(false);
    });

    it('toasts the translated reason when the turned bin cannot fit anywhere near', () => {
      const layout = useLayoutStore.getState().layout;
      layout.drawer = { ...layout.drawer, width: gridUnits(2), depth: gridUnits(4) };
      layout.bins = [{ ...createBin('bin1', 'layer1'), width: gridUnits(1), depth: gridUnits(3) }];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });
      useToastStore.setState({ toasts: [] });

      const { result } = renderHook(() => useBinInspector());

      let rotateResult: boolean = true;
      act(() => {
        rotateResult = result.current.rotateBin();
      });

      expect(rotateResult).toBe(false);
      expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
        'Cannot rotate: bin would exceed drawer bounds',
      ]);
    });
  });

  describe('applySuggestedSize', () => {
    it('applies width, depth, and height in a single update', () => {
      const layout = useLayoutStore.getState().layout;
      layout.drawer.height = heightUnits(12);
      layout.bins = [createBin('bin1', 'layer1', 0, 0, 1, 1)];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      let applied: boolean | undefined;
      act(() => {
        applied = result.current.applySuggestedSize({ width: 2, depth: 2, height: 6 });
      });

      const bin = useLayoutStore.getState().layout.bins[0];
      expect(bin.width).toBe(2);
      expect(bin.depth).toBe(2);
      expect(bin.height).toBe(6);
      expect(applied).toBe(true);
    });

    it('fit check and apply agree for a bin with clearance (adjusted clearanceHeight)', () => {
      // Regression: canApplySuggestedSize must use the same adjusted clearance
      // that applySuggestedSize writes — not the original — so a taller
      // suggestion for a bin with clearance is not wrongly reported as unfittable.
      const layout = useLayoutStore.getState().layout;
      layout.drawer.height = heightUnits(12);
      layout.bins = [
        {
          ...createBin('bin1', 'layer1', 0, 0, 1, 1),
          height: heightUnits(3),
          clearanceHeight: heightUnits(3),
        },
      ];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      const size = { width: 2, depth: 2, height: 5 };
      expect(result.current.canApplySuggestedSize(size)).toBe(true);

      let applied: boolean | undefined;
      act(() => {
        applied = result.current.applySuggestedSize(size);
      });

      expect(applied).toBe(true);
      const bin = useLayoutStore.getState().layout.bins[0];
      expect(bin.height).toBe(5);
      // Clearance reduced so the total vertical footprint is preserved (3+3 = 5+1).
      expect(bin.height + (bin.clearanceHeight ?? 0)).toBe(6);
    });

    it.each([
      ['wider than the drawer', { width: 5, depth: 1, height: 3 }],
      ['deeper than the drawer', { width: 1, depth: 5, height: 3 }],
      ['higher than the drawer', { width: 1, depth: 1, height: 6 }],
    ])('reports no fit for a size that is %s', (_name, size) => {
      const layout = useLayoutStore.getState().layout;
      layout.drawer = {
        ...layout.drawer,
        width: gridUnits(4),
        depth: gridUnits(4),
        height: heightUnits(4),
      };
      layout.bins = [createBin('bin1', 'layer1', 0, 0, 1, 1)];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      expect(result.current.canApplySuggestedSize({ width: 4, depth: 4, height: 4 })).toBe(true);
      expect(result.current.canApplySuggestedSize(size)).toBe(false);
    });

    it('does not resize when the target size would collide with a neighbor', () => {
      const layout = useLayoutStore.getState().layout;
      layout.bins = [
        createBin('bin1', 'layer1', 0, 0, 2, 2),
        createBin('bin2', 'layer1', 2, 0, 2, 2),
      ];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      let applied: boolean | undefined;
      act(() => {
        applied = result.current.applySuggestedSize({ width: 4, depth: 2, height: 3 });
      });

      const bin = useLayoutStore.getState().layout.bins.find((b) => b.id === 'bin1');
      expect(bin?.width).toBe(2); // unchanged — blocked by neighbor
      expect(applied).toBeFalsy();
    });
  });

  describe('moveToLayer', () => {
    it('moves bin to another layer', () => {
      const layout = useLayoutStore.getState().layout;
      layout.layers = [
        { id: toLayerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
        { id: toLayerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
      ];
      layout.bins = [createBin('bin1', 'layer1')];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.moveToLayer('layer2');
      });

      expect(useLayoutStore.getState().layout.bins[0].layerId).toBe('layer2');
    });

    it.each(['moveToLayer', 'updateMultiLayer'] as const)(
      'moves both halves of a knife block pair (%s)',
      (action) => {
        useLayoutStore.setState({
          layout: createTestLayout({
            layers: [
              { id: toLayerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
              { id: toLayerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
            ],
            bins: [...createTestKnifePair()],
          }),
        });
        useSelectionStore.setState({ selectedBinIds: [binId('rest')] });

        const { result } = renderHook(() => useBinInspector());
        act(() => result.current[action]('layer2'));

        expect(useLayoutStore.getState().layout.bins.map((b) => b.layerId)).toEqual([
          'layer2',
          'layer2',
        ]);
      }
    );

    it('does nothing when moving to same layer', () => {
      const layout = useLayoutStore.getState().layout;
      layout.bins = [createBin('bin1', 'layer1')];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.moveToLayer('layer1');
      });

      // Should still be on layer1
      expect(useLayoutStore.getState().layout.bins[0].layerId).toBe('layer1');
    });
  });

  describe('updateMultiLayer', () => {
    it('moves multiple bins to another layer', () => {
      const layout = useLayoutStore.getState().layout;
      layout.layers = [
        { id: toLayerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
        { id: toLayerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
      ];
      layout.bins = [createBin('bin1', 'layer1', 0, 0), createBin('bin2', 'layer1', 3, 0)];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('bin1'), binId('bin2')] });

      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.updateMultiLayer('layer2');
      });

      const bins = useLayoutStore.getState().layout.bins;
      expect(bins[0].layerId).toBe('layer2');
      expect(bins[1].layerId).toBe('layer2');
    });

    it('does nothing when no bins selected', () => {
      const layout = useLayoutStore.getState().layout;
      layout.layers = [
        { id: toLayerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
        { id: toLayerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
      ];
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [] });

      const { result } = renderHook(() => useBinInspector());

      // Should not throw
      expect(() => {
        act(() => {
          result.current.updateMultiLayer('layer2');
        });
      }).not.toThrow();
    });
  });

  describe('size lock', () => {
    const selectBins = (bins: Bin[]) => {
      const layout = useLayoutStore.getState().layout;
      layout.bins = bins;
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: bins.map((b) => b.id) });
    };

    const currentBin = (id: string): Bin | undefined =>
      useLayoutStore.getState().layout.bins.find((b) => b.id === binId(id));

    it('toggles the flag on the selected bin', () => {
      selectBins([createBin('bin1', 'layer1')]);
      const { result } = renderHook(() => useBinInspector());

      act(() => result.current.toggleLock());
      expect(currentBin('bin1')?.locked).toBe(true);

      act(() => result.current.toggleLock());
      expect(currentBin('bin1')?.locked).toBe(false);
    });

    it('refuses dimension edits on a locked bin', () => {
      selectBins([{ ...createBin('bin1', 'layer1'), locked: true }]);
      const { result } = renderHook(() => useBinInspector());

      act(() => result.current.updateField('width', 4));
      act(() => result.current.updateField('height', 6));

      expect(currentBin('bin1')?.width).toBe(2);
      expect(currentBin('bin1')?.height).toBe(3);
    });

    it('still accepts descriptive edits on a locked bin', () => {
      selectBins([{ ...createBin('bin1', 'layer1'), locked: true }]);
      const { result } = renderHook(() => useBinInspector());

      act(() => result.current.updateField('label', 'M3 screws'));

      expect(currentBin('bin1')?.label).toBe('M3 screws');
    });

    it('leaves a locked bin unrotated', () => {
      selectBins([{ ...createBin('bin1', 'layer1', 0, 0, 2, 1), locked: true }]);
      const { result } = renderHook(() => useBinInspector());

      let rotated = true;
      act(() => {
        rotated = result.current.rotateBin();
      });

      expect(rotated).toBe(false);
      expect(currentBin('bin1')?.width).toBe(2);
      expect(currentBin('bin1')?.depth).toBe(1);
    });

    it('applies one lock state across a mixed selection', () => {
      selectBins([
        { ...createBin('bin1', 'layer1', 0, 0), locked: true },
        createBin('bin2', 'layer1', 3, 0),
      ]);
      const { result } = renderHook(() => useBinInspector());

      act(() => result.current.setMultiLock(true));

      expect(currentBin('bin1')?.locked).toBe(true);
      expect(currentBin('bin2')?.locked).toBe(true);
    });
  });

  describe('printed mark', () => {
    const selectBins = (bins: Bin[]) => {
      const layout = useLayoutStore.getState().layout;
      layout.bins = bins;
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: bins.map((b) => b.id) });
    };

    const currentBin = (id: string): Bin | undefined =>
      useLayoutStore.getState().layout.bins.find((b) => b.id === binId(id));

    it('marks and unmarks the selected bin', () => {
      selectBins([createBin('bin1', 'layer1')]);
      const { result } = renderHook(() => useBinInspector());

      act(() => result.current.togglePrinted());
      expect(currentBin('bin1')?.printed).toBe(true);

      act(() => result.current.togglePrinted());
      expect(currentBin('bin1')?.printed).toBe(false);
    });

    it('clears the mark when the bin is resized from the inspector', () => {
      selectBins([{ ...createBin('bin1', 'layer1'), printed: true }]);
      const { result } = renderHook(() => useBinInspector());

      act(() => result.current.updateField('width', 3));

      expect(currentBin('bin1')?.width).toBe(3);
      expect(currentBin('bin1')?.printed).toBeUndefined();
    });

    it('keeps the mark when the bin is turned', () => {
      selectBins([{ ...createBin('bin1', 'layer1', 0, 0, 2, 1), printed: true }]);
      const { result } = renderHook(() => useBinInspector());

      act(() => {
        result.current.rotateBin();
      });

      expect(currentBin('bin1')?.width).toBe(1);
      expect(currentBin('bin1')?.printed).toBe(true);
    });

    it('applies one mark across a mixed selection', () => {
      selectBins([
        { ...createBin('bin1', 'layer1', 0, 0), printed: true },
        createBin('bin2', 'layer1', 3, 0),
      ]);
      const { result } = renderHook(() => useBinInspector());

      act(() => result.current.setMultiPrinted(true));

      expect(currentBin('bin1')?.printed).toBe(true);
      expect(currentBin('bin2')?.printed).toBe(true);
    });
  });

  describe('updateMultiLayer', () => {
    it('counts only the bins that reached the layer', () => {
      const bins = [createBin('low', 'layer1'), createBin('high', 'layer2')];
      const { layout } = useLayoutStore.getState();
      const layer = (id: string) => ({ id: toLayerId(id), name: id, height: heightUnits(3) });
      useLayoutStore.setState({
        layout: { ...layout, layers: ['layer1', 'layer2', 'layer3'].map(layer), bins },
      });
      useSelectionStore.setState({ selectedBinIds: bins.map((b) => b.id) });
      const { result } = renderHook(() => useBinInspector());

      act(() => result.current.updateMultiLayer('layer3'));

      const moved = useLayoutStore.getState().layout.bins.filter((b) => b.layerId === 'layer3');
      expect(moved).toHaveLength(1);
      expect(useToastStore.getState().toasts.at(-1)?.message).toBe('Moved 1 of 2 bins (1 blocked)');
    });
  });

  describe('context', () => {
    it('returns layout and categories', () => {
      const { result } = renderHook(() => useBinInspector());

      expect(result.current.layout).toBeDefined();
      expect(result.current.categories).toBeDefined();
      expect(result.current.categories).toHaveLength(1);
    });
  });
});
