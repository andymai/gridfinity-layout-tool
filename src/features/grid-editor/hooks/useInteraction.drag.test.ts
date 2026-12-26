import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useInteraction } from '@/features/grid-editor/hooks/useInteraction';
import { useLayoutStore } from '@/core/store/layout';
import { useSelectionStore } from '@/core/store/selection';
import { useInteractionStore } from '@/core/store/interaction';
import { binId, gridUnits, heightUnits } from '@/core/types';
import type { BinId } from '@/core/types';
import { STAGING_ID } from '@/core/constants';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useToastStore } from '@/core/store/toast';
import { getBinId } from '@/test/testUtils';
import { createMockGridRef, setupStores } from './useInteraction.testUtils';
import { layoutCommands } from '@/test/layoutCommands';

describe('startDrag', () => {
  beforeEach(() => {
    setupStores();
  });

  it('initializes drag interaction for single bin', () => {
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

    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));

    // startDrag needs client coordinates that map to grid coords
    // With BASE_CELL_SIZE=32 and gap=2, position (2,2) would be at pixel ~68,68
    act(() => {
      result.current.startDrag(binId, 68, 68);
    });

    const interaction = useInteractionStore.getState().interaction;
    expect(interaction).not.toBeNull();
    expect(interaction?.type).toBe('drag');
    if (interaction?.type === 'drag') {
      expect(interaction.binIds).toContain(binId);
      expect(interaction.valid).toBe(true);
      expect(interaction.isOverGrid).toBe(true);
    }
  });

  it('drags all selected bins when clicked bin is in selection', () => {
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

    // Select both bins
    useSelectionStore.getState().setSelectedBins([binId1, binId2]);

    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));

    // Drag the first bin (which is in selection)
    act(() => {
      result.current.startDrag(binId1, 34, 34);
    });

    const interaction = useInteractionStore.getState().interaction;
    expect(interaction?.type).toBe('drag');
    if (interaction?.type === 'drag') {
      expect(interaction.binIds).toHaveLength(2);
      expect(interaction.binIds).toContain(binId1);
      expect(interaction.binIds).toContain(binId2);
    }
  });

  it('selects only clicked bin when not in current selection', () => {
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

    // Select only first bin
    useSelectionStore.getState().setSelectedBins([binId1]);

    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));

    // Drag the second bin (not in selection)
    act(() => {
      result.current.startDrag(binId2, 100, 34);
    });

    const interaction = useInteractionStore.getState().interaction;
    expect(interaction?.type).toBe('drag');
    if (interaction?.type === 'drag') {
      expect(interaction.binIds).toHaveLength(1);
      expect(interaction.binIds).toContain(binId2);
    }
  });

  it('does nothing for non-existent bin', () => {
    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));

    act(() => {
      result.current.startDrag(binId('non-existent-id'), 50, 50);
    });

    expect(useInteractionStore.getState().interaction).toBeNull();
  });
});

describe('drag pointer events', () => {
  beforeEach(() => {
    setupStores();
  });

  it('drag interaction validates placement on move', () => {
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

    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));

    act(() => {
      result.current.startDrag(binId, 68, 68);
    });

    expect(useInteractionStore.getState().interaction?.type).toBe('drag');

    // Simulate pointer move
    act(() => {
      const moveEvent = new PointerEvent('pointermove', {
        clientX: 100,
        clientY: 100,
        bubbles: true,
      });
      document.dispatchEvent(moveEvent);
    });

    // Interaction should still be drag type
    expect(useInteractionStore.getState().interaction?.type).toBe('drag');
  });

  it('drag interaction completes on pointer up', () => {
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

    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));

    act(() => {
      result.current.startDrag(binId, 68, 68);
    });

    // Simulate pointer up
    act(() => {
      const upEvent = new PointerEvent('pointerup', { bubbles: true });
      document.dispatchEvent(upEvent);
    });

    // Interaction should be cleared
    expect(useInteractionStore.getState().interaction).toBeNull();
  });

  it('drag to staging moves bin to staging', () => {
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

    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));

    act(() => {
      result.current.startDrag(binId, 68, 68);
    });

    // Set drop target to staging
    act(() => {
      useInteractionStore.getState().setDropTarget('staging');
    });

    // Simulate pointer up
    act(() => {
      const upEvent = new PointerEvent('pointerup', { bubbles: true });
      document.dispatchEvent(upEvent);
    });

    // Bin should be in staging
    const bin = useLayoutStore.getState().layout.bins.find((b) => b.id === binId);
    expect(bin?.layerId).toBe(STAGING_ID);
  });

  it('pointer cancel does not commit drag movement', () => {
    const gridRef = createMockGridRef();
    const layout = useLayoutStore.getState().layout;
    const layerId = layout.layers[0].id;
    const categoryId = layout.categories[0].id;

    // Add a bin at position (2, 2)
    const addResult = layoutCommands.addBin({
      layerId,
      x: gridUnits(2),
      y: gridUnits(2),
      width: gridUnits(2),
      depth: gridUnits(2),
      height: heightUnits(3),
      category: categoryId,
      label: 'Test',
      notes: '',
    });
    const binId = getBinId(addResult);

    const { result } = renderHook(() => useInteraction(gridRef));

    // Start dragging
    act(() => {
      result.current.startDrag(binId, 68, 68);
    });

    expect(useInteractionStore.getState().interaction?.type).toBe('drag');

    // Simulate pointer cancel
    act(() => {
      const cancelEvent = new PointerEvent('pointercancel', { bubbles: true });
      document.dispatchEvent(cancelEvent);
    });

    // Bin should still be at original position
    const bin = useLayoutStore.getState().layout.bins.find((b) => b.id === binId);
    expect(bin?.x).toBe(2);
    expect(bin?.y).toBe(2);
  });

  it('pointer cancel clears drop target if set during drag', () => {
    const gridRef = createMockGridRef();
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
      label: '',
      notes: '',
    });
    const binId = getBinId(addResult);

    const { result } = renderHook(() => useInteraction(gridRef));

    // Start drag and set drop target
    act(() => {
      result.current.startDrag(binId, 36, 36);
    });
    act(() => {
      useInteractionStore.getState().setDropTarget('staging');
    });

    expect(useInteractionStore.getState().dropTarget).toBe('staging');

    // Simulate pointer cancel
    act(() => {
      const cancelEvent = new PointerEvent('pointercancel', { bubbles: true });
      document.dispatchEvent(cancelEvent);
    });

    // Drop target should be cleared
    expect(useInteractionStore.getState().dropTarget).toBeNull();
    // Bin should NOT be deleted
    expect(useLayoutStore.getState().layout.bins.find((b) => b.id === binId)).toBeDefined();
  });
});

describe('moves within one frame', () => {
  const CELL = 33;
  const GRID_ROWS = 8;
  let bin: BinId;

  const fire = (type: string, x: number, y = 0, init: PointerEventInit = {}) =>
    act(() => {
      document.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          isPrimary: true,
          pointerId: 1,
          clientX: x * CELL + CELL / 2,
          clientY: (GRID_ROWS - 1 - y) * CELL + CELL / 2,
          ...init,
        })
      );
    });
  const nextFrame = () => act(() => vi.advanceTimersToNextFrame());
  const placed = (id: BinId = bin) =>
    useLayoutStore.getState().layout.bins.find((b) => b.id === id);
  const addAt = (x: number, layerId = useLayoutStore.getState().layout.layers[0].id) =>
    getBinId(
      layoutCommands.addBin({
        layerId,
        x: gridUnits(x),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
        height: heightUnits(3),
        category: useLayoutStore.getState().layout.categories[0].id,
        label: '',
        notes: '',
      })
    );
  const gridRef = createMockGridRef();
  const startDragAtOrigin = (pointerId?: number) => {
    const { result, unmount } = renderHook(() => useInteraction(gridRef));
    act(() => {
      result.current.startDrag(bin, CELL / 2, (GRID_ROWS - 1) * CELL + CELL / 2, pointerId);
    });
    return { handlers: result.current, unmount };
  };
  // The stash starts its drag through the store, not through this hook.
  const startDragFromStash = (binId: BinId) =>
    act(() =>
      useInteractionStore.getState().setInteraction({
        type: 'stagingDrag',
        binId,
        currentCoord: null,
        valid: false,
      })
    );

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    setupStores();
    const { layout } = useLayoutStore.getState();
    useLayoutStore.setState({
      layout: { ...layout, drawer: { ...layout.drawer, depth: gridUnits(GRID_ROWS) } },
    });
    bin = addAt(0);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('drops a fast drag on the last cell, though no frame came before the release', () => {
    startDragAtOrigin();

    for (const x of [1, 2, 3, 4]) fire('pointermove', x);
    fire('pointerup', 4);

    expect(placed()).toMatchObject({ x: 4, y: 0 });
    expect(useInteractionStore.getState().interaction).toBeNull();

    nextFrame();
    expect(placed()).toMatchObject({ x: 4, y: 0 });
    expect(useInteractionStore.getState().interaction).toBeNull();
  });

  it('takes the last move of a fast resize and of a fast drag from the stash', () => {
    const { handlers } = startDragAtOrigin();
    fire('pointerup', 0);

    act(() => handlers.startResize(bin, 'e'));
    for (const x of [1, 2, 3]) fire('pointermove', x);
    fire('pointerup', 3);
    expect(placed()).toMatchObject({ x: 0, width: 4 });

    const stashed = addAt(0, STAGING_ID);
    startDragFromStash(stashed);
    for (const x of [5, 6, 7]) fire('pointermove', x);
    fire('pointerup', 7);
    expect(placed(stashed)).toMatchObject({ x: 7, y: 0 });
    expect(placed(stashed)?.layerId).not.toBe(STAGING_ID);
  });

  it('processes ten moves in one frame at most twice before the release', () => {
    startDragAtOrigin();
    let updates = 0;
    const unsubscribe = useInteractionStore.subscribe(() => updates++);

    for (let i = 0; i < 10; i++) fire('pointermove', 1 + (i % 5));
    nextFrame();

    unsubscribe();
    expect(updates).toBeGreaterThan(0);
    expect(updates).toBeLessThanOrEqual(2);
    expect(useInteractionStore.getState().interaction).toMatchObject({ currentCoord: { x: 5 } });
  });

  it('attaches four pointer listeners for a whole drag, and removes them at its end', () => {
    const all = ['pointercancel', 'pointerdown', 'pointermove', 'pointerup'];
    const spies = (method: 'addEventListener' | 'removeEventListener') => [
      vi.spyOn(document, method),
      vi.spyOn(window, method),
    ];
    const pointerCalls = (on: ReturnType<typeof spies>) =>
      on
        .flatMap((spy) => spy.mock.calls.map(([type]) => type))
        .filter((type) => type.startsWith('pointer'))
        .sort();
    const added = spies('addEventListener');
    const removed = spies('removeEventListener');

    startDragAtOrigin();
    for (const x of [1, 2, 3, 4, 5]) {
      fire('pointermove', x);
      nextFrame();
    }
    expect(pointerCalls(added)).toEqual(all);
    expect(pointerCalls(removed)).toEqual([]);

    fire('pointerup', 5);
    expect(pointerCalls(added)).toEqual(all);
    expect(pointerCalls(removed)).toEqual(all);
  });

  // The floating preview has a document listener of its own, which it adds after
  // this hook's. If a move is processed first, the preview is painted a frame late.
  it('processes a move after the document listeners, also those added later', () => {
    startDragAtOrigin();
    const before: unknown[] = [];
    const later = () => {
      const { interaction } = useInteractionStore.getState();
      before.push(interaction?.type === 'drag' ? interaction.currentCoord.x : null);
    };
    document.addEventListener('pointermove', later);

    fire('pointermove', 1);
    document.removeEventListener('pointermove', later);

    expect(before).toEqual([0]);
    expect(useInteractionStore.getState().interaction).toMatchObject({ currentCoord: { x: 1 } });
  });

  it.each([
    ['Escape', () => act(() => useInteractionStore.getState().setInteraction(null))],
    ['a pointer cancel', () => fire('pointercancel', 3)],
  ])('forgets the waiting move after %s, also for the next drag', (_name, stop) => {
    const { handlers } = startDragAtOrigin();
    for (const x of [1, 2, 3]) fire('pointermove', x);
    stop();
    expect(useInteractionStore.getState().interaction).toBeNull();

    act(() => handlers.startDrag(bin, CELL / 2, (GRID_ROWS - 1) * CELL + CELL / 2));
    nextFrame();
    expect(useInteractionStore.getState().interaction).toMatchObject({
      currentCoord: { x: 0, y: 0 },
    });
    fire('pointerup', 3);
    expect(placed()).toMatchObject({ x: 0, y: 0 });
  });

  it('forgets the waiting move after an unmount', () => {
    const { unmount } = startDragAtOrigin();
    for (const x of [1, 2, 3]) fire('pointermove', x);
    unmount();
    nextFrame();
    expect(useInteractionStore.getState().interaction).toMatchObject({ currentCoord: { x: 1 } });
  });

  it('gives the moves and the release to the mode that is active now', () => {
    const { handlers } = startDragAtOrigin();
    fire('pointermove', 1);
    nextFrame();

    act(() => handlers.startResize(bin, 'e'));
    for (const x of [1, 2]) fire('pointermove', x);
    fire('pointerup', 2);

    expect(placed()).toMatchObject({ x: 0, width: 3 });
  });

  describe.each([
    ['before the next frame', () => undefined],
    ['after the next frame', nextFrame],
  ])(
    'a move that waits while another interaction replaces the drag, released %s',
    (_when, wait) => {
      it('does not resize the bin', () => {
        const { handlers } = startDragAtOrigin();
        for (const x of [1, 2, 3]) fire('pointermove', x);

        act(() => handlers.startResize(bin, 'e'));
        const resize = useInteractionStore.getState().interaction;
        wait();
        expect(useInteractionStore.getState().interaction).toBe(resize);

        fire('pointerup', 3);
        expect(placed()).toMatchObject({ x: 0, y: 0, width: 1, depth: 1 });
      });

      it('does not drop a bin from the stash on the grid', () => {
        const stashed = addAt(0, STAGING_ID);
        startDragAtOrigin(1);
        for (const x of [1, 2, 3]) fire('pointermove', x);

        startDragFromStash(stashed);
        wait();
        fire('pointerup', 6, 0, { isPrimary: false, pointerId: 2 });

        expect(placed(stashed)?.layerId).toBe(STAGING_ID);
        expect(placed()).toMatchObject({ x: 0, y: 0 });
      });

      it('does not move the bin of a second drag', () => {
        const other = addAt(6);
        const { handlers } = startDragAtOrigin();
        for (const x of [1, 2, 3]) fire('pointermove', x);

        act(() =>
          handlers.startDrag(other, 6 * CELL + CELL / 2, (GRID_ROWS - 1) * CELL + CELL / 2)
        );
        wait();
        fire('pointerup', 6);

        expect(placed(other)).toMatchObject({ x: 6, y: 0 });
        expect(placed()).toMatchObject({ x: 0, y: 0 });
      });
    }
  );

  it('cancels a draw that replaced a drag when a second finger lands', () => {
    const { handlers } = startDragAtOrigin(1);
    act(() => handlers.startDraw({ x: gridUnits(2), y: gridUnits(2) }, 1));

    fire('pointerdown', 4, 4, { isPrimary: false, pointerId: 2 });

    expect(useInteractionStore.getState().interaction).toBeNull();
  });

  // While the body holds the capture, the grid gets no pointermove, and its
  // handler is what sends this user's cursor to collaborators.
  it('releases the pointer capture at the first move', () => {
    const release = vi.spyOn(document.body, 'releasePointerCapture');
    startDragAtOrigin(1);
    expect(release).not.toHaveBeenCalled();

    fire('pointermove', 1);
    expect(release.mock.calls).toEqual([[1]]);

    for (const x of [2, 3]) fire('pointermove', x);
    fire('pointerup', 3);
    expect(release).toHaveBeenCalledTimes(1);
  });
});

describe('duplicate drag (Alt+drag)', () => {
  beforeEach(() => {
    setupStores();
  });

  it('initializes duplicate drag interaction with duplicate flag', () => {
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
        label: 'Original',
        notes: '',
      })
    );

    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));

    // Start duplicate drag (Alt+drag)
    act(() => {
      result.current.startDrag(binId, 68, 68, undefined, true);
    });

    const interaction = useInteractionStore.getState().interaction;
    expect(interaction).not.toBeNull();
    expect(interaction?.type).toBe('drag');
    if (interaction?.type === 'drag') {
      expect(interaction.binIds).toContain(binId);
      expect(interaction.duplicate).toBe(true);
    }
  });

  it('creates duplicate bins at new position on drag end', () => {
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
        notes: 'Test notes',
      })
    );

    expect(useLayoutStore.getState().layout.bins).toHaveLength(1);

    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));

    // Start duplicate drag
    act(() => {
      result.current.startDrag(binId, 34, 34, undefined, true);
    });

    // Set up a valid drop position with delta movement
    act(() => {
      useInteractionStore.setState({
        ...useInteractionStore.getState(),
        interaction: {
          type: 'drag',
          binIds: [binId],
          startCoord: { x: gridUnits(0), y: gridUnits(0) },
          currentCoord: { x: gridUnits(3), y: gridUnits(0) }, // Delta: move 3 units right
          valid: true,
          isOverGrid: true,
          duplicate: true,
        },
      });
    });

    // Simulate pointer up
    act(() => {
      const upEvent = new PointerEvent('pointerup', { bubbles: true });
      document.dispatchEvent(upEvent);
    });

    // Should now have 2 bins
    const bins = useLayoutStore.getState().layout.bins;
    expect(bins).toHaveLength(2);

    // Original should still be at original position
    const original = bins.find((b) => b.id === binId);
    expect(original?.x).toBe(0);
    expect(original?.y).toBe(0);

    // New bin should be at new position with same properties
    const duplicate = bins.find((b) => b.id !== binId);
    expect(duplicate?.x).toBe(3);
    expect(duplicate?.y).toBe(0);
    expect(duplicate?.width).toBe(2);
    expect(duplicate?.depth).toBe(2);
    expect(duplicate?.label).toBe('Original');
    expect(duplicate?.notes).toBe('Test notes');
    expect(duplicate?.category).toBe(categoryId);
  });

  it('duplicates multiple selected bins preserving arrangement', () => {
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
        label: 'Bin 1',
        notes: '',
      })
    );

    const binId2 = getBinId(
      addBin({
        layerId,
        x: gridUnits(2),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: 'Bin 2',
        notes: '',
      })
    );

    expect(useLayoutStore.getState().layout.bins).toHaveLength(2);

    // Select both bins
    useSelectionStore.getState().setSelectedBins([binId1, binId2]);

    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));

    // Start duplicate drag on first bin
    act(() => {
      result.current.startDrag(binId1, 34, 34, undefined, true);
    });

    // Set up valid drop with delta
    act(() => {
      useInteractionStore.setState({
        ...useInteractionStore.getState(),
        interaction: {
          type: 'drag',
          binIds: [binId1, binId2],
          startCoord: { x: gridUnits(0), y: gridUnits(0) },
          currentCoord: { x: gridUnits(0), y: gridUnits(3) }, // Delta: move 3 units up
          valid: true,
          isOverGrid: true,
          duplicate: true,
        },
      });
    });

    // Simulate pointer up
    act(() => {
      const upEvent = new PointerEvent('pointerup', { bubbles: true });
      document.dispatchEvent(upEvent);
    });

    // Should now have 4 bins (2 original + 2 duplicates)
    const bins = useLayoutStore.getState().layout.bins;
    expect(bins).toHaveLength(4);

    // Originals should still be at original positions
    const original1 = bins.find((b) => b.id === binId1);
    const original2 = bins.find((b) => b.id === binId2);
    expect(original1?.x).toBe(0);
    expect(original1?.y).toBe(0);
    expect(original2?.x).toBe(2);
    expect(original2?.y).toBe(0);

    // Duplicates should be at new positions preserving relative arrangement
    const duplicates = bins.filter((b) => b.id !== binId1 && b.id !== binId2);
    expect(duplicates).toHaveLength(2);

    // Find duplicates by their labels
    const dup1 = duplicates.find((b) => b.label === 'Bin 1');
    const dup2 = duplicates.find((b) => b.label === 'Bin 2');
    expect(dup1?.x).toBe(0);
    expect(dup1?.y).toBe(3);
    expect(dup2?.x).toBe(2);
    expect(dup2?.y).toBe(3);
  });

  it('does not duplicate bins when drop position is invalid', () => {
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

    expect(useLayoutStore.getState().layout.bins).toHaveLength(1);

    const gridRef = createMockGridRef();
    renderHook(() => useInteraction(gridRef));

    // Set up invalid drop (collision or out of bounds)
    act(() => {
      useInteractionStore.setState({
        ...useInteractionStore.getState(),
        interaction: {
          type: 'drag',
          binIds: [binId],
          startCoord: { x: gridUnits(0), y: gridUnits(0) },
          currentCoord: { x: gridUnits(0), y: gridUnits(0) },
          valid: false, // Invalid position
          isOverGrid: true,
          duplicate: true,
        },
      });
    });

    // Simulate pointer up
    act(() => {
      const upEvent = new PointerEvent('pointerup', { bubbles: true });
      document.dispatchEvent(upEvent);
    });

    // Should still have only 1 bin
    expect(useLayoutStore.getState().layout.bins).toHaveLength(1);
  });

  it('does not duplicate bins when delta is zero (no movement)', () => {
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

    expect(useLayoutStore.getState().layout.bins).toHaveLength(1);

    const gridRef = createMockGridRef();
    renderHook(() => useInteraction(gridRef));

    // Set up duplicate drag with no movement
    act(() => {
      useInteractionStore.setState({
        ...useInteractionStore.getState(),
        interaction: {
          type: 'drag',
          binIds: [binId],
          startCoord: { x: gridUnits(2), y: gridUnits(2) },
          currentCoord: { x: gridUnits(0), y: gridUnits(0) }, // No delta
          valid: true,
          isOverGrid: true,
          duplicate: true,
        },
      });
    });

    // Simulate pointer up
    act(() => {
      const upEvent = new PointerEvent('pointerup', { bubbles: true });
      document.dispatchEvent(upEvent);
    });

    // Should still have only 1 bin (no duplication on zero movement)
    expect(useLayoutStore.getState().layout.bins).toHaveLength(1);
  });

  it('selects duplicated bins after successful duplicate drag', () => {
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

    const gridRef = createMockGridRef();
    renderHook(() => useInteraction(gridRef));

    // Set up duplicate drag with movement
    act(() => {
      useInteractionStore.setState({
        ...useInteractionStore.getState(),
        interaction: {
          type: 'drag',
          binIds: [binId],
          startCoord: { x: gridUnits(0), y: gridUnits(0) },
          currentCoord: { x: gridUnits(3), y: gridUnits(0) },
          valid: true,
          isOverGrid: true,
          duplicate: true,
        },
      });
    });

    // Simulate pointer up
    act(() => {
      const upEvent = new PointerEvent('pointerup', { bubbles: true });
      document.dispatchEvent(upEvent);
    });

    // The new duplicate should be selected
    const selectedBinIds = useSelectionStore.getState().selectedBinIds;
    expect(selectedBinIds).toHaveLength(1);
    expect(selectedBinIds[0]).not.toBe(binId); // Should be the new bin, not the original
  });
});

describe('drag completion with movement', () => {
  beforeEach(() => {
    setupStores();
  });

  it('moves bin to new position when drag completes with valid delta', () => {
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

    const gridRef = createMockGridRef();
    renderHook(() => useInteraction(gridRef));

    // Set up a valid drag with actual movement
    act(() => {
      useInteractionStore.setState({
        ...useInteractionStore.getState(),
        interaction: {
          type: 'drag',
          binIds: [binId],
          startCoord: { x: gridUnits(0), y: gridUnits(0) },
          currentCoord: { x: gridUnits(3), y: gridUnits(2) }, // Move delta: (3, 2)
          valid: true,
          isOverGrid: true,
        },
      });
    });

    // Simulate pointer up to complete drag
    act(() => {
      const upEvent = new PointerEvent('pointerup', { bubbles: true });
      document.dispatchEvent(upEvent);
    });

    // Bin should now be at new position
    const bin = useLayoutStore.getState().layout.bins.find((b) => b.id === binId);
    expect(bin?.x).toBe(3);
    expect(bin?.y).toBe(2);
  });

  it('moves multiple bins preserving relative arrangement', () => {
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
        x: gridUnits(2),
        y: gridUnits(0),
        width: gridUnits(2),
        depth: gridUnits(2),
        height: heightUnits(3),
        category: categoryId,
        label: '',
        notes: '',
      })
    );

    const gridRef = createMockGridRef();
    renderHook(() => useInteraction(gridRef));

    // Set up valid drag for both bins
    act(() => {
      useInteractionStore.setState({
        ...useInteractionStore.getState(),
        interaction: {
          type: 'drag',
          binIds: [binId1, binId2],
          startCoord: { x: gridUnits(0), y: gridUnits(0) },
          currentCoord: { x: gridUnits(0), y: gridUnits(3) }, // Move delta: (0, 3)
          valid: true,
          isOverGrid: true,
        },
      });
    });

    // Complete drag
    act(() => {
      const upEvent = new PointerEvent('pointerup', { bubbles: true });
      document.dispatchEvent(upEvent);
    });

    // Both bins should be moved preserving arrangement
    const bins = useLayoutStore.getState().layout.bins;
    const bin1 = bins.find((b) => b.id === binId1);
    const bin2 = bins.find((b) => b.id === binId2);
    expect(bin1?.x).toBe(0);
    expect(bin1?.y).toBe(3);
    expect(bin2?.x).toBe(2);
    expect(bin2?.y).toBe(3);
  });
});

describe('swap drag (Shift+drag)', () => {
  // 10x8 drawer, 32px cells, 1px gap: a point at (x * 33 + 10, 240) sits in grid cell (x, 0).
  const CELL_ROW_0_Y = 240;
  const clientXForCell = (x: number): number => x * 33 + 10;
  const POINTER_ID = 1;

  function addTestBin(x: number, width: number, depth: number, label: string) {
    const { layout } = useLayoutStore.getState();
    const { addBin } = layoutCommands;
    return getBinId(
      addBin({
        layerId: layout.layers[0].id,
        x: gridUnits(x),
        y: gridUnits(0),
        width: gridUnits(width),
        depth: gridUnits(depth),
        height: heightUnits(3),
        category: layout.categories[0].id,
        label,
        notes: '',
      })
    );
  }

  function dragOnto(start: () => void, targetCellX: number): void {
    act(start);
    act(() => {
      document.dispatchEvent(
        new PointerEvent('pointermove', {
          clientX: clientXForCell(targetCellX),
          clientY: CELL_ROW_0_Y,
          bubbles: true,
          isPrimary: true,
          pointerId: POINTER_ID,
        })
      );
    });
    act(() => {
      document.dispatchEvent(
        new PointerEvent('pointerup', { bubbles: true, pointerId: POINTER_ID })
      );
    });
  }

  function binById(id: string) {
    return useLayoutStore.getState().layout.bins.find((b) => b.id === id);
  }

  beforeEach(() => {
    setupStores();
  });

  it('starts the drag in swap mode when the swap flag is set', () => {
    const dragged = addTestBin(0, 2, 2, 'A');
    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));

    act(() => {
      result.current.startDrag(dragged, clientXForCell(0), CELL_ROW_0_Y, undefined, false, true);
    });

    const interaction = useInteractionStore.getState().interaction;
    expect(interaction?.type).toBe('drag');
    if (interaction?.type === 'drag') {
      expect(interaction.swapMode).toBe(true);
      expect(interaction.duplicate).toBe(false);
    }
  });

  it('swaps two same-size bins as one undo step', () => {
    const dragged = addTestBin(0, 2, 2, 'A');
    const target = addTestBin(4, 2, 2, 'B');
    useHistoryStore.getState().clear();
    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));

    dragOnto(() => {
      result.current.startDrag(dragged, clientXForCell(0), CELL_ROW_0_Y, POINTER_ID, false, true);
    }, 4);

    expect(binById(dragged)).toMatchObject({ x: 4, y: 0, width: 2, depth: 2 });
    expect(binById(target)).toMatchObject({ x: 0, y: 0, width: 2, depth: 2 });
    expect(useToastStore.getState().toasts.at(-1)).toMatchObject({
      message: 'Bins swapped positions',
      type: 'success',
    });
    expect(useHistoryStore.getState().past).toHaveLength(1);

    act(() => {
      useHistoryStore.getState().undo();
    });

    expect(binById(dragged)).toMatchObject({ x: 0, y: 0 });
    expect(binById(target)).toMatchObject({ x: 4, y: 0 });
  });

  it('rotates the dragged bin when it swaps with a rotated match', () => {
    const dragged = addTestBin(0, 2, 3, 'A');
    const target = addTestBin(4, 3, 2, 'B');
    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));

    dragOnto(() => {
      result.current.startDrag(dragged, clientXForCell(0), CELL_ROW_0_Y, POINTER_ID, false, true);
    }, 4);

    expect(binById(dragged)).toMatchObject({ x: 4, y: 0, width: 3, depth: 2 });
    expect(binById(target)).toMatchObject({ x: 0, y: 0, width: 3, depth: 2 });
    expect(useToastStore.getState().toasts.at(-1)?.message).toBe(
      'Bins swapped positions (rotated to fit)'
    );
  });

  it('offers no swap when the swapped bins would overlap', () => {
    const dragged = addTestBin(0, 2, 3, 'A');
    const target = addTestBin(2, 3, 2, 'B');
    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));

    act(() => {
      result.current.startDrag(dragged, clientXForCell(0), CELL_ROW_0_Y, POINTER_ID, false, true);
    });
    act(() => {
      document.dispatchEvent(
        new PointerEvent('pointermove', {
          clientX: clientXForCell(2),
          clientY: CELL_ROW_0_Y,
          bubbles: true,
          isPrimary: true,
          pointerId: POINTER_ID,
        })
      );
    });

    const interaction = useInteractionStore.getState().interaction;
    expect(interaction?.type).toBe('drag');
    if (interaction?.type === 'drag') {
      expect(interaction.swapMode).toBe(true);
      expect(interaction.swapTarget).toBeUndefined();
    }
    expect(binById(target)).toMatchObject({ x: 2, y: 0, width: 3, depth: 2 });
  });

  it('does not swap without the swap flag', () => {
    const dragged = addTestBin(0, 2, 2, 'A');
    const target = addTestBin(4, 2, 2, 'B');
    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));

    dragOnto(() => {
      result.current.startDrag(dragged, clientXForCell(0), CELL_ROW_0_Y, POINTER_ID);
    }, 4);

    expect(binById(target)).toMatchObject({ x: 4, y: 0 });
    expect(binById(dragged)?.x).not.toBe(4);
  });

  it('falls back to a group move when more than one bin is selected', () => {
    const dragged = addTestBin(0, 2, 2, 'A');
    const partner = addTestBin(2, 2, 2, 'B');
    useSelectionStore.getState().setSelectedBins([dragged, partner]);
    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));

    act(() => {
      result.current.startDrag(dragged, clientXForCell(0), CELL_ROW_0_Y, undefined, false, true);
    });

    const interaction = useInteractionStore.getState().interaction;
    expect(interaction?.type).toBe('drag');
    if (interaction?.type === 'drag') {
      expect(interaction.binIds).toHaveLength(2);
      expect(interaction.swapMode).toBe(false);
    }
  });

  function pairBins(pairId: string, ...ids: BinId[]): void {
    const { layout } = useLayoutStore.getState();
    useLayoutStore.setState({
      layout: {
        ...layout,
        bins: layout.bins.map((b) => (ids.includes(b.id) ? { ...b, pairId } : b)),
      },
    });
  }

  function hoverDuringSwapDrag(dragged: BinId, targetCellX: number): void {
    const gridRef = createMockGridRef();
    const { result } = renderHook(() => useInteraction(gridRef));
    act(() => {
      result.current.startDrag(dragged, clientXForCell(0), CELL_ROW_0_Y, POINTER_ID, false, true);
    });
    act(() => {
      document.dispatchEvent(
        new PointerEvent('pointermove', {
          clientX: clientXForCell(targetCellX),
          clientY: CELL_ROW_0_Y,
          bubbles: true,
          isPrimary: true,
          pointerId: POINTER_ID,
        })
      );
    });
  }

  it('offers no swap with one half of a pair, and the drop leaves the pair in place', () => {
    const dragged = addTestBin(0, 2, 2, 'A');
    const block = addTestBin(4, 2, 2, 'Block');
    const rest = addTestBin(7, 2, 2, 'Rest');
    pairBins('knife', block, rest);

    hoverDuringSwapDrag(dragged, 4);

    const interaction = useInteractionStore.getState().interaction;
    expect(interaction?.type).toBe('drag');
    if (interaction?.type === 'drag') {
      expect(interaction.swapMode).toBe(true);
      expect(interaction.swapTarget).toBeUndefined();
    }

    act(() => {
      document.dispatchEvent(
        new PointerEvent('pointerup', { bubbles: true, pointerId: POINTER_ID })
      );
    });

    expect(binById(block)).toMatchObject({ x: 4, y: 0, pairId: 'knife' });
    expect(binById(rest)).toMatchObject({ x: 7, y: 0, pairId: 'knife' });
    expect(binById(dragged)).not.toMatchObject({ x: 0, y: 0 });
    expect(binById(dragged)).not.toMatchObject({ x: 4, y: 0 });
    expect(useToastStore.getState().toasts.map((toast) => toast.message)).not.toContain(
      'Bins swapped positions'
    );
  });

  it('swaps with a bin whose pairId has no partner on the grid', () => {
    const dragged = addTestBin(0, 2, 2, 'A');
    const target = addTestBin(4, 2, 2, 'Block');
    pairBins('knife', target);

    hoverDuringSwapDrag(dragged, 4);
    act(() => {
      document.dispatchEvent(
        new PointerEvent('pointerup', { bubbles: true, pointerId: POINTER_ID })
      );
    });

    expect(binById(dragged)).toMatchObject({ x: 4, y: 0 });
    expect(binById(target)).toMatchObject({ x: 0, y: 0 });
  });
});
