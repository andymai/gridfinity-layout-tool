import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { connectHistory, isInHistory, useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store/layout';
import { useSelectionStore } from '@/core/store/selection';
import { createDefaultLayout, CONSTRAINTS } from '@/core/constants';
import { isOk } from '@/core/result';
import { binId, gridUnits, heightUnits } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { useToastStore } from '@/core/store/toast';
import { useHalfGridModeStore } from '@/core/store/halfGridMode';
import { batch, commandBus, createCqrsMutations } from '@/core/cqrs';
import { layoutCommands } from '@/test/layoutCommands';
import { cpuTimeMs, timeBudget } from '@/test/timeBudget';

/** Changes the layout with no undo step, so the steps are the ones that a test pushes. */
function rename(name: string): void {
  useLayoutStore.setState((state) => ({ layout: { ...state.layout, name } }));
}

describe('history store', () => {
  beforeEach(() => {
    resetAllStores();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('push', () => {
    it('adds layout to history', () => {
      const { push } = useHistoryStore.getState();
      const layout = useLayoutStore.getState().layout;

      push(JSON.parse(JSON.stringify(layout)), 'bin.add');

      const state = useHistoryStore.getState();
      expect(state.past).toHaveLength(1);
      expect(state.canUndo).toBe(true);
    });

    it('clears future on new push', () => {
      const { push, undo } = useHistoryStore.getState();
      const layout = useLayoutStore.getState().layout;

      // Push twice, then undo
      push(JSON.parse(JSON.stringify(layout)), 'bin.add');
      rename('State 2');
      push(JSON.parse(JSON.stringify(useLayoutStore.getState().layout)), 'bin.add');

      undo();
      expect(useHistoryStore.getState().canRedo).toBe(true);

      // Push new state - should clear future
      push(JSON.parse(JSON.stringify(useLayoutStore.getState().layout)), 'bin.add');
      expect(useHistoryStore.getState().canRedo).toBe(false);
      expect(useHistoryStore.getState().future).toHaveLength(0);
    });

    it('limits history to UNDO_LIMIT', () => {
      const { push } = useHistoryStore.getState();

      // Push more than the limit
      for (let i = 0; i < CONSTRAINTS.UNDO_LIMIT + 10; i++) {
        const layout = { ...createDefaultLayout(), name: `State ${i}` };
        push(layout, 'bin.add');
      }

      const state = useHistoryStore.getState();
      expect(state.past.length).toBeLessThanOrEqual(CONSTRAINTS.UNDO_LIMIT);
    });
  });

  describe('undo', () => {
    it('restores previous layout state', () => {
      const { push, undo } = useHistoryStore.getState();
      const originalLayout = useLayoutStore.getState().layout;

      // Save original state
      push(JSON.parse(JSON.stringify(originalLayout)), 'bin.add');

      // Modify layout
      rename('Modified Name');
      expect(useLayoutStore.getState().layout.name).toBe('Modified Name');

      undo();
      expect(useLayoutStore.getState().layout.name).toBe('Untitled layout');
    });

    it('moves current state to future', () => {
      const { push, undo } = useHistoryStore.getState();
      const layout = useLayoutStore.getState().layout;

      push(JSON.parse(JSON.stringify(layout)), 'bin.add');
      rename('Modified');

      undo();

      const state = useHistoryStore.getState();
      expect(state.future).toHaveLength(1);
      expect(state.future[0].layout.name).toBe('Modified');
      expect(state.canRedo).toBe(true);
    });

    it('does nothing when past is empty', () => {
      const { undo } = useHistoryStore.getState();

      rename('Current State');
      undo();

      // Should still be the current state
      expect(useLayoutStore.getState().layout.name).toBe('Current State');
    });

    it('updates canUndo correctly after undo', () => {
      const { push, undo } = useHistoryStore.getState();

      // Push two states
      push(JSON.parse(JSON.stringify(createDefaultLayout())), 'bin.add');
      push(JSON.parse(JSON.stringify({ ...createDefaultLayout(), name: 'Second' })), 'bin.add');

      expect(useHistoryStore.getState().canUndo).toBe(true);

      undo();
      expect(useHistoryStore.getState().canUndo).toBe(true); // Still one in past

      undo();
      expect(useHistoryStore.getState().canUndo).toBe(false); // Past is empty now
    });
  });

  describe('redo', () => {
    it('restores next layout state', () => {
      const { push, undo, redo } = useHistoryStore.getState();

      push(JSON.parse(JSON.stringify(createDefaultLayout())), 'bin.add');
      rename('Modified');

      undo();
      expect(useLayoutStore.getState().layout.name).toBe('Untitled layout');

      redo();
      expect(useLayoutStore.getState().layout.name).toBe('Modified');
    });

    it('moves current state to past', () => {
      const { push, undo, redo } = useHistoryStore.getState();

      push(JSON.parse(JSON.stringify(createDefaultLayout())), 'bin.add');
      rename('Modified');

      undo();

      const pastLengthBefore = useHistoryStore.getState().past.length;
      redo();

      expect(useHistoryStore.getState().past.length).toBe(pastLengthBefore + 1);
    });

    it('does nothing when future is empty', () => {
      const { redo } = useHistoryStore.getState();

      rename('Current State');
      redo();

      expect(useLayoutStore.getState().layout.name).toBe('Current State');
    });

    it('updates canRedo correctly after redo', () => {
      const { push, undo, redo } = useHistoryStore.getState();

      push(JSON.parse(JSON.stringify(createDefaultLayout())), 'bin.add');
      rename('State 2');
      push(JSON.parse(JSON.stringify(useLayoutStore.getState().layout)), 'bin.add');
      rename('State 3');

      undo();
      undo();

      expect(useHistoryStore.getState().canRedo).toBe(true);
      expect(useHistoryStore.getState().future).toHaveLength(2);

      redo();
      expect(useHistoryStore.getState().canRedo).toBe(true); // Still one in future

      redo();
      expect(useHistoryStore.getState().canRedo).toBe(false); // Future is empty
    });
  });

  describe('clear', () => {
    it('clears all history', () => {
      const { push, undo, clear } = useHistoryStore.getState();

      push(JSON.parse(JSON.stringify(createDefaultLayout())), 'bin.add');
      push(JSON.parse(JSON.stringify({ ...createDefaultLayout(), name: 'Second' })), 'bin.add');
      undo();

      expect(useHistoryStore.getState().past.length).toBeGreaterThan(0);
      expect(useHistoryStore.getState().future.length).toBeGreaterThan(0);

      clear();

      const state = useHistoryStore.getState();
      expect(state.past).toHaveLength(0);
      expect(state.future).toHaveLength(0);
      expect(state.canUndo).toBe(false);
      expect(state.canRedo).toBe(false);
    });
  });

  describe('store encapsulation', () => {
    it('undo calls restoreLayout instead of raw setState', () => {
      const { push, undo } = useHistoryStore.getState();
      const layout = useLayoutStore.getState().layout;

      push(JSON.parse(JSON.stringify(layout)), 'bin.add');
      rename('Modified');

      const restoreSpy = vi.spyOn(useLayoutStore.getState(), 'restoreLayout');
      undo();

      expect(restoreSpy).toHaveBeenCalledOnce();
      expect(restoreSpy).toHaveBeenCalledWith(expect.objectContaining({ name: 'Untitled layout' }));
    });

    it('redo calls restoreLayout instead of raw setState', () => {
      const { push } = useHistoryStore.getState();
      const layout = useLayoutStore.getState().layout;

      push(JSON.parse(JSON.stringify(layout)), 'bin.add');
      rename('Modified');

      // Set up spy before any undo/redo
      const restoreSpy = vi.spyOn(useLayoutStore.getState(), 'restoreLayout');

      useHistoryStore.getState().undo();
      restoreSpy.mockClear(); // Clear the undo call

      useHistoryStore.getState().redo();

      expect(restoreSpy).toHaveBeenCalledOnce();
      expect(restoreSpy).toHaveBeenCalledWith(expect.objectContaining({ name: 'Modified' }));
    });

    it('undo calls restoreSelection for stale selection pruning', () => {
      const { undo } = useHistoryStore.getState();
      const layout = useLayoutStore.getState().layout;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const addResult = layoutCommands.addBin({
        layerId,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      });
      if (!isOk(addResult)) throw new Error('addBin failed');

      useSelectionStore.setState({ selectedBinIds: [addResult.value] });

      const restoreSpy = vi.spyOn(useSelectionStore.getState(), 'restoreSelection');
      undo();

      expect(restoreSpy).toHaveBeenCalledOnce();
      expect(restoreSpy).toHaveBeenCalledWith(expect.objectContaining({ selectedBinIds: [] }));
    });
  });

  describe('performance', () => {
    it('handles large layouts with 2500 bins efficiently', { timeout: 60000 }, () => {
      const { push, undo, redo } = useHistoryStore.getState();

      // Create a layout with 2500 bins (the fill limit)
      const layout = createDefaultLayout();
      layout.drawer = { width: gridUnits(50), depth: gridUnits(50), height: heightUnits(12) };

      // Generate 2500 bins (50x50 grid of 1x1 bins)
      const bins: Bin[] = [];
      for (let y = 0; y < 50; y++) {
        for (let x = 0; x < 50; x++) {
          bins.push({
            id: binId(`bin-${x}-${y}`),
            layerId: layout.layers[0].id,
            x: gridUnits(x),
            y: gridUnits(y),
            width: gridUnits(1),
            depth: gridUnits(1),
            height: heightUnits(3),
            category: layout.categories[0].id,
            label: `Bin ${x},${y}`,
            notes: '',
          });
        }
      }
      layout.bins = bins;
      expect(layout.bins).toHaveLength(2500);

      useLayoutStore.setState({ layout });

      // Measure time for 10 push operations (simulating 10 undoable actions)
      const startPush = cpuTimeMs();
      for (let i = 0; i < 10; i++) {
        push(
          structuredClone ? structuredClone(layout) : JSON.parse(JSON.stringify(layout)),
          'bin.add'
        );
      }
      const pushDuration = cpuTimeMs() - startPush;

      expect(pushDuration).toBeLessThan(timeBudget(500));

      // Measure undo/redo performance
      const startUndoRedo = cpuTimeMs();
      for (let i = 0; i < 5; i++) {
        undo();
        redo();
      }
      const undoRedoDuration = cpuTimeMs() - startUndoRedo;

      expect(undoRedoDuration).toBeLessThan(timeBudget(500));
    });
  });

  describe('undo/redo workflow', () => {
    it('handles complex undo/redo sequence', () => {
      const { undo, redo } = useHistoryStore.getState();

      const initial = useLayoutStore.getState().layout;

      // State 1: Add a bin
      layoutCommands.addBin({
        layerId: initial.layers[0].id,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: initial.categories[0].id,
        label: 'Bin 1',
        notes: '',
      });

      // State 2: Add another bin
      layoutCommands.addBin({
        layerId: initial.layers[0].id,
        x: gridUnits(2),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: initial.categories[0].id,
        label: 'Bin 2',
        notes: '',
      });

      expect(useLayoutStore.getState().layout.bins).toHaveLength(2);

      // Undo back to 1 bin
      undo();
      expect(useLayoutStore.getState().layout.bins).toHaveLength(1);
      expect(useLayoutStore.getState().layout.bins[0].label).toBe('Bin 1');

      // Undo back to 0 bins
      undo();
      expect(useLayoutStore.getState().layout.bins).toHaveLength(0);

      // Redo to 1 bin
      redo();
      expect(useLayoutStore.getState().layout.bins).toHaveLength(1);

      // Redo to 2 bins
      redo();
      expect(useLayoutStore.getState().layout.bins).toHaveLength(2);
    });
  });

  describe('isInHistory', () => {
    const push = (): number => {
      useHistoryStore.getState().push(createDefaultLayout());
      const step = useHistoryStore.getState().past.at(-1)?.step;
      if (step === undefined) throw new Error('no step');
      return step;
    };
    const fill = (): void => {
      for (let i = 0; i < CONSTRAINTS.UNDO_LIMIT; i++) push();
    };

    it('holds a step that the limit trimmed', () => {
      const step = push();
      fill();
      expect(useHistoryStore.getState().past.some((entry) => entry.step === step)).toBe(false);
      expect(isInHistory(step)).toBe(true);
    });

    it('does not hold a step of a layout that closed, also once this one is trimmed', () => {
      const step = push();
      useHistoryStore.getState().clear();
      push();
      fill();
      expect(isInHistory(step)).toBe(false);
    });

    it('does not hold a step that an edit after its undo dropped, also once later ones are trimmed', () => {
      const step = push();
      useHistoryStore.getState().undo();
      push();
      fill();
      expect(isInHistory(step)).toBe(false);
    });
  });

  describe('selection pruning on undo/redo', () => {
    it('clears selectedBinIds for bins removed by undo', () => {
      const { undo } = useHistoryStore.getState();
      const layout = useLayoutStore.getState().layout;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const addResult = layoutCommands.addBin({
        layerId,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: 'Test',
        notes: '',
      });

      if (!isOk(addResult)) throw new Error('addBin failed');
      const binId = addResult.value;

      // Select the new bin
      useSelectionStore.setState({ selectedBinIds: [binId] });
      expect(useSelectionStore.getState().selectedBinIds).toContain(binId);

      // Undo the bin creation
      undo();

      // Bin should not exist in layout
      expect(useLayoutStore.getState().layout.bins.find((b) => b.id === binId)).toBeUndefined();
      // Selection should be pruned
      expect(useSelectionStore.getState().selectedBinIds).not.toContain(binId);
    });

    it('clears focusedBinId when focused bin is removed by undo', () => {
      const { undo } = useHistoryStore.getState();
      const layout = useLayoutStore.getState().layout;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const addResult = layoutCommands.addBin({
        layerId,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      });

      if (!isOk(addResult)) throw new Error('addBin failed');
      const binId = addResult.value;

      useSelectionStore.setState({ focusedBinId: binId });

      undo();

      expect(useSelectionStore.getState().focusedBinId).toBeNull();
    });

    it('clears quickLabelBinId when bin is removed by undo', () => {
      const { undo } = useHistoryStore.getState();
      const layout = useLayoutStore.getState().layout;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const addResult = layoutCommands.addBin({
        layerId,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      });

      if (!isOk(addResult)) throw new Error('addBin failed');
      const binId = addResult.value;

      useSelectionStore.setState({ quickLabelBinId: binId });

      undo();

      expect(useSelectionStore.getState().quickLabelBinId).toBeNull();
    });

    it('brings back the selection from before the undone edit', () => {
      const { undo } = useHistoryStore.getState();
      const layout = useLayoutStore.getState().layout;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const result1 = layoutCommands.addBin({
        layerId,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: 'Bin1',
        notes: '',
      });
      if (!isOk(result1)) throw new Error('addBin failed');
      const bin1Id = result1.value;

      useSelectionStore.setState({ selectedBinIds: [bin1Id] });

      const result2 = layoutCommands.addBin({
        layerId,
        x: gridUnits(4),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: 'Bin2',
        notes: '',
      });
      if (!isOk(result2)) throw new Error('addBin failed');
      const bin2Id = result2.value;

      useSelectionStore.setState({ selectedBinIds: [bin1Id, bin2Id] });

      undo();

      expect(useSelectionStore.getState().selectedBinIds).toEqual([bin1Id]);
    });

    it('resets activeLayerId when active layer does not exist in restored layout', () => {
      const { undo } = useHistoryStore.getState();

      // Add a new layer and switch to it
      const addLayerResult = layoutCommands.addLayer();
      if (!isOk(addLayerResult)) throw new Error('addLayer failed');
      const newLayerId = addLayerResult.value;

      useSelectionStore.setState({ activeLayerId: newLayerId });
      expect(useSelectionStore.getState().activeLayerId).toBe(newLayerId);

      // Undo the layer addition — restores layout without the new layer
      undo();

      // The active layer should be reset to a valid layer from the restored layout
      const activeLayerAfterUndo = useSelectionStore.getState().activeLayerId;
      const restoredLayers = useLayoutStore.getState().layout.layers;
      const activeLayerExists = restoredLayers.some((l) => l.id === activeLayerAfterUndo);
      expect(activeLayerExists).toBe(true);
    });

    it('resets activeCategoryId when active category does not exist in restored layout', () => {
      const { undo } = useHistoryStore.getState();

      // Add a new category and switch to it
      const addCatResult = layoutCommands.addCategory({ name: 'Custom Cat', color: '#123456' });
      if (!isOk(addCatResult)) throw new Error('addCategory failed');
      const newCatId = addCatResult.value;

      useSelectionStore.setState({ activeCategoryId: newCatId });
      expect(useSelectionStore.getState().activeCategoryId).toBe(newCatId);

      // Undo — restores layout without the new category
      undo();

      const activeCatAfterUndo = useSelectionStore.getState().activeCategoryId;
      const restoredCategories = useLayoutStore.getState().layout.categories;
      const activeCatExists = restoredCategories.some((c) => c.id === activeCatAfterUndo);
      expect(activeCatExists).toBe(true);
    });

    it('prunes stale selections on redo', () => {
      const { undo, redo } = useHistoryStore.getState();
      const layout = useLayoutStore.getState().layout;
      const layerId = layout.layers[0].id;
      const categoryId = layout.categories[0].id;

      const addResult = layoutCommands.addBin({
        layerId,
        x: gridUnits(0),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: 'Test',
        notes: '',
      });
      if (!isOk(addResult)) throw new Error('addBin failed');
      const addedBinId = addResult.value;

      layoutCommands.deleteBin(addedBinId);

      // Select a fake bin ID that doesn't exist
      useSelectionStore.setState({ selectedBinIds: [binId('nonexistent-id')] });

      // Undo back to state with 1 bin
      undo();

      // After undo, 'nonexistent-id' should be pruned (doesn't exist in restored state)
      expect(useSelectionStore.getState().selectedBinIds).not.toContain('nonexistent-id');

      // Redo back to state with 0 bins
      useSelectionStore.setState({ selectedBinIds: [addedBinId] });
      redo();

      // After redo, binId should be pruned (bin was deleted in this state)
      expect(useSelectionStore.getState().selectedBinIds).not.toContain(addedBinId);
    });
  });

  describe('selection snapshot restoration', () => {
    it('undo restores the captured activeLayerId, not layers[0]', () => {
      const { push, undo } = useHistoryStore.getState();
      const layout = useLayoutStore.getState().layout;
      const addLayerResult = layoutCommands.addLayer();
      if (!isOk(addLayerResult)) throw new Error('addLayer failed');
      const topLayerId = addLayerResult.value;

      // User has the top layer active.
      useSelectionStore.getState().setActiveLayer(topLayerId);

      // Snapshot at this moment: layout has both layers, active = topLayerId.
      push(JSON.parse(JSON.stringify(useLayoutStore.getState().layout)), 'bin.add', {
        activeLayerId: topLayerId,
        activeCategoryId: useSelectionStore.getState().activeCategoryId,
        selectedBinIds: [],
        focusedBinId: null,
        quickLabelBinId: null,
      });

      // User performs some other action that would reset active layer via pruning
      // (simulate by directly changing active layer first)
      useSelectionStore.getState().setActiveLayer(layout.layers[0].id);

      undo();

      // Previously undo fell back to layers[0] because it used pruning on the
      // current selection. With the snapshot, the user's prior active layer is
      // restored faithfully.
      expect(useSelectionStore.getState().activeLayerId).toBe(topLayerId);
    });

    it('falls back to pruning when a history entry has no selection snapshot', () => {
      const { push, undo } = useHistoryStore.getState();
      const layout = useLayoutStore.getState().layout;

      // Legacy-style push (no selection snapshot) — should still work.
      push(JSON.parse(JSON.stringify(layout)), 'bin.add');

      rename('Modified');
      undo();

      expect(useLayoutStore.getState().layout.name).toBe(layout.name);
    });
  });

  describe('toast for a batch', () => {
    const mutations = createCqrsMutations(commandBus);
    const lastToast = () => useToastStore.getState().toasts.at(-1)?.message;

    beforeEach(() => {
      useLayoutStore.setState({
        layout: createTestLayout({
          bins: [
            createTestBin({ id: binId('a'), x: gridUnits(0) }),
            createTestBin({ id: binId('b'), x: gridUnits(2) }),
            createTestBin({ id: binId('c'), x: gridUnits(4) }),
          ],
        }),
      });
    });

    it('counts the bins when every command in the batch is the same', () => {
      batch(() => {
        for (const id of ['a', 'b', 'c']) mutations.updateBin(binId(id), { label: 'Screws' });
      });

      useHistoryStore.getState().undo();
      expect(lastToast()).toBe('↩ Undid: Updated 3 bins');

      useHistoryStore.getState().redo();
      expect(lastToast()).toBe('↪ Redid: Updated 3 bins');
    });

    it('names a batch of one command as the command alone', () => {
      batch(() => mutations.updateBin(binId('a'), { label: 'Screws' }));

      useHistoryStore.getState().undo();
      expect(lastToast()).toBe('↩ Undid: Updated bin');
    });

    it('does not count a command that the batch refused', () => {
      batch(() => {
        mutations.updateBin(binId('a'), { label: 'Screws' });
        mutations.updateBin(binId('missing'), { label: 'Screws' });
        mutations.updateBin(binId('b'), { label: 'Screws' });
      });

      useHistoryStore.getState().undo();
      expect(lastToast()).toBe('↩ Undid: Updated 2 bins');
    });

    it('leaves half-grid mode alone when the undone batch did not change it', () => {
      batch(() => mutations.updateBin(binId('a'), { label: 'Screws' }));
      useHalfGridModeStore.getState().setHalfGridMode(true);

      useHistoryStore.getState().undo();
      expect(useHalfGridModeStore.getState().halfGridMode).toBe(true);

      useHalfGridModeStore.getState().setHalfGridMode(false);
      useHistoryStore.getState().redo();
      expect(useHalfGridModeStore.getState().halfGridMode).toBe(false);
    });

    it('lets a command that changed nothing neither count nor name the batch', () => {
      batch(() => {
        mutations.updateBin(binId('a'), { label: '' });
        mutations.moveBinToStaging(binId('b'));
      });

      useHistoryStore.getState().undo();
      expect(lastToast()).toBe('↩ Undid: Moved bin to stash');
    });

    it('names a mixed batch after its first command', () => {
      batch(() => {
        mutations.updateBin(binId('a'), { label: 'Screws' });
        mutations.updateBin(binId('b'), { label: 'Screws' });
        mutations.moveBinToStaging(binId('c'));
      });

      useHistoryStore.getState().undo();
      expect(lastToast()).toBe('↩ Undid: Updated bin');
    });
  });

  describe('rollBack', () => {
    const { setName } = createCqrsMutations(commandBus);
    const name = () => useLayoutStore.getState().layout.name;
    const mark = () => useHistoryStore.getState();

    it('takes back every step since the mark, with the selection and the Redo from before them', () => {
      useLayoutStore.setState({ layout: createTestLayout({ name: 'First' }) });
      setName('Second');
      setName('Third');
      useHistoryStore.getState().undo();
      useSelectionStore.setState({ selectedBinIds: [] });
      const { past, future } = mark();
      const toasts = useToastStore.getState().toasts.length;
      const before = mark();

      setName('Failed');
      setName('Failed again');
      useHistoryStore.getState().rollBack(before);

      expect(name()).toBe('Second');
      expect(mark()).toMatchObject({ past, future, canUndo: true, canRedo: true });
      expect(useToastStore.getState().toasts).toHaveLength(toasts);
      useHistoryStore.getState().redo();
      expect(name()).toBe('Third');
    });

    it('brings back the selection that the first step had', () => {
      const bin = createTestBin();
      useLayoutStore.setState({ layout: createTestLayout({ bins: [bin] }) });
      useSelectionStore.setState({ selectedBinIds: [bin.id] });
      const before = mark();
      setName('Failed');
      useSelectionStore.setState({ selectedBinIds: [] });
      setName('Failed again');
      useHistoryStore.getState().rollBack(before);
      expect(useSelectionStore.getState().selectedBinIds).toEqual([bin.id]);
    });

    it('brings back the half-grid mode that a later step changed', () => {
      useHalfGridModeStore.getState().setHalfGridMode(false);
      const before = mark();
      setName('Failed');
      useHistoryStore.getState().push(useLayoutStore.getState().layout, 'bin.add', undefined, {
        halfGridMode: false,
      });
      useHalfGridModeStore.getState().setHalfGridMode(true);
      useHistoryStore.getState().rollBack(before);
      expect(useHalfGridModeStore.getState().halfGridMode).toBe(false);
    });

    it('changes nothing when no step followed the mark', () => {
      setName('Kept');
      useHistoryStore.getState().rollBack(mark());
      expect(name()).toBe('Kept');
      expect(mark().past).toHaveLength(1);
    });

    it('takes back a step that pushed the oldest one out of a full stack', () => {
      useLayoutStore.setState({ layout: createTestLayout({ name: 'Start' }) });
      for (let i = 1; i <= CONSTRAINTS.UNDO_LIMIT; i++) setName(`Name ${i}`);
      const before = mark();
      setName('Failed');
      expect(mark().past[0]).not.toBe(before.past[0]);
      useHistoryStore.getState().rollBack(before);
      expect(name()).toBe(`Name ${CONSTRAINTS.UNDO_LIMIT}`);
      expect(mark().past).toBe(before.past);
    });
  });

  describe('step ids and late effects', () => {
    const { setName } = createCqrsMutations(commandBus);
    const history = () => useHistoryStore.getState();
    const names = (entries: readonly { layout: Layout }[]) => entries.map((e) => e.layout.name);
    const late = (layout: Layout): Layout => ({ ...layout, name: `${layout.name}, late` });

    /** Steps from A to B, B to C and C to D, with D on screen. */
    function threeSteps(): [number, number, number] {
      useLayoutStore.setState({ layout: createTestLayout({ name: 'A' }) });
      for (const name of ['B', 'C', 'D']) setName(name);
      const [first, second, third] = history().past.map((entry) => entry.step ?? NaN);
      return [first, second, third];
    }

    it('gives each step an id that stays with it through undo and redo', () => {
      const steps = threeSteps();
      expect(new Set(steps).size).toBe(3);

      history().undo();
      history().undo();
      expect(history().past.map((e) => e.step)).toEqual(steps.slice(0, 1));
      expect(history().future.map((e) => e.step)).toEqual(steps.slice(1));

      history().redo();
      history().redo();
      expect(history().past.map((e) => e.step)).toEqual(steps);
    });

    it('changes the layouts from after a step, and leaves the one from before it', () => {
      const [, second] = threeSteps();
      history().amendAfter(second, late);
      expect(names(history().past)).toEqual(['A', 'B', 'C, late']);
    });

    it('changes the layouts from after a step that was undone', () => {
      const [first, second] = threeSteps();
      history().undo();
      history().undo();
      history().amendAfter(second, late);
      expect(names(history().past)).toEqual(['A']);
      expect(names(history().future)).toEqual(['C, late', 'D, late']);

      history().amendAfter(first, late);
      expect(names(history().past)).toEqual(['A']);
      expect(names(history().future)).toEqual(['C, late, late', 'D, late, late']);
    });

    it('counts a step that the limit trimmed as before all others, also undone ones', () => {
      const [first] = threeSteps();
      for (let i = 0; i < CONSTRAINTS.UNDO_LIMIT; i++) history().push(createTestLayout());
      history().undo();
      history().amendAfter(first, late);
      const all = names([...history().past, ...history().future]);
      expect(all).toHaveLength(CONSTRAINTS.UNDO_LIMIT);
      expect(all.every((name) => name.endsWith(', late'))).toBe(true);
    });

    it('changes nothing for a step that an edit after its undo dropped', () => {
      const [, , third] = threeSteps();
      history().undo();
      history().push(createTestLayout({ name: 'E' }));
      history().amendAfter(third, late);
      expect(names(history().past)).toEqual(['A', 'B', 'E']);
    });

    it('changes nothing in a layout that was opened after the step', () => {
      const [first] = threeSteps();
      history().clear();
      history().push(createTestLayout({ name: 'Other' }));
      history().amendAfter(first, late);
      expect(names(history().past)).toEqual(['Other']);
    });

    it('changes the layouts that undo can go back to, and leaves those of redo', () => {
      threeSteps();
      history().undo();
      history().amendPast(late);
      expect(names(history().past)).toEqual(['A, late', 'B, late']);
      expect(names(history().future)).toEqual(['D']);
    });

    it('keeps an entry as it is when its layout does not change', () => {
      const [first] = threeSteps();
      const { past } = history();
      history().amendAfter(first, (layout) => layout);
      history().past.forEach((entry, i) => expect(entry).toBe(past[i]));
    });
  });

  describe('the bus it restores through', () => {
    it('sends one restore for an undo and one for a redo, each with its layout and direction', () => {
      const dispatch = vi.fn(commandBus.dispatch);
      connectHistory({ dispatch });
      try {
        const before = createTestLayout({ name: 'Before' });
        useLayoutStore.setState({ layout: createTestLayout({ name: 'After' }) });
        useHistoryStore.getState().push(before, 'bin.add');

        useHistoryStore.getState().undo();
        useHistoryStore.getState().redo();
      } finally {
        connectHistory(commandBus);
      }

      const sent = dispatch.mock.calls.map(([command]) => command);
      expect(sent).toMatchObject([
        { type: 'layout.restore', payload: { direction: 'undo', layout: { name: 'Before' } } },
        { type: 'layout.restore', payload: { direction: 'redo', layout: { name: 'After' } } },
      ]);
      expect(sent).toHaveLength(2);
    });

    it('refuses to undo or redo with no bus, and keeps both stacks', async () => {
      vi.resetModules();
      const { useHistoryStore: unconnected } = await import('./historyStore');
      const entry = { layout: createTestLayout(), commandType: 'bin.add' as const };
      const stacks = { past: [entry], future: [entry], canUndo: true, canRedo: true };
      unconnected.setState(stacks);

      expect(() => unconnected.getState().undo()).toThrow('command bus');
      expect(() => unconnected.getState().redo()).toThrow('command bus');
      expect(() => unconnected.getState().rollBack({ past: [], future: [] })).toThrow(
        'command bus'
      );
      expect(unconnected.getState()).toMatchObject(stacks);
    });
  });
});
