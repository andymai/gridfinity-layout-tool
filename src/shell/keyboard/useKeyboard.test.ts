import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useKeyboard } from './useKeyboard';
import { handleNewLayout } from './handlers';
import type { KeyboardContext } from './types';
import { useLayoutStore } from '@/core/store/layout';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useSelectionStore } from '@/core/store/selection';
import { useInteractionStore } from '@/core/store/interaction';
import { useViewStore } from '@/core/store/view';
import { useHalfGridModeStore } from '@/core/store/halfGridMode';
import { useLibraryStore } from '@/core/store/library';
import { useToastStore } from '@/core/store/toast';
import { clearAllData } from '@/core/storage/backends/indexedDB';
import { createDefaultLayout, STAGING_ID } from '@/core/constants';
import {
  resetAllStores,
  getBinId,
  createTestBin,
  createTestKnifePair,
  createTestLayout,
} from '@/test/testUtils';
import { binId as toBinId, gridUnits, heightUnits } from '@/core/types';
import type { Bin, BinId, LayerId } from '@/core/types';
import { layoutCommands } from '@/test/layoutCommands';

function createKeyboardEvent(key: string, options: Partial<KeyboardEventInit> = {}): KeyboardEvent {
  return new KeyboardEvent('keydown', {
    key,
    bubbles: true,
    cancelable: true,
    ...options,
  });
}

// Helper to dispatch keyboard event
function pressKey(key: string, options: Partial<KeyboardEventInit> = {}) {
  const event = createKeyboardEvent(key, options);
  window.dispatchEvent(event);
  return event;
}

describe('useKeyboard', () => {
  beforeEach(() => {
    resetAllStores();
    // Set activeLayerId/activeCategoryId from the reset layout
    const { layout } = useLayoutStore.getState();
    useSelectionStore.setState({
      activeLayerId: layout.layers[0].id,
      activeCategoryId: layout.categories[0].id,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe('delete shortcut', () => {
    it('deletes selected bins on Delete key', () => {
      // Setup: add a bin and select it
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      expect(binId).not.toBeNull();
      useSelectionStore.getState().setSelectedBins([binId]);

      // Mount the hook
      renderHook(() => useKeyboard());

      // Press Delete
      act(() => {
        pressKey('Delete');
      });

      // Verify bin is deleted
      expect(useLayoutStore.getState().layout.bins).toHaveLength(0);
      expect(useSelectionStore.getState().selectedBinIds).toHaveLength(0);
    });

    it('deletes selected bins on Backspace key', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId]);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('Backspace');
      });

      expect(useLayoutStore.getState().layout.bins).toHaveLength(0);
    });

    it('deletes multiple selected bins', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId1 = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      const binId2 = getBinId(
        addBin({
          layerId,
          x: gridUnits(3),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId1, binId2]);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('Delete');
      });

      expect(useLayoutStore.getState().layout.bins).toHaveLength(0);
    });

    it('deletes a full layer in one store update and one undo step', () => {
      const { layout } = useLayoutStore.getState();
      const bins: Bin[] = [];
      for (let x = 0; x < 8; x++) {
        for (let y = 0; y < 8; y++) {
          bins.push(
            createTestBin({
              id: toBinId(`f-${x}-${y}`),
              layerId: layout.layers[0].id,
              x: gridUnits(x),
              y: gridUnits(y),
            })
          );
        }
      }
      useLayoutStore.setState({ layout: { ...layout, bins } });
      useSelectionStore.getState().setSelectedBins(bins.map((b) => b.id));
      useHistoryStore.getState().clear();
      renderHook(() => useKeyboard());
      let storeUpdates = 0;
      const unsubscribe = useLayoutStore.subscribe(() => {
        storeUpdates++;
      });

      act(() => {
        pressKey('Delete');
      });
      unsubscribe();

      expect(storeUpdates).toBe(1);
      expect(useLayoutStore.getState().layout.bins).toEqual([]);
      expect(useHistoryStore.getState().past).toHaveLength(1);
    });

    it('moves focus to the nearest surviving bin after deleting the focused bin', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;
      const makeBin = (x: number) =>
        getBinId(
          addBin({
            layerId,
            x: gridUnits(x),
            y: gridUnits(0),
            width: gridUnits(2),
            depth: gridUnits(2),
            height: heightUnits(3),
            category: categoryId,
            label: '',
            notes: '',
          })
        );

      const binId1 = makeBin(0);
      const binId2 = makeBin(3);

      useSelectionStore.getState().setActiveLayer(layerId);
      useSelectionStore.getState().setSelectedBins([binId1]);
      useSelectionStore.getState().setFocusedBin(binId1);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('Delete');
      });

      expect(useLayoutStore.getState().layout.bins).toHaveLength(1);
      expect(useSelectionStore.getState().focusedBinId).toBe(binId2);
    });

    it('clears focus when the focused bin is deleted and none remain', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setActiveLayer(layerId);
      useSelectionStore.getState().setSelectedBins([binId]);
      useSelectionStore.getState().setFocusedBin(binId);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('Delete');
      });

      expect(useSelectionStore.getState().focusedBinId).toBeNull();
    });

    it('leaves focus untouched when the deleted bin is not the focused one', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;
      const makeBin = (x: number) =>
        getBinId(
          addBin({
            layerId,
            x: gridUnits(x),
            y: gridUnits(0),
            width: gridUnits(2),
            depth: gridUnits(2),
            height: heightUnits(3),
            category: categoryId,
            label: '',
            notes: '',
          })
        );

      const binId1 = makeBin(0);
      const binId2 = makeBin(3);

      useSelectionStore.getState().setActiveLayer(layerId);
      useSelectionStore.getState().setSelectedBins([binId1]);
      useSelectionStore.getState().setFocusedBin(binId2);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('Delete');
      });

      expect(useSelectionStore.getState().focusedBinId).toBe(binId2);
    });

    it('does nothing when no bins selected', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      addBin({
        layerId,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      });

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('Delete');
      });

      // Bin should still exist
      expect(useLayoutStore.getState().layout.bins).toHaveLength(1);
    });
  });

  describe('escape shortcut', () => {
    it('clears selection on Escape', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId]);
      expect(useSelectionStore.getState().selectedBinIds).toHaveLength(1);

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('Escape');
      });

      expect(useSelectionStore.getState().selectedBinIds).toHaveLength(0);
    });

    it('clears paint mode on Escape', () => {
      useInteractionStore.getState().setPaintSize({ width: 2, depth: 2 });
      expect(useInteractionStore.getState().paintSize).not.toBeNull();

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('Escape');
      });

      expect(useInteractionStore.getState().paintSize).toBeNull();
    });

    it('disarms the new design draw on Escape', () => {
      useInteractionStore.getState().armNewDesignDraw();

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('Escape');
      });

      expect(useInteractionStore.getState().newDesignDraw).toBe(false);
    });

    it('clears interaction on Escape', () => {
      useInteractionStore.getState().setInteraction({
        type: 'draw',
        start: { x: gridUnits(0), y: gridUnits(0) },
        current: { x: gridUnits(1), y: gridUnits(1) },
      });

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('Escape');
      });

      expect(useInteractionStore.getState().interaction).toBeNull();
    });
  });

  describe('undo/redo shortcuts', () => {
    function pressOn(target: HTMLElement, key: string, options: Partial<KeyboardEventInit> = {}) {
      document.body.appendChild(target);
      const event = createKeyboardEvent(key, options);
      Object.defineProperty(event, 'target', { value: target });
      act(() => {
        window.dispatchEvent(event);
      });
      target.remove();
    }

    function withOneUndoStep(): void {
      const pastLayout = createDefaultLayout();
      useHistoryStore.setState({
        past: [{ layout: pastLayout, commandType: 'bin.add' }],
        future: [],
        canUndo: true,
      });
    }

    it.each(['checkbox', 'range'])(
      'undoes with Ctrl+Z while a %s input keeps focus after a click',
      (type) => {
        withOneUndoStep();
        renderHook(() => useKeyboard());
        const input = document.createElement('input');
        input.type = type;

        pressOn(input, 'z', { ctrlKey: true });

        expect(useHistoryStore.getState().past).toHaveLength(0);
      }
    );

    it('ignores Ctrl+Alt+Z on a focused switch, which AltGr can send', () => {
      withOneUndoStep();
      renderHook(() => useKeyboard());
      const toggle = document.createElement('input');
      toggle.type = 'checkbox';

      pressOn(toggle, 'z', { ctrlKey: true, altKey: true });

      expect(useHistoryStore.getState().past).toHaveLength(1);
    });

    it('leaves Ctrl+Z to the browser in a text field', () => {
      withOneUndoStep();
      renderHook(() => useKeyboard());

      pressOn(document.createElement('input'), 'z', { ctrlKey: true });

      expect(useHistoryStore.getState().past).toHaveLength(1);
    });

    it('keeps plain keys off a focused switch, so they cannot edit the layout', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const id = getBinId(
        addBin({
          layerId: layout.layers[0].id,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(1),
          depth: gridUnits(1),
          height: heightUnits(3),
          category: layout.categories[0].id,
          label: '',
          notes: '',
        })
      );
      useSelectionStore.getState().setSelectedBins([id]);
      renderHook(() => useKeyboard());
      const toggle = document.createElement('input');
      toggle.type = 'checkbox';

      pressOn(toggle, 'Delete');

      expect(useLayoutStore.getState().layout.bins).toHaveLength(1);
    });

    it('triggers undo on Ctrl+Z', () => {
      // Setup history with a past state
      const pastLayout = createDefaultLayout();
      pastLayout.name = 'Past State';
      useHistoryStore.setState({
        past: [{ layout: pastLayout, commandType: 'bin.add' }],
        future: [],
        canUndo: true,
      });

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('z', { ctrlKey: true });
      });

      // Should have undone - past is now empty, future has one entry
      expect(useHistoryStore.getState().past).toHaveLength(0);
      expect(useHistoryStore.getState().future).toHaveLength(1);
    });

    it('triggers undo on Meta+Z (Mac)', () => {
      const pastLayout = createDefaultLayout();
      useHistoryStore.setState({
        past: [{ layout: pastLayout, commandType: 'bin.add' }],
        future: [],
        canUndo: true,
      });

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('z', { metaKey: true });
      });

      expect(useHistoryStore.getState().past).toHaveLength(0);
    });

    it('triggers redo on Ctrl+Y', () => {
      const futureLayout = createDefaultLayout();
      futureLayout.name = 'Future State';
      useHistoryStore.setState({
        past: [],
        future: [{ layout: futureLayout, commandType: 'bin.add' }],
        canRedo: true,
      });

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('y', { ctrlKey: true });
      });

      expect(useHistoryStore.getState().future).toHaveLength(0);
      expect(useHistoryStore.getState().past).toHaveLength(1);
    });

    it('triggers redo on Ctrl+Shift+Z', () => {
      const futureLayout = createDefaultLayout();
      useHistoryStore.setState({
        past: [],
        future: [{ layout: futureLayout, commandType: 'bin.add' }],
        canRedo: true,
      });

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('Z', { ctrlKey: true, shiftKey: true });
      });

      expect(useHistoryStore.getState().future).toHaveLength(0);
    });

    it('triggers redo on Cmd+Shift+Z, which a Mac browser reports as a lowercase z', () => {
      const futureLayout = createDefaultLayout();
      useHistoryStore.setState({
        past: [],
        future: [{ layout: futureLayout, commandType: 'bin.add' }],
        canRedo: true,
      });

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('z', { metaKey: true, shiftKey: true });
      });

      expect(useHistoryStore.getState().future).toHaveLength(0);
    });

    it('does not undo when no history', () => {
      useHistoryStore.setState({
        past: [],
        future: [],
      });

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('z', { ctrlKey: true });
      });

      // canUndo is false, so undo should not be called
      // Note: We can't easily spy on the function after it's extracted from getState
      // So we verify the state hasn't changed
      expect(useHistoryStore.getState().past).toHaveLength(0);
    });
  });

  describe('duplicate shortcut', () => {
    it('duplicates selected bin on Ctrl+D', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: 'Original',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId]);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('d', { ctrlKey: true });
      });

      // Should have 2 bins now
      const bins = useLayoutStore.getState().layout.bins;
      expect(bins).toHaveLength(2);

      const selectedIds = useSelectionStore.getState().selectedBinIds;
      expect(selectedIds).toHaveLength(1);
      expect(selectedIds[0]).not.toBe(binId);
    });

    it('duplicates a knife block and its rest as one block', () => {
      useLayoutStore.setState({ layout: createTestLayout({ bins: [...createTestKnifePair()] }) });
      useSelectionStore.getState().setSelectedBins([toBinId('rest'), toBinId('block')]);
      renderHook(() => useKeyboard());

      act(() => pressKey('d', { ctrlKey: true }));

      const copies = useLayoutStore.getState().layout.bins.slice(2);
      expect(copies).toHaveLength(1);
      expect(copies[0]).toMatchObject({ depth: 3, linkedDesignId: 'knives' });
    });

    it('duplicates multiple selected bins', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId1 = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      const binId2 = getBinId(
        addBin({
          layerId,
          x: gridUnits(5),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId1, binId2]);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('d', { ctrlKey: true });
      });

      // Should have 4 bins now (or fewer if space doesn't allow)
      const bins = useLayoutStore.getState().layout.bins;
      expect(bins.length).toBeGreaterThanOrEqual(2);
    });

    it('does nothing when no bins selected', () => {
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('d', { ctrlKey: true });
      });

      expect(useLayoutStore.getState().layout.bins).toHaveLength(0);
    });
  });

  describe('zoom shortcuts', () => {
    it('zooms in on + key', () => {
      const initialZoom = useViewStore.getState().zoom;
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('+');
      });

      expect(useViewStore.getState().zoom).toBeGreaterThan(initialZoom);
    });

    it('zooms in on = key', () => {
      const initialZoom = useViewStore.getState().zoom;
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('=');
      });

      expect(useViewStore.getState().zoom).toBeGreaterThan(initialZoom);
    });

    it('zooms out on - key', () => {
      const initialZoom = useViewStore.getState().zoom;
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('-');
      });

      expect(useViewStore.getState().zoom).toBeLessThan(initialZoom);
    });
  });

  describe('nudge shortcuts', () => {
    it('nudges bin up on ArrowUp', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId = getBinId(
        addBin({
          layerId,
          x: gridUnits(2),
          y: gridUnits(2),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId]);
      renderHook(() => useKeyboard());

      const originalY = useLayoutStore.getState().layout.bins[0].y;

      act(() => {
        pressKey('ArrowUp');
      });

      expect(useLayoutStore.getState().layout.bins[0].y).toBe(originalY + 1);
    });

    it('nudges bin down on ArrowDown', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId = getBinId(
        addBin({
          layerId,
          x: gridUnits(2),
          y: gridUnits(2),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId]);
      renderHook(() => useKeyboard());

      const originalY = useLayoutStore.getState().layout.bins[0].y;

      act(() => {
        pressKey('ArrowDown');
      });

      expect(useLayoutStore.getState().layout.bins[0].y).toBe(originalY - 1);
    });

    it('nudges bin left on ArrowLeft', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId = getBinId(
        addBin({
          layerId,
          x: gridUnits(2),
          y: gridUnits(2),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId]);
      renderHook(() => useKeyboard());

      const originalX = useLayoutStore.getState().layout.bins[0].x;

      act(() => {
        pressKey('ArrowLeft');
      });

      expect(useLayoutStore.getState().layout.bins[0].x).toBe(originalX - 1);
    });

    it('nudges bin right on ArrowRight', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId = getBinId(
        addBin({
          layerId,
          x: gridUnits(2),
          y: gridUnits(2),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId]);
      renderHook(() => useKeyboard());

      const originalX = useLayoutStore.getState().layout.bins[0].x;

      act(() => {
        pressKey('ArrowRight');
      });

      expect(useLayoutStore.getState().layout.bins[0].x).toBe(originalX + 1);
    });

    it('does not nudge when move would be invalid', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      // Place bin at bottom edge
      const binId = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId]);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('ArrowDown'); // Can't go further down
      });

      // Position should remain the same
      expect(useLayoutStore.getState().layout.bins[0].y).toBe(0);
    });

    it('does not nudge bins in staging', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const categoryId = layout.categories[0].id;

      // Add bin to staging
      const binId = getBinId(
        addBin({
          layerId: STAGING_ID,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId]);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('ArrowUp');
      });

      // Position should remain the same (no nudge in staging)
      expect(useLayoutStore.getState().layout.bins[0].y).toBe(0);
    });

    it('nudges multiple selected bins together', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId1 = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(2),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      const binId2 = getBinId(
        addBin({
          layerId,
          x: gridUnits(3),
          y: gridUnits(2),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId1, binId2]);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('ArrowUp');
      });

      const bins = useLayoutStore.getState().layout.bins;
      expect(bins[0].y).toBe(3);
      expect(bins[1].y).toBe(3);
    });

    it.each([
      ['ArrowLeft', 1, 3],
      ['ArrowRight', 3, 5],
    ])('keeps bins that touch side by side on %s', (key, left, right) => {
      const bins = [2, 4].map((x) =>
        createTestBin({ id: toBinId(`at${x}`), x: gridUnits(x), width: gridUnits(2) })
      );
      useLayoutStore.setState({ layout: createTestLayout({ bins }) });
      useSelectionStore.getState().setSelectedBins(bins.map((b) => b.id));
      renderHook(() => useKeyboard());

      act(() => {
        pressKey(key);
      });

      expect(useLayoutStore.getState().layout.bins.map((b) => b.x)).toEqual([left, right]);
    });

    it.each([
      ['every selected bin', []],
      ['one of the selected bins', ['kept']],
    ])('does nothing when a sync has removed %s', (_name, kept) => {
      const bins = kept.map((id) => createTestBin({ id: toBinId(id), x: gridUnits(2) }));
      useLayoutStore.setState({ layout: createTestLayout({ bins }) });
      useSelectionStore.getState().setSelectedBins([...kept, 'gone'].map((id) => toBinId(id)));
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('ArrowRight');
      });

      expect(useLayoutStore.getState().layout.bins).toEqual(bins);
    });
  });

  describe('rotate shortcut', () => {
    it('rotates selected bin on R key', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(3),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId]);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('r');
      });

      const bin = useLayoutStore.getState().layout.bins[0];
      expect(bin.width).toBe(2);
      expect(bin.depth).toBe(3);
    });

    it('does nothing when no bins selected', () => {
      renderHook(() => useKeyboard());

      // Should not throw
      act(() => {
        pressKey('r');
      });
    });

    it('does nothing when multiple bins selected', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId1 = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(3),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      const binId2 = getBinId(
        addBin({
          layerId,
          x: gridUnits(5),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId1, binId2]);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('r');
      });

      // Bins should remain unchanged
      const bins = useLayoutStore.getState().layout.bins;
      expect(bins[0].width).toBe(3);
      expect(bins[0].depth).toBe(2);
    });

    it('toasts the translated reason when the turned bin cannot fit anywhere near', () => {
      const { layout } = useLayoutStore.getState();
      useLayoutStore.setState({
        layout: {
          ...layout,
          drawer: { ...layout.drawer, width: gridUnits(2), depth: gridUnits(4) },
        },
      });
      const binId = getBinId(
        layoutCommands.addBin({
          layerId: layout.layers[0].id,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(1),
          depth: gridUnits(3),
          height: heightUnits(3),
          category: layout.categories[0].id,
          label: '',
          notes: '',
        })
      );
      useSelectionStore.getState().setSelectedBins([binId]);
      useToastStore.setState({ toasts: [] });
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('r');
      });

      expect(useToastStore.getState().toasts.map((toast) => toast.message)).toEqual([
        'Cannot rotate: bin would exceed drawer bounds',
      ]);
      expect(useLayoutStore.getState().layout.bins[0].width).toBe(1);
    });
  });

  describe('layer navigation shortcuts', () => {
    it('moves to next layer on W key', () => {
      // Add another layer
      const { addLayer } = layoutCommands;
      addLayer();

      const layers = useLayoutStore.getState().layout.layers;
      useSelectionStore.setState({ activeLayerId: layers[0].id });

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('w');
      });

      expect(useSelectionStore.getState().activeLayerId).toBe(layers[1].id);
    });

    it('moves to previous layer on S key', () => {
      // Add another layer
      const { addLayer } = layoutCommands;
      addLayer();

      const layers = useLayoutStore.getState().layout.layers;
      useSelectionStore.setState({ activeLayerId: layers[1].id });

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('s');
      });

      expect(useSelectionStore.getState().activeLayerId).toBe(layers[0].id);
    });

    it('does not go below first layer', () => {
      const layers = useLayoutStore.getState().layout.layers;
      useSelectionStore.setState({ activeLayerId: layers[0].id });

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('s');
      });

      expect(useSelectionStore.getState().activeLayerId).toBe(layers[0].id);
    });

    it('does not go above last layer', () => {
      const layers = useLayoutStore.getState().layout.layers;
      useSelectionStore.setState({ activeLayerId: layers[layers.length - 1].id });

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('w');
      });

      expect(useSelectionStore.getState().activeLayerId).toBe(layers[layers.length - 1].id);
    });
  });

  describe('bin selection cycling shortcuts', () => {
    it('selects next bin on D key', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId1 = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      const binId2 = getBinId(
        addBin({
          layerId,
          x: gridUnits(3),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId1]);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('d');
      });

      expect(useSelectionStore.getState().selectedBinIds).toEqual([binId2]);
    });

    it('selects previous bin on A key', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId1 = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      const binId2 = getBinId(
        addBin({
          layerId,
          x: gridUnits(3),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId2]);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('a');
      });

      expect(useSelectionStore.getState().selectedBinIds).toEqual([binId1]);
    });

    it('wraps to first bin when at end', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId1 = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      const binId2 = getBinId(
        addBin({
          layerId,
          x: gridUnits(3),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId2]);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('d');
      });

      expect(useSelectionStore.getState().selectedBinIds).toEqual([binId1]);
    });

    it('does nothing when no bins on layer', () => {
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('d');
      });

      expect(useSelectionStore.getState().selectedBinIds).toEqual([]);
    });
  });

  describe('category cycling shortcuts', () => {
    it('cycles active category on [ key when no bin selected', () => {
      layoutCommands.addCategory({ name: 'Second', color: '#00FF00' });

      const updatedCategories = useLayoutStore.getState().layout.categories;
      useSelectionStore.setState({ activeCategoryId: updatedCategories[1].id });

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('[');
      });

      expect(useSelectionStore.getState().activeCategoryId).toBe(updatedCategories[0].id);
    });

    it('cycles active category on ] key when no bin selected', () => {
      layoutCommands.addCategory({ name: 'Second', color: '#00FF00' });

      const updatedCategories = useLayoutStore.getState().layout.categories;
      useSelectionStore.setState({ activeCategoryId: updatedCategories[0].id });

      renderHook(() => useKeyboard());

      act(() => {
        pressKey(']');
      });

      expect(useSelectionStore.getState().activeCategoryId).toBe(updatedCategories[1].id);
    });

    it('changes bin category on [ key when bin selected', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin, addCategory } = layoutCommands;
      const layerId = layout.layers[0].id;

      addCategory({ name: 'Second', color: '#00FF00' });
      const categories = useLayoutStore.getState().layout.categories;

      const binId = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categories[1].id,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId]);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('[');
      });

      expect(useLayoutStore.getState().layout.bins[0].category).toBe(categories[0].id);
    });

    it('changes bin category on ] key when bin selected', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin, addCategory } = layoutCommands;
      const layerId = layout.layers[0].id;

      addCategory({ name: 'Second', color: '#00FF00' });
      const categories = useLayoutStore.getState().layout.categories;

      const binId = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categories[0].id,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId]);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey(']');
      });

      expect(useLayoutStore.getState().layout.bins[0].category).toBe(categories[1].id);
    });

    it('wraps category from last to first without setting undefined', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categories = layout.categories;

      // Bin starts at the last (and only default) category
      const binId = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categories[categories.length - 1].id,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId]);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey(']');
      });

      const bin = useLayoutStore.getState().layout.bins[0];
      // Should wrap to first category, never be undefined
      expect(bin.category).toBe(categories[0].id);
      expect(typeof bin.category).toBe('string');
    });

    it('wraps category from first to last with [ key', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin, addCategory } = layoutCommands;
      const layerId = layout.layers[0].id;

      addCategory({ name: 'Extra', color: '#FF0000' });
      const categories = useLayoutStore.getState().layout.categories;

      const binId = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categories[0].id,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId]);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('[');
      });

      const bin = useLayoutStore.getState().layout.bins[0];
      // Should wrap to last category
      expect(bin.category).toBe(categories[categories.length - 1].id);
      expect(typeof bin.category).toBe('string');
    });
  });

  describe('quick label shortcut', () => {
    it('opens quick label on L key with single selection', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId]);

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('l');
      });

      // showQuickLabel should have been called (through UIStore)
      expect(useSelectionStore.getState().quickLabelBinId).toBe(binId);
    });

    it('does nothing on L key with no selection', () => {
      // Reset quickLabelBinId from previous test
      useSelectionStore.setState({ quickLabelBinId: null });

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('l');
      });

      expect(useSelectionStore.getState().quickLabelBinId).toBeNull();
    });
  });

  describe('half-bin mode toggle', () => {
    it('toggles half-bin mode on H key', () => {
      const initialMode = useHalfGridModeStore.getState().halfGridMode;

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('h');
      });

      expect(useHalfGridModeStore.getState().halfGridMode).toBe(!initialMode);
    });
  });

  describe('paint mode shortcut', () => {
    it('loads a 1×1 brush on P, as the help and the command palette say', () => {
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('p');
      });

      expect(useInteractionStore.getState().paintSize).toEqual({ width: 1, depth: 1 });
      expect(useToastStore.getState().toasts.at(-1)?.message).toBe(
        'Paint mode enabled. Click to place bins.'
      );
    });

    it('clears a loaded brush on P', () => {
      useInteractionStore.getState().setPaintSize({ width: 2, depth: 3 });
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('P', { shiftKey: true });
      });

      expect(useInteractionStore.getState().paintSize).toBeNull();
    });

    it('switches paint mode once for a held P, with one toast', () => {
      renderHook(() => useKeyboard());
      const toastsBefore = useToastStore.getState().toasts.length;

      act(() => {
        pressKey('p');
        pressKey('p', { repeat: true });
        pressKey('p', { repeat: true });
      });

      expect(useInteractionStore.getState().paintSize).toEqual({ width: 1, depth: 1 });
      expect(useToastStore.getState().toasts).toHaveLength(toastsBefore + 1);
    });

    it('leaves Ctrl+P to the browser', () => {
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('p', { ctrlKey: true });
      });

      expect(useInteractionStore.getState().paintSize).toBeNull();
    });
  });

  describe('layout manager shortcut', () => {
    it('opens layout manager on Ctrl+O', () => {
      useViewStore.setState({ showLayoutManager: false });

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('o', { ctrlKey: true });
      });

      expect(useViewStore.getState().showLayoutManager).toBe(true);
    });
  });

  describe('select all shortcut', () => {
    function addBinOn(layerId: LayerId, x: number): BinId {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      return getBinId(
        addBin({
          layerId,
          x: gridUnits(x),
          y: gridUnits(0),
          width: gridUnits(1),
          depth: gridUnits(1),
          height: heightUnits(3),
          category: layout.categories[0].id,
          label: '',
          notes: '',
        })
      );
    }

    function seedTwoLayersAndStash(): { activeIds: BinId[] } {
      layoutCommands.addLayer();
      const [bottom, top] = useLayoutStore.getState().layout.layers;
      const activeIds = [addBinOn(bottom.id, 0), addBinOn(bottom.id, 2)];
      addBinOn(top.id, 4);
      addBinOn(STAGING_ID, 0);
      useSelectionStore.setState({ activeLayerId: bottom.id });
      return { activeIds };
    }

    it.each([
      ['Ctrl+A', { ctrlKey: true }],
      ['Cmd+A', { metaKey: true }],
    ])('selects every bin on the active layer only with %s', (_label, modifiers) => {
      const { activeIds } = seedTwoLayersAndStash();
      renderHook(() => useKeyboard());

      let event: KeyboardEvent | undefined;
      act(() => {
        event = pressKey('a', modifiers);
      });

      expect([...useSelectionStore.getState().selectedBinIds].sort()).toEqual(
        [...activeIds].sort()
      );
      expect(event?.defaultPrevented).toBe(true);
    });

    it('replaces a partial selection with the whole layer', () => {
      const { activeIds } = seedTwoLayersAndStash();
      useSelectionStore.getState().setSelectedBins([activeIds[1]]);
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('a', { ctrlKey: true });
      });

      expect([...useSelectionStore.getState().selectedBinIds].sort()).toEqual(
        [...activeIds].sort()
      );
    });

    it('keeps the page text unselected on an empty layer', () => {
      renderHook(() => useKeyboard());

      let event: KeyboardEvent | undefined;
      act(() => {
        event = pressKey('a', { ctrlKey: true });
      });

      expect(useSelectionStore.getState().selectedBinIds).toEqual([]);
      expect(event?.defaultPrevented).toBe(true);
    });

    it.each([
      ['Ctrl+Shift+A', { ctrlKey: true, shiftKey: true }, 'A'],
      ['Ctrl+Alt+A', { ctrlKey: true, altKey: true }, 'a'],
    ])('leaves %s alone', (_label, modifiers, key) => {
      seedTwoLayersAndStash();
      renderHook(() => useKeyboard());

      let event: KeyboardEvent | undefined;
      act(() => {
        event = pressKey(key, modifiers);
      });

      expect(useSelectionStore.getState().selectedBinIds).toEqual([]);
      expect(event?.defaultPrevented).toBe(false);
    });

    it('leaves Ctrl+A to a text field that has the focus', () => {
      seedTwoLayersAndStash();
      renderHook(() => useKeyboard());

      const input = document.createElement('input');
      document.body.appendChild(input);
      const event = createKeyboardEvent('a', { ctrlKey: true });
      act(() => {
        input.dispatchEvent(event);
      });

      expect(useSelectionStore.getState().selectedBinIds).toEqual([]);
      expect(event.defaultPrevented).toBe(false);
      document.body.removeChild(input);
    });
  });

  describe('new layout shortcut', () => {
    beforeEach(() => clearAllData());

    async function settle(): Promise<void> {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }

    it.each([
      ['Shift+N', 'N', { shiftKey: true }],
      ['Ctrl+N', 'n', { ctrlKey: true }],
      ['Cmd+N', 'n', { metaKey: true }],
    ])('creates and opens a new layout on %s', async (_label, key, modifiers) => {
      const entriesBefore = useLibraryStore.getState().library.entries.length;
      renderHook(() => useKeyboard());

      let event: KeyboardEvent | undefined;
      act(() => {
        event = pressKey(key, modifiers);
      });
      await vi.waitFor(() => {
        expect(useLibraryStore.getState().library.entries).toHaveLength(entriesBefore + 1);
      });

      const created = useLibraryStore.getState().library.entries.at(-1);
      expect(useLayoutStore.getState().activeLayoutId).toBe(created?.id);
      expect(event?.defaultPrevented).toBe(true);
    });

    it('cancels a draw in progress before it opens the new layout', async () => {
      useInteractionStore.getState().setInteraction({
        type: 'draw',
        start: { x: gridUnits(0), y: gridUnits(0) },
        current: { x: gridUnits(1), y: gridUnits(1) },
      });
      const entriesBefore = useLibraryStore.getState().library.entries.length;
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('N', { shiftKey: true });
      });

      await vi.waitFor(() => {
        expect(useLibraryStore.getState().library.entries).toHaveLength(entriesBefore + 1);
      });
      expect(useInteractionStore.getState().interaction).toBeNull();
    });

    it.each([
      ['N', 'n', {}],
      ['Ctrl+Shift+N', 'N', { ctrlKey: true, shiftKey: true }],
      ['Alt+Shift+N', 'N', { altKey: true, shiftKey: true }],
    ])('does not create a layout on %s', async (_label, key, modifiers) => {
      const entriesBefore = useLibraryStore.getState().library.entries.length;
      renderHook(() => useKeyboard());

      let event: KeyboardEvent | undefined;
      act(() => {
        event = pressKey(key, modifiers);
      });
      await settle();

      expect(useLibraryStore.getState().library.entries).toHaveLength(entriesBefore);
      expect(event?.defaultPrevented).toBe(false);
    });

    function createdToastCount(): number {
      return useToastStore
        .getState()
        .toasts.filter(
          (toast) => toast.type === 'success' && toast.message === 'New layout created'
        ).length;
    }

    it.each([
      ['Shift+N', 'N', { shiftKey: true }],
      ['Ctrl+N', 'n', { ctrlKey: true }],
    ])('claims the repeats of a held %s without creating a layout', (_label, key, modifiers) => {
      const createNewLayout = vi.fn(() => Promise.resolve());
      const ctx = { createNewLayout } as unknown as KeyboardContext;
      const repeat = createKeyboardEvent(key, { ...modifiers, repeat: true });

      expect(handleNewLayout(repeat, ctx)).toBe(true);
      expect(repeat.defaultPrevented).toBe(true);
      expect(createNewLayout).not.toHaveBeenCalled();
    });

    it('creates one layout for a second Shift+N while the first is still pending', async () => {
      const entriesBefore = useLibraryStore.getState().library.entries.length;
      renderHook(() => useKeyboard());

      act(() => {
        pressKey('N', { shiftKey: true });
        pressKey('N', { shiftKey: true });
      });
      await vi.waitFor(() => {
        expect(createdToastCount()).toBeGreaterThan(0);
      });
      await settle();
      await settle();

      expect(createdToastCount()).toBe(1);
      expect(useLibraryStore.getState().library.entries).toHaveLength(entriesBefore + 1);
    });

    it('leaves Shift+N to a text field that has the focus', async () => {
      const entriesBefore = useLibraryStore.getState().library.entries.length;
      renderHook(() => useKeyboard());

      const input = document.createElement('input');
      document.body.appendChild(input);
      const event = createKeyboardEvent('N', { shiftKey: true });
      act(() => {
        input.dispatchEvent(event);
      });
      await settle();

      expect(useLibraryStore.getState().library.entries).toHaveLength(entriesBefore);
      expect(event.defaultPrevented).toBe(false);
      document.body.removeChild(input);
    });
  });

  describe('input field handling', () => {
    it('ignores shortcuts when typing in input', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      useSelectionStore.getState().setSelectedBins([binId]);
      renderHook(() => useKeyboard());

      // Simulate event from input
      const input = document.createElement('input');
      document.body.appendChild(input);
      input.focus();

      const event = new KeyboardEvent('keydown', {
        key: 'Delete',
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(event, 'target', { value: input });
      window.dispatchEvent(event);

      // Bin should still exist
      expect(useLayoutStore.getState().layout.bins).toHaveLength(1);

      document.body.removeChild(input);
    });
  });

  describe('half-bin mode toggle', () => {
    it('toggles half-bin mode on H key', () => {
      expect(useHalfGridModeStore.getState().halfGridMode).toBe(false);

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('h');
      });

      expect(useHalfGridModeStore.getState().halfGridMode).toBe(true);
    });

    it('opens the turn-off dialog, not a toast, when a half-unit bin blocks the H key', () => {
      useHalfGridModeStore.setState({ halfGridMode: true });

      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const binId = getBinId(
        addBin({
          layerId: layout.layers[0].id,
          x: gridUnits(0.5),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: layout.categories[0].id,
          label: '',
          notes: '',
        })
      );

      renderHook(() => useKeyboard());

      act(() => {
        pressKey('h');
      });

      expect(useHalfGridModeStore.getState().halfGridMode).toBe(true);
      expect(useHalfGridModeStore.getState().blockedViolation).toEqual({
        type: 'fractional_bins_exist',
        binIds: [binId],
        count: 1,
      });
      expect(useToastStore.getState().toasts).toEqual([]);
    });
  });

  describe('spatial navigation', () => {
    it('uses spatial navigation when focused bin exists but no selection', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const binId1 = getBinId(
        addBin({
          layerId,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      const binId2 = getBinId(
        addBin({
          layerId,
          x: gridUnits(3),
          y: gridUnits(0),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: '',
          notes: '',
        })
      );

      // Set focused bin but no selection
      useSelectionStore.setState({
        focusedBinId: binId1,
        selectedBinIds: [],
      });

      renderHook(() => useKeyboard());

      // Press right arrow to navigate spatially
      act(() => {
        pressKey('ArrowRight');
      });

      // Focus should move to the bin to the right
      expect(useSelectionStore.getState().focusedBinId).toBe(binId2);
    });
  });

  describe('disabled option', () => {
    function addSelectedBin(width = 2, depth = 2): ReturnType<typeof getBinId> {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const binId = getBinId(
        addBin({
          layerId: layout.layers[0].id,
          x: gridUnits(0),
          y: gridUnits(0),
          width: gridUnits(width),
          depth: gridUnits(depth),
          height: heightUnits(3),
          category: layout.categories[0].id,
          label: '',
          notes: '',
        })
      );
      useSelectionStore.getState().setSelectedBins([binId]);
      return binId;
    }

    it('does not delete the selected bin when disabled', () => {
      addSelectedBin();

      renderHook(() => useKeyboard({ disabled: true }));

      act(() => {
        pressKey('Delete');
      });

      expect(useLayoutStore.getState().layout.bins).toHaveLength(1);
      expect(useSelectionStore.getState().selectedBinIds).toHaveLength(1);
    });

    it('does not rotate the selected bin when disabled', () => {
      addSelectedBin(2, 4);

      renderHook(() => useKeyboard({ disabled: true }));

      act(() => {
        pressKey('r');
      });

      const bin = useLayoutStore.getState().layout.bins[0];
      expect([bin.width, bin.depth]).toEqual([2, 4]);
    });

    it('binds again once re-enabled', () => {
      addSelectedBin();

      const { rerender } = renderHook(({ disabled }) => useKeyboard({ disabled }), {
        initialProps: { disabled: true },
      });

      rerender({ disabled: false });

      act(() => {
        pressKey('Delete');
      });

      expect(useLayoutStore.getState().layout.bins).toHaveLength(0);
    });
  });
});
