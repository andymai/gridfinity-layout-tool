import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useSelectionActions } from './useSelectionActions';
import { useLayoutStore } from '@/core/store';
import { useSelectionStore } from '@/core/store/selection';
import { useToastStore } from '@/core/store/toast';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import {
  createTestBin,
  createTestKnifePair,
  createTestLayout,
  resetAllStores,
} from '@/test/testUtils';
import { binId, categoryId, designId, gridUnits, heightUnits, layerId } from '@/core/types';
import type { Bin } from '@/core/types';
import { STAGING_ID } from '@/core/constants';
import { onSyncEvent } from '@/shared/events/syncEventBus';
import type { BinResizedEvent } from '@/shared/events/syncEventBus';

describe('useSelectionActions', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  describe('setCategory', () => {
    it('updates category on all selected bins', () => {
      const bins = [
        createTestBin({ id: binId('a'), x: gridUnits(0), y: gridUnits(0) }),
        createTestBin({ id: binId('b'), x: gridUnits(3), y: gridUnits(0) }),
      ];
      useLayoutStore.setState({ layout: createTestLayout({ bins }) });
      useSelectionStore.setState({ selectedBinIds: [binId('a'), binId('b')] });

      const { result } = renderHook(() => useSelectionActions());

      act(() => {
        result.current.setCategory(categoryId('new-cat'));
      });

      const updatedBins = useLayoutStore.getState().layout.bins;
      expect(updatedBins.every((b) => b.category === categoryId('new-cat'))).toBe(true);
    });
  });

  describe('rotateAll', () => {
    it('swaps width and depth on selected bins', () => {
      const bins = [
        createTestBin({
          id: binId('a'),
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(3),
        }),
        createTestBin({
          id: binId('b'),
          x: gridUnits(5),
          y: gridUnits(0),
          width: gridUnits(1),
          depth: gridUnits(4),
        }),
      ];
      useLayoutStore.setState({ layout: createTestLayout({ bins }) });
      useSelectionStore.setState({ selectedBinIds: [binId('a'), binId('b')] });

      const { result } = renderHook(() => useSelectionActions());

      act(() => {
        result.current.rotateAll();
      });

      const updatedBins = useLayoutStore.getState().layout.bins;
      const binA = updatedBins.find((b) => b.id === binId('a'));
      expect(binA?.width).toBe(3);
      expect(binA?.depth).toBe(2);
    });

    it('skips square bins', () => {
      const bins = [
        createTestBin({
          id: binId('a'),
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
        }),
        createTestBin({
          id: binId('b'),
          x: gridUnits(5),
          y: gridUnits(0),
          width: gridUnits(1),
          depth: gridUnits(3),
        }),
      ];
      useLayoutStore.setState({ layout: createTestLayout({ bins }) });
      useSelectionStore.setState({ selectedBinIds: [binId('a'), binId('b')] });

      const { result } = renderHook(() => useSelectionActions());

      act(() => {
        result.current.rotateAll();
      });

      // Square bin 'a' unchanged
      const binA = useLayoutStore.getState().layout.bins.find((b) => b.id === binId('a'));
      expect(binA?.width).toBe(2);
      expect(binA?.depth).toBe(2);
    });
  });

  describe('rotateAll and locks', () => {
    it('leaves a size-locked bin unrotated and counts it as skipped', () => {
      const bins = [
        createTestBin({
          id: binId('a'),
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(3),
          locked: true,
        }),
      ];
      useLayoutStore.setState({ layout: createTestLayout({ bins }) });
      useSelectionStore.setState({ selectedBinIds: [binId('a')] });

      const { result } = renderHook(() => useSelectionActions());

      act(() => {
        result.current.rotateAll();
      });

      const bin = useLayoutStore.getState().layout.bins[0];
      expect(bin.width).toBe(2);
      expect(bin.depth).toBe(3);
    });
  });

  describe('rotateAll counts', () => {
    it('reports the turns that the command took', () => {
      // Each bin passes the check with the others lifted out, but 'a' turns
      // first, onto 'b' while 'b' still stands, so the command refuses it.
      const bins = [
        createTestBin({
          id: binId('a'),
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(1),
          depth: gridUnits(2),
        }),
        createTestBin({
          id: binId('b'),
          x: gridUnits(1),
          y: gridUnits(0),
          width: gridUnits(1),
          depth: gridUnits(2),
        }),
      ];
      useLayoutStore.setState({ layout: createTestLayout({ bins }) });
      useSelectionStore.setState({ selectedBinIds: [binId('a'), binId('b')] });

      const { result } = renderHook(() => useSelectionActions());
      act(() => {
        result.current.rotateAll();
      });

      const turned = useLayoutStore.getState().layout.bins.filter((b) => b.width === 2);
      expect(turned.map((b) => b.id)).toEqual([binId('b')]);
      expect(useToastStore.getState().toasts.at(-1)?.message).toBe(
        'Rotated 1/2 bins (1 skipped due to collision)'
      );
    });
  });

  describe('matchHeight counts', () => {
    it('reports the heights that the command set', () => {
      const layout = createTestLayout({
        drawer: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(5) },
        layers: [
          { id: layerId('layer1'), name: 'Layer 1', height: heightUnits(2) },
          { id: layerId('layer2'), name: 'Layer 2', height: heightUnits(2) },
        ],
        bins: [
          createTestBin({ id: binId('low'), layerId: layerId('layer1'), height: heightUnits(2) }),
          createTestBin({ id: binId('top'), layerId: layerId('layer2'), height: heightUnits(2) }),
          createTestBin({
            id: binId('tall'),
            layerId: layerId('layer1'),
            x: gridUnits(5),
            height: heightUnits(3),
          }),
        ],
      });
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('low'), binId('top'), binId('tall')] });

      const { result } = renderHook(() => useSelectionActions());
      act(() => {
        result.current.matchHeight();
      });

      // 'top' passes the check with 'low' lifted out, but once 'low' is
      // raised it would stand past the drawer, so the command refuses it.
      const heights = useLayoutStore.getState().layout.bins.map((b) => [b.id, b.height]);
      expect(heights).toEqual([
        [binId('low'), 3],
        [binId('top'), 2],
        [binId('tall'), 3],
      ]);
      expect(useToastStore.getState().toasts.at(-1)?.message).toBe('Set 1 bin to height 3u');
    });

    it('tells no design about a bin that the command refused', () => {
      const layout = createTestLayout({
        drawer: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(5) },
        layers: [
          { id: layerId('layer1'), name: 'Layer 1', height: heightUnits(2) },
          { id: layerId('layer2'), name: 'Layer 2', height: heightUnits(2) },
        ],
        bins: [
          createTestBin({ id: binId('low'), layerId: layerId('layer1'), height: heightUnits(2) }),
          createTestBin({
            id: binId('top'),
            layerId: layerId('layer2'),
            height: heightUnits(2),
            linkedDesignId: designId('tray'),
          }),
          createTestBin({
            id: binId('tall'),
            layerId: layerId('layer1'),
            x: gridUnits(5),
            height: heightUnits(3),
          }),
        ],
      });
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('low'), binId('top'), binId('tall')] });
      const heard = vi.fn();
      const stop = onSyncEvent('bin-resized', heard);

      const { result } = renderHook(() => useSelectionActions());
      act(() => {
        result.current.matchHeight();
      });
      stop();

      expect(useLayoutStore.getState().layout.bins.map((b) => b.height)).toEqual([3, 2, 3]);
      expect(heard).not.toHaveBeenCalled();
    });
  });

  describe('matchHeight', () => {
    it('sets all selected bins to the tallest height', () => {
      const bins = [
        createTestBin({ id: binId('a'), x: gridUnits(0), y: gridUnits(0), height: heightUnits(2) }),
        createTestBin({ id: binId('b'), x: gridUnits(3), y: gridUnits(0), height: heightUnits(5) }),
        createTestBin({ id: binId('c'), x: gridUnits(6), y: gridUnits(0), height: heightUnits(3) }),
      ];
      useLayoutStore.setState({ layout: createTestLayout({ bins }) });
      useSelectionStore.setState({ selectedBinIds: [binId('a'), binId('b'), binId('c')] });

      const { result } = renderHook(() => useSelectionActions());

      act(() => {
        result.current.matchHeight();
      });

      const updatedBins = useLayoutStore.getState().layout.bins;
      expect(updatedBins.every((b) => b.height === 5)).toBe(true);
    });

    // Without the event a design keeps its old height, and the next save of the
    // design gives the bins that height back.
    it('tells each linked design once, for a bin that it raised', () => {
      const bin = (id: string, x: number, height: number, linked?: string): Bin =>
        createTestBin({
          id: binId(id),
          x: gridUnits(x),
          height: heightUnits(height),
          ...(linked === undefined ? {} : { linkedDesignId: designId(linked) }),
        });
      const bins = [
        bin('tray-1', 0, 2, 'tray'),
        bin('tray-2', 2, 2, 'tray'),
        bin('box', 4, 3, 'box'),
        bin('plain', 6, 3),
        bin('tall', 8, 5, 'tall'),
      ];
      useLayoutStore.setState({ layout: createTestLayout({ bins }) });
      useSelectionStore.setState({ selectedBinIds: bins.map((b) => b.id) });
      const events: BinResizedEvent[] = [];
      const stop = onSyncEvent<BinResizedEvent>('bin-resized', (event) => events.push(event));

      const { result } = renderHook(() => useSelectionActions());
      act(() => {
        result.current.matchHeight();
      });
      stop();

      const heights = events.map((e) => [
        e.binId,
        e.linkedDesignId,
        e.previousDimensions.height,
        e.newDimensions.height,
      ]);
      expect(heights).toEqual([
        ['tray-1', 'tray', 2, 5],
        ['box', 'box', 3, 5],
      ]);
    });
  });

  describe('moveToLayer', () => {
    it('moves selected bins to the target layer', () => {
      const layout = createTestLayout({
        layers: [
          { id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
          { id: layerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
        ],
        bins: [
          createTestBin({
            id: binId('a'),
            x: gridUnits(0),
            y: gridUnits(0),
            layerId: layerId('layer1'),
          }),
          createTestBin({
            id: binId('b'),
            x: gridUnits(3),
            y: gridUnits(0),
            layerId: layerId('layer1'),
          }),
        ],
      });
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('a'), binId('b')] });

      const { result } = renderHook(() => useSelectionActions());

      act(() => {
        result.current.moveToLayer(layerId('layer2'));
      });

      const updatedBins = useLayoutStore.getState().layout.bins;
      expect(updatedBins.every((b) => b.layerId === layerId('layer2'))).toBe(true);
      // Selection should be cleared after move
      expect(useSelectionStore.getState().selectedBinIds).toEqual([]);
    });

    // A locked bin still moves; only its size is frozen. Sending the target
    // layer's default height with it would make `bin.update` reject the whole
    // write, leaving the bin behind while the toast claimed it had moved.
    it('moves a size-locked bin without adopting the layer height', () => {
      const layout = createTestLayout({
        layers: [
          { id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
          { id: layerId('layer2'), name: 'Layer 2', height: heightUnits(6) },
        ],
        bins: [
          createTestBin({
            id: binId('a'),
            x: gridUnits(0),
            y: gridUnits(0),
            height: heightUnits(3),
            layerId: layerId('layer1'),
            locked: true,
          }),
        ],
      });
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('a')] });

      const { result } = renderHook(() => useSelectionActions());

      act(() => {
        result.current.moveToLayer(layerId('layer2'));
      });

      const moved = useLayoutStore.getState().layout.bins[0];
      expect(moved.layerId).toBe(layerId('layer2'));
      expect(moved.height).toBe(3);
    });
  });

  it('moves a pair to a layer whole, or not at all', () => {
    const above = layerId('layer2');
    const pair = createTestKnifePair();
    const blocking = createTestBin({
      id: binId('above'),
      layerId: above,
      x: gridUnits(2),
      y: gridUnits(2),
    });
    const [layer] = createTestLayout().layers;
    const move = (bins: Bin[]) => {
      useLayoutStore.setState({
        layout: createTestLayout({ layers: [layer, { ...layer, id: above }], bins }),
      });
      useSelectionStore.setState({ selectedBinIds: [binId('block')] });
      const { result } = renderHook(() => useSelectionActions());
      act(() => result.current.moveToLayer(above));
      return useLayoutStore.getState().layout.bins.map((bin) => bin.layerId);
    };
    expect(move([...pair])).toEqual([above, above]);
    expect(move([...pair, blocking])).toEqual([layer.id, layer.id, above]);
  });

  describe('moveToStash', () => {
    it('moves all selected bins to staging and clears selection', () => {
      const bins = [
        createTestBin({ id: binId('a'), x: gridUnits(0), y: gridUnits(0) }),
        createTestBin({ id: binId('b'), x: gridUnits(3), y: gridUnits(0) }),
      ];
      useLayoutStore.setState({ layout: createTestLayout({ bins }) });
      useSelectionStore.setState({ selectedBinIds: [binId('a'), binId('b')] });

      const { result } = renderHook(() => useSelectionActions());

      act(() => {
        result.current.moveToStash();
      });

      const updatedBins = useLayoutStore.getState().layout.bins;
      expect(updatedBins.every((b) => b.layerId === STAGING_ID)).toBe(true);
      expect(useSelectionStore.getState().selectedBinIds).toEqual([]);
      expect(useToastStore.getState().toasts.length).toBeGreaterThan(0);
    });

    it('stashes a full layer in one store update and one undo step', () => {
      const bins: Bin[] = [];
      for (let x = 0; x < 10; x++) {
        for (let y = 0; y < 8; y++) {
          bins.push(createTestBin({ id: binId(`f-${x}-${y}`), x: gridUnits(x), y: gridUnits(y) }));
        }
      }
      useLayoutStore.setState({ layout: createTestLayout({ bins }) });
      useSelectionStore.setState({ selectedBinIds: bins.map((b) => b.id) });
      useHistoryStore.getState().clear();
      const { result } = renderHook(() => useSelectionActions());
      let storeUpdates = 0;
      const unsubscribe = useLayoutStore.subscribe(() => {
        storeUpdates++;
      });

      act(() => {
        result.current.moveToStash();
      });
      unsubscribe();

      expect(storeUpdates).toBe(1);
      expect(useLayoutStore.getState().layout.bins.every((b) => b.layerId === STAGING_ID)).toBe(
        true
      );
      expect(useToastStore.getState().toasts.at(-1)?.message).toBe('Moved 80 bins to stash');
      expect(useHistoryStore.getState().past).toHaveLength(1);
    });
  });

  describe('deleteAll', () => {
    it('deletes all selected bins and clears selection', () => {
      const bins = [
        createTestBin({ id: binId('a'), x: gridUnits(0), y: gridUnits(0) }),
        createTestBin({ id: binId('b'), x: gridUnits(3), y: gridUnits(0) }),
        createTestBin({ id: binId('c'), x: gridUnits(6), y: gridUnits(0) }),
      ];
      useLayoutStore.setState({ layout: createTestLayout({ bins }) });
      useSelectionStore.setState({ selectedBinIds: [binId('a'), binId('b')] });

      const { result } = renderHook(() => useSelectionActions());

      act(() => {
        result.current.deleteAll();
      });

      // Only 'c' should remain
      const updatedBins = useLayoutStore.getState().layout.bins;
      expect(updatedBins).toHaveLength(1);
      expect(updatedBins[0].id).toBe(binId('c'));
      expect(useSelectionStore.getState().selectedBinIds).toEqual([]);
    });
  });

  describe('undo label', () => {
    function undoToast(): string | undefined {
      act(() => {
        useHistoryStore.getState().undo();
      });
      return useToastStore.getState().toasts.at(-1)?.message;
    }

    function seedTwoLayers(): void {
      const layout = createTestLayout({
        layers: [
          { id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
          { id: layerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
        ],
        bins: [
          createTestBin({
            id: binId('a'),
            layerId: layerId('layer1'),
            x: gridUnits(0),
            width: gridUnits(1),
            depth: gridUnits(2),
            height: heightUnits(2),
          }),
          createTestBin({
            id: binId('b'),
            layerId: layerId('layer1'),
            x: gridUnits(3),
            width: gridUnits(1),
            depth: gridUnits(2),
            height: heightUnits(3),
          }),
          createTestBin({
            id: binId('c'),
            layerId: layerId('layer1'),
            x: gridUnits(6),
            width: gridUnits(1),
            depth: gridUnits(2),
            height: heightUnits(1),
          }),
        ],
      });
      useLayoutStore.setState({ layout });
      useSelectionStore.setState({ selectedBinIds: [binId('a'), binId('b'), binId('c')] });
      useHistoryStore.getState().clear();
    }

    beforeEach(seedTwoLayers);

    it('names setCategory after the bins it updated', () => {
      const { result } = renderHook(() => useSelectionActions());
      act(() => {
        result.current.setCategory(categoryId('new-cat'));
      });

      expect(useHistoryStore.getState().past).toHaveLength(1);
      expect(undoToast()).toBe('↩ Undid: Updated 3 bins');
    });

    it('names rotateAll after the bins it updated', () => {
      const { result } = renderHook(() => useSelectionActions());
      act(() => {
        result.current.rotateAll();
      });

      expect(useHistoryStore.getState().past).toHaveLength(1);
      expect(undoToast()).toBe('↩ Undid: Updated 3 bins');
    });

    it('names matchHeight after the bins it updated', () => {
      const { result } = renderHook(() => useSelectionActions());
      act(() => {
        result.current.matchHeight();
      });

      expect(useHistoryStore.getState().past).toHaveLength(1);
      expect(undoToast()).toBe('↩ Undid: Updated 2 bins');
    });

    it('names moveToLayer after the bins it updated', () => {
      const { result } = renderHook(() => useSelectionActions());
      act(() => {
        result.current.moveToLayer(layerId('layer2'));
      });

      expect(useHistoryStore.getState().past).toHaveLength(1);
      expect(undoToast()).toBe('↩ Undid: Updated 3 bins');
    });

    it('names moveToStash as a move to the stash', () => {
      const { result } = renderHook(() => useSelectionActions());
      act(() => {
        result.current.moveToStash();
      });

      expect(useHistoryStore.getState().past).toHaveLength(1);
      expect(undoToast()).toBe('↩ Undid: Moved bins to stash');
    });

    it('names deleteAll as a delete', () => {
      const { result } = renderHook(() => useSelectionActions());
      act(() => {
        result.current.deleteAll();
      });

      expect(useHistoryStore.getState().past).toHaveLength(1);
      expect(undoToast()).toBe('↩ Undid: Deleted bins');
      expect(useLayoutStore.getState().layout.bins).toHaveLength(3);
    });
  });
});
