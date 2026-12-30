import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useGridResize } from '@/features/grid-editor/hooks/useGridResize';
import { useInteractionStore } from '@/core/store/interaction';
import { useLayoutStore } from '@/core/store/layout';
import { useSettingsStore } from '@/core/store/settings';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { createDefaultLayout, STAGING_ID } from '@/core/constants';
import { resetAllStores, createTestBin, getBinId } from '@/test/testUtils';
import { binId, gridUnits, heightUnits, layoutId, mm } from '@/core/types';
import type { Layout } from '@/core/types';
import { layoutCommands } from '@/test/layoutCommands';

describe('useGridResize', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetAllStores();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('initial state', () => {
    it('returns null resizeDirection when not resizing', () => {
      const { result } = renderHook(() => useGridResize({ cellSize: 32, gap: 2 }));

      expect(result.current.resizeDirection).toBeNull();
    });

    it('returns null pendingResize when no resize pending', () => {
      const { result } = renderHook(() => useGridResize({ cellSize: 32, gap: 2 }));

      expect(result.current.pendingResize).toBeNull();
    });
  });

  describe('pulse animation for first-use hint', () => {
    it('starts pulsing resize handles on first load', () => {
      const { result } = renderHook(() => useGridResize({ cellSize: 32, gap: 2 }));

      // Initially false
      expect(result.current.shouldPulseResizeHandles).toBe(false);

      // After timeout, should be true
      act(() => {
        vi.advanceTimersByTime(1);
      });

      expect(result.current.shouldPulseResizeHandles).toBe(true);
    });

    it('stops pulsing after 3 seconds', () => {
      const { result } = renderHook(() => useGridResize({ cellSize: 32, gap: 2 }));

      // Start pulsing
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(result.current.shouldPulseResizeHandles).toBe(true);

      // Wait 3 seconds
      act(() => {
        vi.advanceTimersByTime(3000);
      });

      expect(result.current.shouldPulseResizeHandles).toBe(false);
    });

    it('does not pulse if hint was already dismissed', () => {
      useSettingsStore.setState((state) => ({
        settings: { ...state.settings, dismissedHints: ['grid-resize'] },
      }));

      const { result } = renderHook(() => useGridResize({ cellSize: 32, gap: 2 }));

      act(() => {
        vi.advanceTimersByTime(1);
      });

      expect(result.current.shouldPulseResizeHandles).toBe(false);
    });

    it('marks hint as dismissed in settings after first load', () => {
      renderHook(() => useGridResize({ cellSize: 32, gap: 2 }));

      const { dismissedHints } = useSettingsStore.getState().settings;
      expect(dismissedHints).toContain('grid-resize');
    });
  });

  describe('handleResizeStart', () => {
    it('sets resizeDirection to width', () => {
      const { result } = renderHook(() => useGridResize({ cellSize: 32, gap: 2 }));

      const mockEvent = {
        preventDefault: vi.fn(),
        clientX: 100,
        clientY: 100,
        pointerId: 1,
        target: { setPointerCapture: vi.fn() },
      } as unknown as React.PointerEvent;

      act(() => {
        result.current.handleResizeStart('width', mockEvent);
      });

      expect(result.current.resizeDirection).toBe('width');
      expect(mockEvent.preventDefault).toHaveBeenCalled();
    });

    it('sets resizeDirection to depth', () => {
      const { result } = renderHook(() => useGridResize({ cellSize: 32, gap: 2 }));

      const mockEvent = {
        preventDefault: vi.fn(),
        clientX: 100,
        clientY: 100,
        pointerId: 1,
        target: { setPointerCapture: vi.fn() },
      } as unknown as React.PointerEvent;

      act(() => {
        result.current.handleResizeStart('depth', mockEvent);
      });

      expect(result.current.resizeDirection).toBe('depth');
    });

    it('sets resizeDirection to both', () => {
      const { result } = renderHook(() => useGridResize({ cellSize: 32, gap: 2 }));

      const mockEvent = {
        preventDefault: vi.fn(),
        clientX: 100,
        clientY: 100,
        pointerId: 1,
        target: { setPointerCapture: vi.fn() },
      } as unknown as React.PointerEvent;

      act(() => {
        result.current.handleResizeStart('both', mockEvent);
      });

      expect(result.current.resizeDirection).toBe('both');
    });
  });

  describe('pointer move during resize', () => {
    it('updates drawer width on horizontal drag', () => {
      const cellSize = 32;
      const gap = 2;
      const cellStep = cellSize + gap; // 34

      const { result } = renderHook(() => useGridResize({ cellSize, gap }));

      const initialWidth = useLayoutStore.getState().layout.drawer.width;

      // Start resize
      act(() => {
        result.current.handleResizeStart('width', {
          preventDefault: vi.fn(),
          clientX: 0,
          clientY: 0,
          pointerId: 1,
          target: { setPointerCapture: vi.fn() },
        } as unknown as React.PointerEvent);
      });

      // Simulate pointer move (2 cells to the right)
      act(() => {
        const moveEvent = new PointerEvent('pointermove', {
          clientX: cellStep * 2,
          clientY: 0,
        });
        document.dispatchEvent(moveEvent);
      });

      const newWidth = useInteractionStore.getState().drawerSizePreview?.width;
      expect(newWidth).toBe(initialWidth + 2);
    });

    it('updates drawer depth on vertical drag', () => {
      const cellSize = 32;
      const gap = 2;
      const cellStep = cellSize + gap;

      const { result } = renderHook(() => useGridResize({ cellSize, gap }));

      const initialDepth = useLayoutStore.getState().layout.drawer.depth;

      // Start resize
      act(() => {
        result.current.handleResizeStart('depth', {
          preventDefault: vi.fn(),
          clientX: 0,
          clientY: 0,
          pointerId: 1,
          target: { setPointerCapture: vi.fn() },
        } as unknown as React.PointerEvent);
      });

      // Simulate pointer move (3 cells down)
      act(() => {
        const moveEvent = new PointerEvent('pointermove', {
          clientX: 0,
          clientY: cellStep * 3,
        });
        document.dispatchEvent(moveEvent);
      });

      const newDepth = useInteractionStore.getState().drawerSizePreview?.depth;
      expect(newDepth).toBe(initialDepth + 3);
    });

    it('updates both dimensions when direction is both', () => {
      const cellSize = 32;
      const gap = 2;
      const cellStep = cellSize + gap;

      const { result } = renderHook(() => useGridResize({ cellSize, gap }));

      const drawer = useLayoutStore.getState().layout.drawer;
      const initialWidth = drawer.width;
      const initialDepth = drawer.depth;

      // Start resize
      act(() => {
        result.current.handleResizeStart('both', {
          preventDefault: vi.fn(),
          clientX: 0,
          clientY: 0,
          pointerId: 1,
          target: { setPointerCapture: vi.fn() },
        } as unknown as React.PointerEvent);
      });

      // Simulate diagonal pointer move
      act(() => {
        const moveEvent = new PointerEvent('pointermove', {
          clientX: cellStep * 2,
          clientY: cellStep * 3,
        });
        document.dispatchEvent(moveEvent);
      });

      expect(useInteractionStore.getState().drawerSizePreview).toEqual({
        width: initialWidth + 2,
        depth: initialDepth + 3,
      });
    });

    it('clamps width to minimum 1', () => {
      const cellSize = 32;
      const gap = 2;
      const cellStep = cellSize + gap;

      const { result } = renderHook(() => useGridResize({ cellSize, gap }));

      // Start resize
      act(() => {
        result.current.handleResizeStart('width', {
          preventDefault: vi.fn(),
          clientX: 0,
          clientY: 0,
          pointerId: 1,
          target: { setPointerCapture: vi.fn() },
        } as unknown as React.PointerEvent);
      });

      // Simulate large negative move
      act(() => {
        const moveEvent = new PointerEvent('pointermove', {
          clientX: -cellStep * 100,
          clientY: 0,
        });
        document.dispatchEvent(moveEvent);
      });

      const newWidth = useInteractionStore.getState().drawerSizePreview?.width;
      expect(newWidth).toBe(1);
    });

    it('clamps width to maximum 50', () => {
      const cellSize = 32;
      const gap = 2;
      const cellStep = cellSize + gap;

      const { result } = renderHook(() => useGridResize({ cellSize, gap }));

      // Start resize
      act(() => {
        result.current.handleResizeStart('width', {
          preventDefault: vi.fn(),
          clientX: 0,
          clientY: 0,
          pointerId: 1,
          target: { setPointerCapture: vi.fn() },
        } as unknown as React.PointerEvent);
      });

      // Simulate large positive move
      act(() => {
        const moveEvent = new PointerEvent('pointermove', {
          clientX: cellStep * 100,
          clientY: 0,
        });
        document.dispatchEvent(moveEvent);
      });

      const newWidth = useInteractionStore.getState().drawerSizePreview?.width;
      expect(newWidth).toBe(50);
    });
  });

  describe('pointer up completes resize', () => {
    it('clears resize direction on pointer up', () => {
      const { result } = renderHook(() => useGridResize({ cellSize: 32, gap: 2 }));

      // Start resize
      act(() => {
        result.current.handleResizeStart('width', {
          preventDefault: vi.fn(),
          clientX: 0,
          clientY: 0,
          pointerId: 1,
          target: { setPointerCapture: vi.fn() },
        } as unknown as React.PointerEvent);
      });

      expect(result.current.resizeDirection).toBe('width');

      // Pointer up
      act(() => {
        const upEvent = new PointerEvent('pointerup');
        document.dispatchEvent(upEvent);
      });

      expect(result.current.resizeDirection).toBeNull();
    });
  });

  describe('clipped bins detection', () => {
    it('does not show pending resize when no bins clipped', () => {
      const cellSize = 32;
      const gap = 2;
      const cellStep = cellSize + gap;

      const { result } = renderHook(() => useGridResize({ cellSize, gap }));

      // Start resize with no bins
      act(() => {
        result.current.handleResizeStart('width', {
          preventDefault: vi.fn(),
          clientX: 0,
          clientY: 0,
          pointerId: 1,
          target: { setPointerCapture: vi.fn() },
        } as unknown as React.PointerEvent);
      });

      // Increase size (no clipping possible)
      act(() => {
        const moveEvent = new PointerEvent('pointermove', {
          clientX: cellStep * 2,
          clientY: 0,
        });
        document.dispatchEvent(moveEvent);
      });

      // Complete resize
      act(() => {
        const upEvent = new PointerEvent('pointerup');
        document.dispatchEvent(upEvent);
      });

      // No pending resize needed
      expect(result.current.pendingResize).toBeNull();
    });

    it('ignores bins in staging when calculating clipped bins', () => {
      const { layout } = useLayoutStore.getState();
      const { addBin } = layoutCommands;
      const categoryId = layout.categories[0].id;

      // Add bin to staging (not affected by grid resize)
      getBinId(
        addBin({
          layerId: STAGING_ID,
          x: gridUnits(100), // Out of bounds but in staging
          y: gridUnits(100),
          width: gridUnits(2),
          depth: gridUnits(2),
          height: heightUnits(3),
          category: categoryId,
          label: 'Staged bin',
          notes: '',
        })
      );

      const cellSize = 32;
      const gap = 2;
      const cellStep = cellSize + gap;

      const { result } = renderHook(() => useGridResize({ cellSize, gap }));

      // Reduce grid size
      act(() => {
        result.current.handleResizeStart('width', {
          preventDefault: vi.fn(),
          clientX: 0,
          clientY: 0,
          pointerId: 1,
          target: { setPointerCapture: vi.fn() },
        } as unknown as React.PointerEvent);
      });

      act(() => {
        const moveEvent = new PointerEvent('pointermove', {
          clientX: -cellStep * 5,
          clientY: 0,
        });
        document.dispatchEvent(moveEvent);
      });

      act(() => {
        const upEvent = new PointerEvent('pointerup');
        document.dispatchEvent(upEvent);
      });

      // Should not have pending resize (staging bins ignored)
      expect(result.current.pendingResize).toBeNull();
    });
  });

  describe('a drag that leaves a bin outside the drawer', () => {
    const CELL_STEP = 34;

    function setup() {
      const { layout } = useLayoutStore.getState();
      const layerId = layout.layers[0].id;
      const { width } = layout.drawer;
      const bin = createTestBin({
        layerId,
        x: gridUnits(width - 1),
        y: gridUnits(0),
        width: gridUnits(1),
        depth: gridUnits(1),
      });
      useLayoutStore.setState({ layout: { ...layout, bins: [bin] } });
      const { result, unmount } = renderHook(() => useGridResize({ cellSize: 32, gap: 2 }));
      return { result, unmount, layerId, width };
    }

    const release = () => act(() => void document.dispatchEvent(new PointerEvent('pointerup')));

    function dragWidth(result: ReturnType<typeof setup>['result'], ...cells: number[]) {
      moveWidth(result, ...cells);
      release();
    }

    function moveWidth(result: ReturnType<typeof setup>['result'], ...cells: number[]) {
      act(() => {
        result.current.handleResizeStart('width', {
          preventDefault: vi.fn(),
          clientX: 0,
          clientY: 0,
          pointerId: 1,
          target: { setPointerCapture: vi.fn() },
        } as unknown as React.PointerEvent);
      });
      for (const cell of cells) {
        act(() => {
          document.dispatchEvent(new PointerEvent('pointermove', { clientX: cell * CELL_STEP }));
        });
      }
    }

    const binLayer = () => useLayoutStore.getState().layout.bins[0].layerId;
    const drawerWidth = () => useLayoutStore.getState().layout.drawer.width;

    it('leaves the layout alone until the release, so autosave has no frame to save', () => {
      const { result, width } = setup();
      const { layout } = useLayoutStore.getState();

      moveWidth(result, -2);
      expect(useInteractionStore.getState().drawerSizePreview?.width).toBe(width - 2);
      expect(useLayoutStore.getState().layout).toBe(layout);

      release();
      expect(useInteractionStore.getState().drawerSizePreview).toBeNull();
    });

    it('fills the gap to the walls of a measured drawer, in the same undo step', () => {
      const { result, width } = setup();
      const { layout } = useLayoutStore.getState();
      const measuredMm = { width: (width + 1) * 42 + 10, depth: layout.drawer.depth * 42 + 9 };
      useLayoutStore.setState({ layout: { ...layout, drawer: { ...layout.drawer, measuredMm } } });

      dragWidth(result, 1);
      expect(drawerWidth()).toBe(width + 1);
      expect(useLayoutStore.getState().layout.baseplateParams).toMatchObject({
        paddingLeft: 5,
        paddingRight: 5,
        paddingFront: 4.5,
        paddingBack: 4.5,
      });

      act(() => {
        useHistoryStore.getState().undo();
      });
      expect(drawerWidth()).toBe(width);
      expect(useLayoutStore.getState().layout.baseplateParams?.paddingLeft ?? 0).toBe(0);
    });

    it('follows the pointer back to the start size after the cell size changes mid-drag', () => {
      const { width } = useLayoutStore.getState().layout.drawer;
      const { result, rerender } = renderHook(
        ({ cellSize }) => useGridResize({ cellSize, gap: 2 }),
        { initialProps: { cellSize: 32 } }
      );
      moveWidth(result, -2);
      rerender({ cellSize: 34 });
      act(() => void document.dispatchEvent(new PointerEvent('pointermove', { clientX: 0 })));

      expect(useInteractionStore.getState().drawerSizePreview?.width).toBe(width);
    });

    it('drops the drag when the browser cancels the pointer', () => {
      const { result } = setup();
      const before = useLayoutStore.getState().layout;
      moveWidth(result, -1);
      act(() => void document.dispatchEvent(new PointerEvent('pointercancel')));

      expect(useInteractionStore.getState().drawerSizePreview).toBeNull();
      expect(result.current.resizeDirection).toBeNull();
      expect(result.current.pendingResize).toBeNull();
      expect(useLayoutStore.getState().layout).toBe(before);
    });

    it('clears the previewed size when the grid unmounts mid-drag', () => {
      const { result, unmount } = setup();
      moveWidth(result, -2);

      unmount();

      expect(useInteractionStore.getState().drawerSizePreview).toBeNull();
    });

    it('does not ask about a bin that the command keeps, when the size reaches the outline', () => {
      const { result, layerId } = setup();
      const { layout } = useLayoutStore.getState();
      useLayoutStore.setState({
        layout: {
          ...layout,
          drawer: {
            ...layout.drawer,
            width: gridUnits(6),
            depth: gridUnits(4),
            gridShiftX: mm(10),
            outline: {
              vertices: [
                { x: 0, y: 0 },
                { x: 168, y: 0 },
                { x: 168, y: 168 },
                { x: 0, y: 168 },
              ],
            },
          },
          bins: [{ ...layout.bins[0], x: gridUnits(3) }],
        },
      });

      dragWidth(result, -2);

      expect(result.current.pendingResize).toBeNull();
      expect(drawerWidth()).toBe(4);
      expect(binLayer()).toBe(layerId);
    });

    /** A change that a collaborator sends, which replaces the layout. */
    function remoteChange(change: (layout: Layout) => Layout): void {
      act(() => useLayoutStore.setState(({ layout }) => ({ layout: change(layout) })));
    }

    it('keeps the depth that a collaborator sets during a width drag', () => {
      const { result, width } = setup();
      moveWidth(result, 1);
      remoteChange((layout) => ({
        ...layout,
        drawer: { ...layout.drawer, depth: gridUnits(layout.drawer.depth + 3) },
      }));
      const { depth } = useLayoutStore.getState().layout.drawer;
      release();

      expect(useLayoutStore.getState().layout.drawer).toMatchObject({ width: width + 1, depth });
    });

    it('asks again when another bin no longer fits by the time the reader confirms', () => {
      const { result, width } = setup();
      dragWidth(result, -2);
      remoteChange((layout) => ({
        ...layout,
        bins: [...layout.bins, { ...layout.bins[0], id: binId('remote'), y: gridUnits(3) }],
      }));

      act(() => result.current.confirmResize());
      expect(result.current.pendingResize?.clippedBinIds).toHaveLength(2);
      expect(drawerWidth()).toBe(width);

      act(() => result.current.confirmResize());
      expect(result.current.pendingResize).toBeNull();
      expect(drawerWidth()).toBe(width - 2);
    });

    it('keeps the new question when the dialog closes itself after the confirm', () => {
      const { result } = setup();
      dragWidth(result, -2);
      remoteChange((layout) => ({
        ...layout,
        bins: [...layout.bins, { ...layout.bins[0], id: binId('remote'), y: gridUnits(3) }],
      }));

      const { confirmResize, cancelResize } = result.current;
      act(() => {
        confirmResize();
        cancelResize();
      });

      expect(result.current.pendingResize?.clippedBinIds).toHaveLength(2);
    });

    const openOtherLayout = () =>
      act(() =>
        useLayoutStore.setState({
          layout: createDefaultLayout(),
          activeLayoutId: layoutId('other'),
        })
      );

    it('drops the question when another layout opens behind the dialog', () => {
      const { result, width } = setup();
      dragWidth(result, -2);

      openOtherLayout();
      expect(result.current.pendingResize).toBeNull();

      act(() => result.current.confirmResize());
      expect(drawerWidth()).toBe(width);
    });

    it('drops the drag when another layout opens under it', () => {
      const { result, width } = setup();
      moveWidth(result, 1);

      openOtherLayout();
      expect(useInteractionStore.getState().drawerSizePreview).toBeNull();

      release();
      expect(drawerWidth()).toBe(width);
    });

    it('commits the size asked for when the outline that held it is gone by the release', () => {
      const { result } = setup();
      const outline = {
        vertices: [
          { x: 0, y: 0 },
          { x: 210, y: 0 },
          { x: 210, y: 84 },
          { x: 0, y: 168 },
        ],
      };
      useLayoutStore.setState(({ layout }) => ({
        layout: {
          ...layout,
          drawer: { ...layout.drawer, width: gridUnits(6), depth: gridUnits(4), outline },
          bins: [],
        },
      }));
      moveWidth(result, -3);
      expect(useInteractionStore.getState().drawerSizePreview?.width).toBe(5);

      remoteChange((layout) => ({ ...layout, drawer: { ...layout.drawer, outline: undefined } }));
      release();

      expect(drawerWidth()).toBe(3);
    });

    it('commits the size when the cell size changes between the last move and the release', () => {
      const { width } = useLayoutStore.getState().layout.drawer;
      const { result, rerender } = renderHook(
        ({ cellSize }) => useGridResize({ cellSize, gap: 2 }),
        { initialProps: { cellSize: 32 } }
      );
      moveWidth(result, 2);
      rerender({ cellSize: 34 });
      release();

      expect(drawerWidth()).toBe(width + 2);
    });

    it('asks first, with the drawer and the bin as they were', () => {
      const { result, layerId, width } = setup();

      dragWidth(result, -2);

      expect(result.current.pendingResize).toMatchObject({ size: { width: width - 2 } });
      expect(result.current.pendingResize?.clippedBinIds).toHaveLength(1);
      expect(drawerWidth()).toBe(width);
      expect(binLayer()).toBe(layerId);
      expect(useHistoryStore.getState().past).toHaveLength(0);
    });

    it('moves the bin to the stash on confirm, and one undo reverts all of it', () => {
      const { result, layerId, width } = setup();
      dragWidth(result, -2);

      act(() => result.current.confirmResize());
      expect(drawerWidth()).toBe(width - 2);
      expect(binLayer()).toBe(STAGING_ID);
      expect(useHistoryStore.getState().past).toHaveLength(1);

      act(() => useHistoryStore.getState().undo());
      expect(drawerWidth()).toBe(width);
      expect(binLayer()).toBe(layerId);
    });

    it('changes nothing on cancel', () => {
      const { result, layerId, width } = setup();
      dragWidth(result, -2);

      act(() => result.current.cancelResize());

      expect(result.current.pendingResize).toBeNull();
      expect(drawerWidth()).toBe(width);
      expect(binLayer()).toBe(layerId);
    });

    it('keeps the bin placed when the edge is dragged in and back out', () => {
      const { result, layerId, width } = setup();

      dragWidth(result, -2, 0);

      expect(result.current.pendingResize).toBeNull();
      expect(drawerWidth()).toBe(width);
      expect(binLayer()).toBe(layerId);
      expect(useHistoryStore.getState().past).toHaveLength(0);
    });
  });

  describe('confirmResize', () => {
    it('does nothing when no pending resize', () => {
      const { result } = renderHook(() => useGridResize({ cellSize: 32, gap: 2 }));

      expect(result.current.pendingResize).toBeNull();

      // Confirm should not throw
      act(() => {
        result.current.confirmResize();
      });

      expect(result.current.pendingResize).toBeNull();
    });
  });

  describe('cancelResize', () => {
    it('does nothing when no pending resize', () => {
      const { result } = renderHook(() => useGridResize({ cellSize: 32, gap: 2 }));

      expect(result.current.pendingResize).toBeNull();

      // Cancel should not throw
      act(() => {
        result.current.cancelResize();
      });

      expect(result.current.pendingResize).toBeNull();
    });
  });

  describe('cleanup', () => {
    it('removes event listeners on unmount', () => {
      const { result, unmount } = renderHook(() => useGridResize({ cellSize: 32, gap: 2 }));

      // Start resize
      act(() => {
        result.current.handleResizeStart('width', {
          preventDefault: vi.fn(),
          clientX: 0,
          clientY: 0,
          pointerId: 1,
          target: { setPointerCapture: vi.fn() },
        } as unknown as React.PointerEvent);
      });

      expect(() => unmount()).not.toThrow();
    });

    it('clears timeouts on unmount', () => {
      const { unmount } = renderHook(() => useGridResize({ cellSize: 32, gap: 2 }));

      // Unmount before timers fire
      expect(() => unmount()).not.toThrow();

      // Advance timers - should not cause errors
      act(() => {
        vi.advanceTimersByTime(5000);
      });
    });
  });
});
