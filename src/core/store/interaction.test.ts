import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useInteractionStore } from '@/core/store/interaction';
import { resetAllStores } from '@/test/testUtils';
import type { Interaction } from '@/core/types';
import { binId, gridUnits, heightUnits } from '@/core/types';

const handoff = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog/handoffEvents', () => ({ trackDesignHandoff: handoff }));

const getState = () => useInteractionStore.getState();

describe('interaction store', () => {
  beforeEach(() => {
    resetAllStores();
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('initial state', () => {
    it('starts with no active interaction', () => {
      expect(getState().interaction).toBeNull();
    });

    it('starts with no drop target', () => {
      expect(getState().dropTarget).toBeNull();
    });

    it('starts with no paint size', () => {
      expect(getState().paintSize).toBeNull();
    });

    it('starts with keyboard modes disabled', () => {
      expect(getState().keyboardDragMode).toBe(false);
      expect(getState().keyboardResizeMode).toBe(false);
    });

    it('starts with no live message', () => {
      expect(getState().liveMessage).toBeNull();
    });
  });

  describe('interaction', () => {
    it('setInteraction sets the active interaction', () => {
      const interaction: Interaction = {
        type: 'draw',
        start: { x: gridUnits(0), y: gridUnits(0) },
        current: { x: gridUnits(2), y: gridUnits(2) },
      };
      getState().setInteraction(interaction);
      expect(getState().interaction).toEqual(interaction);
    });

    it('setInteraction with null clears the interaction', () => {
      getState().setInteraction({
        type: 'draw',
        start: { x: gridUnits(0), y: gridUnits(0) },
        current: { x: gridUnits(1), y: gridUnits(1) },
      });
      getState().setInteraction(null);
      expect(getState().interaction).toBeNull();
    });
  });

  describe('drop target', () => {
    it('setDropTarget sets staging target', () => {
      getState().setDropTarget('staging');
      expect(getState().dropTarget).toBe('staging');
    });

    it('setDropTarget clears with null', () => {
      getState().setDropTarget('staging');
      getState().setDropTarget(null);
      expect(getState().dropTarget).toBeNull();
    });

    it('clears with the interaction that ends, and stays while one is set', () => {
      getState().setInteraction({
        type: 'draw',
        start: { x: gridUnits(0), y: gridUnits(0) },
        current: { x: gridUnits(1), y: gridUnits(1) },
      });
      getState().setDropTarget('staging');
      getState().setInteraction({
        type: 'draw',
        start: { x: gridUnits(0), y: gridUnits(0) },
        current: { x: gridUnits(2), y: gridUnits(2) },
      });
      expect(getState().dropTarget).toBe('staging');

      getState().setInteraction(null);
      expect(getState().dropTarget).toBeNull();
    });
  });

  describe('paint mode', () => {
    it('setPaintSize sets the brush size', () => {
      getState().setPaintSize({ width: 2, depth: 3 });
      expect(getState().paintSize).toEqual({ width: 2, depth: 3 });
    });

    it('setPaintSize clears with null', () => {
      getState().setPaintSize({ width: 1, depth: 1 });
      getState().setPaintSize(null);
      expect(getState().paintSize).toBeNull();
    });

    it('togglePaintSize activates a size when none is set', () => {
      getState().togglePaintSize({ width: 2, depth: 2 });
      expect(getState().paintSize).toEqual({ width: 2, depth: 2 });
    });

    it('togglePaintSize deactivates matching size', () => {
      getState().setPaintSize({ width: 2, depth: 2 });
      getState().togglePaintSize({ width: 2, depth: 2 });
      expect(getState().paintSize).toBeNull();
    });

    it('togglePaintSize switches to different size', () => {
      getState().setPaintSize({ width: 1, depth: 1 });
      getState().togglePaintSize({ width: 2, depth: 3 });
      expect(getState().paintSize).toEqual({ width: 2, depth: 3 });
    });
  });

  describe('keyboard modes', () => {
    it('setKeyboardDragMode enables drag mode', () => {
      getState().setKeyboardDragMode(true);
      expect(getState().keyboardDragMode).toBe(true);
    });

    it('enabling drag mode disables resize mode', () => {
      getState().setKeyboardResizeMode(true);
      expect(getState().keyboardResizeMode).toBe(true);

      getState().setKeyboardDragMode(true);
      expect(getState().keyboardDragMode).toBe(true);
      expect(getState().keyboardResizeMode).toBe(false);
    });

    it('enabling resize mode disables drag mode', () => {
      getState().setKeyboardDragMode(true);
      expect(getState().keyboardDragMode).toBe(true);

      getState().setKeyboardResizeMode(true);
      expect(getState().keyboardResizeMode).toBe(true);
      expect(getState().keyboardDragMode).toBe(false);
    });

    it('disabling drag mode does not affect resize mode', () => {
      getState().setKeyboardResizeMode(true);
      getState().setKeyboardDragMode(false);
      expect(getState().keyboardResizeMode).toBe(true);
      expect(getState().keyboardDragMode).toBe(false);
    });
  });

  describe('accessibility', () => {
    it('announceToScreenReader sets a live message', () => {
      getState().announceToScreenReader('Bin moved to row 2');
      expect(getState().liveMessage).toBe('Bin moved to row 2');
    });

    it('live message clears after timeout', () => {
      getState().announceToScreenReader('Bin deleted');
      expect(getState().liveMessage).toBe('Bin deleted');

      vi.advanceTimersByTime(1000);
      expect(getState().liveMessage).toBeNull();
    });

    it('should not throw when clearing message after timeout', () => {
      getState().announceToScreenReader('Test message');
      expect(() => vi.advanceTimersByTime(1000)).not.toThrow();
      expect(getState().liveMessage).toBeNull();
    });
  });

  describe('placement', () => {
    const request = {
      source: 'designer' as const,
      layoutId: null,
      name: 'Deep tray',
      height: heightUnits(3),
    };
    const ghost = { x: gridUnits(1), y: gridUnits(2), width: gridUnits(2), depth: gridUnits(1) };

    it('starts with no placement and exits paint', () => {
      getState().setPaintSize({ width: 1, depth: 1 });
      getState().startPlacement(request, ghost);
      expect(getState().placement).toEqual({ request, ghost, placedIds: [] });
      expect(getState().paintSize).toBeNull();
    });

    it('ends when paint mode starts', () => {
      getState().startPlacement(request, ghost);
      getState().setPaintSize({ width: 1, depth: 1 });
      expect(getState().placement).toBeNull();

      getState().startPlacement(request, ghost);
      getState().togglePaintSize({ width: 2, depth: 2 });
      expect(getState().placement).toBeNull();
    });

    it('reports the bins that a placement dropped when it ends', () => {
      handoff.mockReset();
      getState().startPlacement(request, ghost);
      getState().endPlacement();
      expect(handoff).not.toHaveBeenCalled();

      getState().startPlacement(request, ghost);
      getState().recordPlacementDrop(binId('a'), ghost);
      getState().recordPlacementDrop(binId('b'), ghost);
      getState().endPlacement();
      getState().endPlacement();
      expect(handoff.mock.calls).toEqual([['placed', 2]]);
    });

    it('reports a placement that another placement or paint ends', () => {
      handoff.mockReset();
      const drop = (id: string) => getState().recordPlacementDrop(binId(id), ghost);
      getState().startPlacement({ ...request, source: 'tray' }, ghost);
      drop('a');
      getState().startPlacement(request, ghost);
      drop('b');
      getState().setPaintSize({ width: 1, depth: 1 });
      getState().setPaintSize(null);
      getState().startPlacement(request, ghost);
      drop('c');
      getState().togglePaintSize({ width: 1, depth: 1 });
      getState().togglePaintSize({ width: 1, depth: 1 });
      expect(handoff.mock.calls).toEqual([
        ['tray_placed', 1],
        ['placed', 1],
        ['placed', 1],
      ]);
    });

    it('records each drop with the ghost that follows it', () => {
      getState().startPlacement(request, ghost);
      const next = { ...ghost, x: gridUnits(3) };
      getState().recordPlacementDrop(binId('a'), next);
      getState().recordPlacementDrop(binId('b'), next);
      expect(getState().placement?.placedIds).toEqual(['a', 'b']);
      expect(getState().placement?.ghost).toEqual(next);
    });

    it('marks a drag, and keeps the placement for clicks when the drag ends', () => {
      getState().startPlacement(request, ghost, { drag: true });
      expect(getState().placement).toEqual({ request, ghost, placedIds: [], drag: true });
      getState().endPlacementDrag();
      expect(getState().placement).toEqual({ request, ghost, placedIds: [] });
      getState().endPlacement();
      getState().endPlacementDrag();
      expect(getState().placement).toBeNull();
    });

    it('holds a release only during a drag, and drops it when the drag ends', () => {
      getState().startPlacement(request, ghost);
      getState().holdPlacementRelease({ x: 5, y: 6 });
      expect(getState().placement?.release).toBeUndefined();
      getState().startPlacement(request, ghost, { drag: true });
      getState().holdPlacementRelease({ x: 5, y: 6 });
      expect(getState().placement?.release).toEqual({ x: 5, y: 6 });
      getState().endPlacementDrag();
      expect(getState().placement).toEqual({ request, ghost, placedIds: [] });
    });

    it('keeps one link target, and drops it when the drag ends', () => {
      const target = { binId: binId('a'), fits: true };
      getState().setPlacementLink(target);
      expect(getState().placement).toBeNull();
      getState().startPlacement(request, ghost, { drag: true });
      getState().setPlacementLink(target);
      const first = getState().placement;
      getState().setPlacementLink({ ...target });
      expect(getState().placement).toBe(first);
      getState().setPlacementLink(null);
      expect(getState().placement?.link).toBeUndefined();
      getState().setPlacementLink({ binId: binId('b'), fits: false });
      getState().endPlacementDrag();
      expect(getState().placement).toEqual({ request, ghost, placedIds: [] });
    });

    it('ignores ghost moves and drops with no placement', () => {
      getState().setPlacementGhost(ghost);
      getState().recordPlacementDrop(binId('a'), ghost);
      expect(getState().placement).toBeNull();
    });
  });

  describe('new design draw', () => {
    const request = {
      source: 'tray' as const,
      layoutId: null,
      name: 'Deep tray',
      height: heightUnits(3),
    };
    const ghost = { x: gridUnits(1), y: gridUnits(2), width: gridUnits(2), depth: gridUnits(1) };

    it('starts disarmed with no recorded bin', () => {
      expect(getState().newDesignDraw).toBe(false);
      expect(getState().newDesignBinId).toBeNull();
    });

    it('arming clears the paint size and ends placement', () => {
      getState().setPaintSize({ width: 2, depth: 2 });
      getState().armNewDesignDraw();
      expect(getState().newDesignDraw).toBe(true);
      expect(getState().paintSize).toBeNull();

      getState().cancelNewDesignDraw();
      getState().startPlacement(request, ghost);
      getState().armNewDesignDraw();
      expect(getState().newDesignDraw).toBe(true);
      expect(getState().placement).toBeNull();
    });

    it('a paint size disarms the draw', () => {
      getState().armNewDesignDraw();
      getState().setPaintSize({ width: 1, depth: 1 });
      expect(getState().newDesignDraw).toBe(false);

      getState().armNewDesignDraw();
      getState().togglePaintSize({ width: 1, depth: 1 });
      expect(getState().newDesignDraw).toBe(false);
    });

    it('placement mode disarms the draw', () => {
      getState().armNewDesignDraw();
      getState().startPlacement(request, ghost);
      expect(getState().newDesignDraw).toBe(false);
    });

    it('records the drawn bin, disarms, and hands the id out once', () => {
      getState().armNewDesignDraw();
      getState().recordNewDesignBin(binId('drawn'));
      expect(getState().newDesignDraw).toBe(false);
      expect(getState().newDesignBinId).toBe('drawn');
      expect(getState().takeNewDesignBin()).toBe('drawn');
      expect(getState().takeNewDesignBin()).toBeNull();
      expect(getState().newDesignBinId).toBeNull();
    });

    it('cancel disarms the draw', () => {
      getState().armNewDesignDraw();
      getState().cancelNewDesignDraw();
      expect(getState().newDesignDraw).toBe(false);
    });
  });
});
