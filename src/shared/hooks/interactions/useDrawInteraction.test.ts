import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useDrawInteraction } from '@/shared/hooks/interactions/useDrawInteraction';
import { useLayoutStore } from '@/core/store/layout';
import { useSelectionStore } from '@/core/store/selection';
import { useInteractionStore } from '@/core/store/interaction';
import { useHalfGridModeStore, useSharedPreviewStore } from '@/core/store';
import { useBinExampleGalleryStore } from '@/core/store/binExampleGallery';
import { resetAllStores } from '@/test/testUtils';
import { ok } from '@/core/result';
import { designId, gridUnits, layoutId } from '@/core/types';
import { registerSlantRowDesigner } from '@/shared/utils/slantRowDesign';
import { mlTracking } from '@/shared/analytics/useMLTracking';
import { trackPaintMode } from '@/shared/analytics/posthog';
import type { Coord, SlantConfig } from '@/core/types';
import type { RefObject } from 'react';
import type {
  InteractionContext,
  PaintSize,
  PointerCaptureHandle,
} from '@/shared/hooks/interactions/types';

const coord = (x: number, y: number): Coord => ({ x: gridUnits(x), y: gridUnits(y) });

// Mock analytics to avoid side effects
vi.mock('@/shared/analytics/useMLTracking', () => ({
  mlTracking: {
    trackPlacement: vi.fn(),
    trackBulk: vi.fn(),
    trackRejection: vi.fn(),
    recordCreation: vi.fn(),
    trackBinCreation: vi.fn(),
    trackBulkCreation: vi.fn(),
  },
}));
vi.mock('@/shared/analytics/posthog', () => ({
  trackEvent: vi.fn(),
  trackBinCreated: vi.fn(),
  trackPaintMode: vi.fn(),
}));

describe('useDrawInteraction', () => {
  const mockSetInteraction = vi.fn();
  const mockSetSelectedBin = vi.fn();
  const mockSetSelectedBins = vi.fn();
  const mockAddBin = vi.fn();
  const mockExecute = vi.fn((fn: () => void) => fn());
  const mockActivePointerIdRef: RefObject<number | null> = { current: null };
  const mockCapturedPointerRef: RefObject<PointerCaptureHandle | null> = { current: null };
  const mockCtrlKeyRef: RefObject<boolean> = { current: false };
  const mockGridRef: RefObject<HTMLDivElement | null> = { current: null };

  const createContext = (paintSize?: PaintSize, paintSlant?: SlantConfig): InteractionContext => {
    const { layout } = useLayoutStore.getState();
    const { activeLayerId, activeCategoryId } = useSelectionStore.getState();

    return {
      getGridCoords: vi.fn(() => null),
      clampCoords: vi.fn((c: Coord) => c),
      isInBounds: vi.fn(() => true),
      gridRef: mockGridRef,
      layout,
      activeLayerId,
      activeCategoryId,
      paintSize: paintSize ?? null,
      paintSlant: paintSlant ?? null,
      selectedBinIds: [],
      setInteraction: mockSetInteraction,
      setDropTarget: vi.fn(),
      setSelectedBin: mockSetSelectedBin,
      setSelectedBins: mockSetSelectedBins,
      addBin: mockAddBin,
      updateBin: vi.fn(),
      deleteBin: vi.fn(),
      execute: mockExecute,
      activePointerIdRef: mockActivePointerIdRef,
      capturedPointerRef: mockCapturedPointerRef,
      ctrlKeyRef: mockCtrlKeyRef,
    };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    resetAllStores();
    const { layout } = useLayoutStore.getState();
    useSelectionStore.setState({
      activeLayerId: layout.layers[0].id,
      activeCategoryId: layout.categories[0].id,
    });
    useInteractionStore.setState({ paintSize: null, interaction: null });
  });

  describe('single-click placement in paint mode', () => {
    it('places a single bin when clicking without dragging', () => {
      const paintSize = { width: 2, depth: 3 };
      mockAddBin.mockReturnValue(ok('new-bin-id'));

      // Set up paint interaction where start === current (single click)
      useInteractionStore.setState({
        interaction: {
          type: 'paint',
          paintSize,
          start: coord(2, 2),
          current: coord(2, 2),
        },
      });

      const { result } = renderHook(() => useDrawInteraction(createContext(paintSize)));

      act(() => {
        result.current.handleUp();
      });

      expect(mockAddBin).toHaveBeenCalledTimes(1);
      const binData = mockAddBin.mock.calls[0][0];
      expect(binData.width).toBe(2);
      expect(binData.depth).toBe(3);
      expect(mockSetSelectedBin).toHaveBeenCalledWith('new-bin-id');
    });

    it('centers the bin on the clicked position', () => {
      const paintSize = { width: 3, depth: 3 };
      mockAddBin.mockReturnValue(ok('new-bin-id'));

      // Click at position (5, 5) on a 10x8 grid
      useInteractionStore.setState({
        interaction: {
          type: 'paint',
          paintSize,
          start: coord(5, 5),
          current: coord(5, 5),
        },
      });

      const { result } = renderHook(() => useDrawInteraction(createContext(paintSize)));

      act(() => {
        result.current.handleUp();
      });

      expect(mockAddBin).toHaveBeenCalledTimes(1);
      const binData = mockAddBin.mock.calls[0][0];
      // 3x3 bin centered on (5,5): x = floor(5 - (3-1)/2) = floor(4) = 4, y = floor(5 - (3-1)/2) = 4
      expect(binData.x).toBe(4);
      expect(binData.y).toBe(4);
    });

    it('clamps bin position to drawer bounds when clicking near edge', () => {
      const paintSize = { width: 3, depth: 3 };
      mockAddBin.mockReturnValue(ok('new-bin-id'));

      // Click at position (9, 7) on a 10x8 grid — bin would extend past edge
      useInteractionStore.setState({
        interaction: {
          type: 'paint',
          paintSize,
          start: coord(9, 7),
          current: coord(9, 7),
        },
      });

      const { result } = renderHook(() => useDrawInteraction(createContext(paintSize)));

      act(() => {
        result.current.handleUp();
      });

      expect(mockAddBin).toHaveBeenCalledTimes(1);
      const binData = mockAddBin.mock.calls[0][0];
      // Clamped: x = min(centered, drawer.width - 3) = min(8, 7) = 7
      // Clamped: y = min(centered, drawer.depth - 3) = min(6, 5) = 5
      expect(binData.x).toBe(7);
      expect(binData.y).toBe(5);
    });

    it('clamps bin position to zero when clicking near origin', () => {
      const paintSize = { width: 4, depth: 4 };
      mockAddBin.mockReturnValue(ok('new-bin-id'));

      // Click at (0, 0) — centering would go negative
      useInteractionStore.setState({
        interaction: {
          type: 'paint',
          paintSize,
          start: coord(0, 0),
          current: coord(0, 0),
        },
      });

      const { result } = renderHook(() => useDrawInteraction(createContext(paintSize)));

      act(() => {
        result.current.handleUp();
      });

      expect(mockAddBin).toHaveBeenCalledTimes(1);
      const binData = mockAddBin.mock.calls[0][0];
      // Centered: floor(0 - (4-1)/2) = floor(-1.5) = -2, clamped to 0
      expect(binData.x).toBe(0);
      expect(binData.y).toBe(0);
    });

    it('places 1x1 bin exactly at clicked position', () => {
      const paintSize = { width: 1, depth: 1 };
      mockAddBin.mockReturnValue(ok('new-bin-id'));

      useInteractionStore.setState({
        interaction: {
          type: 'paint',
          paintSize,
          start: coord(3, 4),
          current: coord(3, 4),
        },
      });

      const { result } = renderHook(() => useDrawInteraction(createContext(paintSize)));

      act(() => {
        result.current.handleUp();
      });

      expect(mockAddBin).toHaveBeenCalledTimes(1);
      const binData = mockAddBin.mock.calls[0][0];
      // 1x1 centered on (3,4): x = floor(3 - 0/2) = 3, y = floor(4 - 0/2) = 4
      expect(binData.x).toBe(3);
      expect(binData.y).toBe(4);
    });

    it('supports half-bin mode with snapping', () => {
      useHalfGridModeStore.setState({ halfGridMode: true });
      const paintSize = { width: 1.5, depth: 1 };
      mockAddBin.mockReturnValue(ok('new-bin-id'));

      useInteractionStore.setState({
        interaction: {
          type: 'paint',
          paintSize,
          start: coord(3, 3),
          current: coord(3, 3),
        },
      });

      const { result } = renderHook(() => useDrawInteraction(createContext(paintSize)));

      act(() => {
        result.current.handleUp();
      });

      expect(mockAddBin).toHaveBeenCalledTimes(1);
      const binData = mockAddBin.mock.calls[0][0];
      // Half-bin: minSize = 0.5, centered: snapToHalf(3 - (1.5 - 0.5)/2) = snapToHalf(2.5) = 2.5
      expect(binData.x).toBe(2.5);
      expect(binData.width).toBe(1.5);
    });

    it('does not place bin when addBin fails (collision)', () => {
      const paintSize = { width: 2, depth: 2 };
      mockAddBin.mockReturnValue({ ok: false, error: { type: 'collision' } });

      useInteractionStore.setState({
        interaction: {
          type: 'paint',
          paintSize,
          start: coord(3, 3),
          current: coord(3, 3),
        },
      });

      const { result } = renderHook(() => useDrawInteraction(createContext(paintSize)));

      act(() => {
        result.current.handleUp();
      });

      expect(mockAddBin).toHaveBeenCalledTimes(1);
      expect(mockSetSelectedBin).not.toHaveBeenCalled();
    });
  });

  describe('slanted rows', () => {
    const slant = { angleDeg: 45, side: 'back' as const };

    afterEach(() => registerSlantRowDesigner(null));

    it('starts a paint drag carrying the slant', () => {
      const paintSize = { width: 2, depth: 1 };
      const { result } = renderHook(() => useDrawInteraction(createContext(paintSize, slant)));
      act(() => result.current.start(coord(1, 0)));
      expect(mockSetInteraction).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'paint', slant })
      );
    });

    it('fills the drag with rows linked to one design, the lead carrying the support', async () => {
      const paintSize = { width: 2, depth: 1 };
      registerSlantRowDesigner(async () => designId('row-design'));
      mockAddBin.mockReturnValue(ok('new-bin-id'));
      useInteractionStore.setState({
        interaction: { type: 'paint', paintSize, start: coord(1, 0), current: coord(2, 7), slant },
      });
      const { result } = renderHook(() => useDrawInteraction(createContext(paintSize, slant)));
      act(() => result.current.handleUp());

      await waitFor(() => expect(mockSetSelectedBins).toHaveBeenCalled());
      const placed = mockAddBin.mock.calls.map(([bin]) => bin);
      expect(placed.every((bin) => bin.linkedDesignId === 'row-design')).toBe(true);
      expect(placed.filter((bin) => bin.slant?.endSupport)).toHaveLength(1);
      expect(mlTracking.trackBulkCreation).toHaveBeenCalledWith(expect.any(Array), 'paint');
      expect(trackPaintMode).toHaveBeenCalledWith('exited', placed.length);
    });

    const paintWhileSaving = async (meanwhile: () => void): Promise<void> => {
      const paintSize = { width: 2, depth: 1 };
      let finishSave: (id: ReturnType<typeof designId>) => void = () => undefined;
      registerSlantRowDesigner(
        () =>
          new Promise((resolve) => {
            finishSave = resolve;
          })
      );
      mockAddBin.mockReturnValue(ok('new-bin-id'));
      useInteractionStore.setState({
        interaction: { type: 'paint', paintSize, start: coord(1, 0), current: coord(2, 7), slant },
      });
      const { result } = renderHook(() => useDrawInteraction(createContext(paintSize, slant)));
      act(() => result.current.handleUp());

      meanwhile();
      await act(async () => {
        finishSave(designId('row-design'));
        await Promise.resolve();
      });
    };

    it.each([
      [
        'the editor opens another layout',
        () => useLayoutStore.setState({ activeLayoutId: layoutId('preview') }),
      ],
      [
        'the category is deleted',
        () => {
          const { layout } = useLayoutStore.getState();
          useLayoutStore.setState({
            layout: { ...layout, categories: layout.categories.slice(1) },
          });
        },
      ],
    ])('places nothing when %s while the design saves', async (_what, meanwhile) => {
      await paintWhileSaving(meanwhile);
      expect(mockAddBin).not.toHaveBeenCalled();
    });

    // Every shared preview opens under the same editor id, so only the preview
    // itself tells the first apart from the second.
    it('places nothing when another shared preview opens while the design saves', async () => {
      const { layout } = useLayoutStore.getState();
      const { setSharedLayoutPreview } = useSharedPreviewStore.getState();
      setSharedLayoutPreview(layout, 'First');
      await paintWhileSaving(() => setSharedLayoutPreview({ ...layout }, 'Second'));
      expect(mockAddBin).not.toHaveBeenCalled();
    });

    it('places the row when the same shared preview stays open', async () => {
      useSharedPreviewStore.getState().setSharedLayoutPreview(useLayoutStore.getState().layout);
      await paintWhileSaving(() => undefined);
      expect(mockAddBin).toHaveBeenCalled();
    });
  });

  it('a draw creates a bin and opens no gallery', () => {
    mockAddBin.mockReturnValue(ok('new-bin-id'));
    useInteractionStore.setState({
      interaction: { type: 'draw', start: coord(0, 0), current: coord(1, 1) },
    });

    const { result } = renderHook(() => useDrawInteraction(createContext()));

    act(() => {
      result.current.handleUp();
    });

    expect(mockAddBin).toHaveBeenCalledTimes(1);
    expect(useBinExampleGalleryStore.getState().isOpen).toBe(false);
  });

  describe('armed new design draw', () => {
    it('adds one bin, records its id and disarms', () => {
      mockAddBin.mockReturnValue(ok('drawn-bin'));
      useInteractionStore.getState().armNewDesignDraw();
      useInteractionStore.setState({
        interaction: { type: 'draw', start: coord(1, 1), current: coord(2, 3) },
      });

      const { result } = renderHook(() => useDrawInteraction(createContext()));

      act(() => {
        result.current.handleUp();
      });

      expect(mockAddBin).toHaveBeenCalledTimes(1);
      expect(mockAddBin.mock.calls[0][0]).toMatchObject({ x: 1, y: 1, width: 2, depth: 3 });
      expect(mockExecute).toHaveBeenCalledTimes(1);
      expect(useInteractionStore.getState().newDesignDraw).toBe(false);
      expect(useInteractionStore.getState().newDesignBinId).toBe('drawn-bin');
    });

    it('stays armed when the draw adds no bin', () => {
      mockAddBin.mockReturnValue({ ok: false, error: { type: 'collision' } });
      useInteractionStore.getState().armNewDesignDraw();
      useInteractionStore.setState({
        interaction: { type: 'draw', start: coord(1, 1), current: coord(1, 1) },
      });

      const { result } = renderHook(() => useDrawInteraction(createContext()));

      act(() => {
        result.current.handleUp();
      });

      expect(useInteractionStore.getState().newDesignDraw).toBe(true);
      expect(useInteractionStore.getState().newDesignBinId).toBeNull();
    });

    it('records nothing when the draw is not armed', () => {
      mockAddBin.mockReturnValue(ok('plain-bin'));
      useInteractionStore.setState({
        interaction: { type: 'draw', start: coord(1, 1), current: coord(1, 1) },
      });

      const { result } = renderHook(() => useDrawInteraction(createContext()));

      act(() => {
        result.current.handleUp();
      });

      expect(useInteractionStore.getState().newDesignBinId).toBeNull();
    });
  });

  describe('drag-area paint mode (existing behavior)', () => {
    it('uses area fill when start differs from current', () => {
      const paintSize = { width: 2, depth: 2 };
      mockAddBin.mockReturnValue(ok('new-bin-id'));

      // Drag from (0,0) to (3,3) — selects an area, NOT a single click
      useInteractionStore.setState({
        interaction: {
          type: 'paint',
          paintSize,
          start: coord(0, 0),
          current: coord(3, 3),
        },
      });

      const { result } = renderHook(() => useDrawInteraction(createContext(paintSize)));

      act(() => {
        result.current.handleUp();
      });

      // Area is 4x4, fits 2x2 bins → 4 bins (2 across × 2 down)
      expect(mockAddBin).toHaveBeenCalledTimes(4);
    });
  });
});
