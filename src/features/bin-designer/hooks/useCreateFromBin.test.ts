import { describe, it, expect, vi, beforeEach, afterEach, onTestFinished } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { useCreateFromBin } from './useCreateFromBin';
import { useDesignerStore } from '../store/designer';
import { useToastStore } from '@/core/store/toast';
import { useLayoutStore } from '@/core/store/layout';
import { useHalfGridModeStore } from '@/core/store/halfGridMode';
import { setDesignOrigin, useDesignOriginStore } from '@/core/store/designOrigin';
import { STAGING_ID } from '@/core/constants';
import { binId, gridUnits, layoutId, mm } from '@/core/types';
import type { Bin } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import * as DesignerStorage from '../storage/DesignerStorage';
import { clearDefaultParams, saveDefaultParams } from '../storage/defaultParamsStorage';
import { withSyncedWallDraft } from '@/shared/utils/wallDraft';
import { lentMargin } from '@/shared/utils/marginLedger';
import { ok } from '@/core/result';
import { DEFAULT_FOOT_LATTICE } from '../types/base';

// Mock the translation hook
vi.mock('@/i18n', () => ({
  useTranslation: () =>
    vi.fn((key: string, params?: Record<string, string>) => {
      if (params?.name) return `Creating "${params.name}" — save to link to bin`;
      return key;
    }),
}));

describe('useCreateFromBin', () => {
  const originalLocation = window.location;
  let mockReplaceState: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();

    // Reset store to clean state with full initial state
    const initialState = useDesignerStore.getState();
    useDesignerStore.setState({
      ...initialState,
      params: { ...DEFAULT_BIN_PARAMS },
      currentDesignId: null,
      designName: 'Untitled Bin',
      saveStatus: 'idle',
      pendingBinLink: null,
      history: { past: [], future: [] },
      ui: {
        ...initialState.ui,
        exportDialogOpen: false,
        designListOpen: false,
        wireframeMode: false,
        previewCompartments: null,
        previewSelection: null,
        halfGridMode: false,
      },
    });

    // Clear toast store
    useToastStore.setState({ toasts: [] });

    // Mock window.history.replaceState
    mockReplaceState = vi.fn();
    Object.defineProperty(window, 'history', {
      value: { replaceState: mockReplaceState },
      writable: true,
    });
  });

  afterEach(() => {
    // Restore window.location
    Object.defineProperty(window, 'location', {
      value: originalLocation,
      writable: true,
    });
    vi.restoreAllMocks();
  });

  function setUrlParams(params: Record<string, string>) {
    const searchParams = new URLSearchParams(params);
    Object.defineProperty(window, 'location', {
      value: Object.assign({}, originalLocation, {
        href: `http://localhost/designer?${searchParams.toString()}`,
        search: `?${searchParams.toString()}`,
        pathname: '/designer',
      }),
      writable: true,
    });
  }

  it('should initialize designer from URL params when createFrom=bin', async () => {
    setUrlParams({
      createFrom: 'bin',
      linkBin: 'bin-123',
      name: 'Test Bin',
      width: '2',
      depth: '3',
      height: '4',
    });

    const { designSession } = useDesignerStore.getState();
    renderHook(() => useCreateFromBin());

    await waitFor(() => {
      const state = useDesignerStore.getState();
      expect(state.designSession, 'a design of its own').toBe(designSession + 1);
      expect(state.params.width).toBe(2);
      expect(state.params.depth).toBe(3);
      expect(state.params.height).toBe(4);
      expect(state.designName).toBe('Test Bin');
      expect(state.pendingBinLink).toBe('bin-123');
    });
  });

  it('should clean URL params after processing', async () => {
    setUrlParams({
      createFrom: 'bin',
      linkBin: 'bin-123',
      name: 'Test Bin',
      width: '2',
      depth: '3',
      height: '4',
    });

    renderHook(() => useCreateFromBin());

    await waitFor(() => {
      expect(mockReplaceState).toHaveBeenCalled();
    });

    // Verify URL was cleaned (all createFrom params removed)
    const [, , url] = mockReplaceState.mock.calls[0];
    expect(url).toBe('/designer');
  });

  it('should show info toast when initializing from bin', async () => {
    setUrlParams({
      createFrom: 'bin',
      linkBin: 'bin-123',
      name: 'Test Bin',
      width: '2',
      depth: '3',
      height: '4',
    });

    renderHook(() => useCreateFromBin());

    await waitFor(() => {
      const toasts = useToastStore.getState().toasts;
      expect(toasts.length).toBeGreaterThan(0);
      expect(toasts[0].type).toBe('error');
    });
  });

  it('should enable half-bin mode when dimensions have fractional values', async () => {
    setUrlParams({
      createFrom: 'bin',
      linkBin: 'bin-123',
      name: 'Half Bin',
      width: '1.5',
      depth: '2',
      height: '3',
    });

    renderHook(() => useCreateFromBin());

    await waitFor(() => {
      const state = useDesignerStore.getState();
      expect(state.params.width).toBe(1.5);
      expect(state.ui.halfGridMode).toBe(true);
    });
  });

  it('should infer the fractional edge from the drawer for a fractional dimension', async () => {
    setUrlParams({
      createFrom: 'bin',
      linkBin: 'bin-123',
      name: 'Half Bin',
      width: '1.5',
      depth: '2',
      height: '3',
      fractionalEdgeX: 'start',
    });

    renderHook(() => useCreateFromBin());

    await waitFor(() => {
      const state = useDesignerStore.getState();
      expect(state.params.fractionalEdgeX).toBe('start');
      expect(state.params.fractionalEdgeManualX).toBe(false);
    });
  });

  it('should ignore the edge param for an integer dimension', async () => {
    setUrlParams({
      createFrom: 'bin',
      linkBin: 'bin-123',
      name: 'Regular Bin',
      width: '2',
      depth: '3',
      height: '4',
      fractionalEdgeX: 'start',
    });

    renderHook(() => useCreateFromBin());

    await waitFor(() => {
      const state = useDesignerStore.getState();
      // width is integer, so the inferred edge must not override the default
      expect(state.params.fractionalEdgeX).toBe(DEFAULT_BIN_PARAMS.fractionalEdgeX);
    });
  });

  describe('foot lattice from where the source bin sits', () => {
    const initialLayout = useLayoutStore.getState().layout;

    afterEach(() => {
      useLayoutStore.setState({ layout: initialLayout });
      useHalfGridModeStore.setState({ halfGridMode: false });
    });

    function placeSource(overrides: Partial<Bin>): void {
      const bin = createTestBin({
        id: binId('bin-123'),
        width: gridUnits(2),
        depth: gridUnits(3),
        ...overrides,
      });
      useLayoutStore.setState({ layout: createTestLayout({ bins: [bin] }) });
    }

    function createFromSource(): void {
      setUrlParams({
        createFrom: 'bin',
        linkBin: 'bin-123',
        name: 'Placed Bin',
        width: '2',
        depth: '3',
        height: '4',
      });
      renderHook(() => useCreateFromBin());
    }

    it('gives a bin half a unit off the grid the half-offset lattice, not half sockets', async () => {
      useHalfGridModeStore.setState({ halfGridMode: true });
      placeSource({ x: gridUnits(0.5), y: gridUnits(1) });
      createFromSource();

      await waitFor(() => {
        const { base } = useDesignerStore.getState().params;
        expect(base.footLatticeX).toBe('half');
        expect(base.footLatticeY).toBe('grid');
        expect(base.halfSockets).toBe(false);
      });
    });

    it('keeps the on-grid lattice for a bin on a cell boundary', async () => {
      placeSource({ x: gridUnits(1), y: gridUnits(2) });
      createFromSource();

      await waitFor(() => {
        const { base } = useDesignerStore.getState().params;
        expect(base.footLatticeX ?? DEFAULT_FOOT_LATTICE).toBe('grid');
        expect(base.footLatticeY ?? DEFAULT_FOOT_LATTICE).toBe('grid');
      });
    });

    it('gives the design the shape as a half-turned bin stands, and links the bin with no turn', async () => {
      const ones = (n: number): (0 | 1)[] => Array<0 | 1>(n).fill(1);
      // A 2x3 L in the design frame: its back-right 1x1 unit is empty.
      const designL = {
        cols: 4,
        rows: 6,
        cells: [...ones(16), 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
      };
      // The same L half-turned: the empty unit is at the front left.
      const placedL = {
        cols: 4,
        rows: 6,
        cells: [0, 0, 1, 1, 0, 0, 1, 1, ...ones(16)] as (0 | 1)[],
      };
      placeSource({ cellMask: designL, halfTurned: true });
      createFromSource();

      await waitFor(() => {
        expect(useDesignerStore.getState().params.cellMask).toEqual(placedL);
        const bin = useLayoutStore.getState().layout.bins[0];
        expect(bin.linkedDesignId).toBeDefined();
        expect(bin.cellMask).toEqual(placedL);
        expect(bin.halfTurned).toBe(false);
      });
    });

    const reach = { enabled: true, left: 0, right: 7, front: 0, back: 3, feet: false };

    it('gives the design the overhang of an expanded bin', async () => {
      placeSource({ overhang: reach });
      createFromSource();
      await waitFor(() => expect(useDesignerStore.getState().params.overhang).toEqual(reach));
    });

    it('turns the overhang to the way the design faces', async () => {
      placeSource({ overhang: reach, halfTurned: true });
      createFromSource();
      await waitFor(() =>
        expect(useDesignerStore.getState().params.overhang).toEqual({
          ...reach,
          left: 7,
          right: 0,
          front: 3,
          back: 0,
        })
      );
    });

    it('gives a custom shape its overhang in the drawer directions', async () => {
      const cells = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0];
      const cellMask = { cols: 4, rows: 6, cells: cells as (0 | 1)[] };
      placeSource({ overhang: reach, cellMask, halfTurned: true });
      createFromSource();
      await waitFor(() =>
        expect(useDesignerStore.getState().params.overhang).toEqual({ ...reach, customShape: true })
      );
    });

    it('fills the drawer margin that the bin extends into', async () => {
      placeSource({ x: gridUnits(0), y: gridUnits(0), extendToMargin: true });
      useLayoutStore.setState((s) => ({
        layout: {
          ...s.layout,
          baseplateParams: {
            magnetHoles: false,
            magnetDiameter: mm(6),
            magnetDepth: mm(2),
            paddingLeft: mm(5),
            paddingRight: mm(9),
            paddingFront: mm(0),
            paddingBack: mm(0),
          },
        },
      }));
      createFromSource();
      await waitFor(() =>
        expect(useDesignerStore.getState().params.overhang).toMatchObject({ left: 5, right: 0 })
      );
      // The margin came from the bin, so a bin that stops extending gives a plain design back.
      await waitFor(() => {
        const id = useLayoutStore.getState().layout.bins[0].linkedDesignId;
        expect(id && lentMargin(id)).toMatchObject({
          written: { left: 5 },
          previous: { left: 0, right: 0, front: 0, back: 0 },
        });
      });
    });

    it('notes no margin for the overhang that the bin has of its own', async () => {
      placeSource({ overhang: reach });
      createFromSource();
      await waitFor(() => {
        const id = useLayoutStore.getState().layout.bins[0].linkedDesignId;
        expect(id).toBeDefined();
        expect(id && lentMargin(id)).toBeNull();
      });
    });

    it('sizes a draft for the walls that the saved default gives the design', async () => {
      saveDefaultParams({ ...DEFAULT_BIN_PARAMS, extraWallHeightMm: 20 });
      onTestFinished(clearDefaultParams);
      const save = vi.spyOn(DesignerStorage, 'saveDesign');
      onTestFinished(() => save.mockRestore());
      placeSource({
        x: gridUnits(0),
        y: gridUnits(0),
        extendToMargin: true,
        marginTaper: { profile: 'draft', bandHeight: 0, enabled: true, angleDeg: 10 },
      });
      createFromSource();
      // The store syncs a draft on its own, so only the saved design shows a wrong width.
      await waitFor(() => expect(save).toHaveBeenCalled());
      const params = save.mock.lastCall?.[0].params;
      if (!params) throw new Error('no params saved');
      expect(params.extraWallHeightMm).toBe(20);
      expect(params.overhang?.left).toBeGreaterThan(0);
      expect(withSyncedWallDraft(params).overhang).toEqual(params.overhang);
    });

    it('leaves the overhang off for a staged bin', async () => {
      placeSource({ overhang: reach, layerId: STAGING_ID });
      createFromSource();
      await waitFor(() => expect(useDesignerStore.getState().params.depth).toBe(3));
      expect(useDesignerStore.getState().params.overhang).toEqual(DEFAULT_BIN_PARAMS.overhang);
    });

    it('ignores the stash position of a staged bin', async () => {
      placeSource({ x: gridUnits(0.5), y: gridUnits(0.5), layerId: STAGING_ID });
      createFromSource();

      await waitFor(() => {
        const { base } = useDesignerStore.getState().params;
        expect(base.footLatticeX).toBe(DEFAULT_BIN_PARAMS.base.footLatticeX);
        expect(base.footLatticeY).toBe(DEFAULT_BIN_PARAMS.base.footLatticeY);
      });
    });
  });

  it('should not enable half-bin mode for integer dimensions', async () => {
    setUrlParams({
      createFrom: 'bin',
      linkBin: 'bin-123',
      name: 'Regular Bin',
      width: '2',
      depth: '3',
      height: '4',
    });

    renderHook(() => useCreateFromBin());

    await waitFor(() => {
      const state = useDesignerStore.getState();
      expect(state.params.width).toBe(2);
      expect(state.ui.halfGridMode).toBe(false);
    });
  });

  it('should do nothing when createFrom is not "bin"', async () => {
    setUrlParams({
      createFrom: 'other',
      linkBin: 'bin-123',
      name: 'Test Bin',
      width: '2',
      depth: '3',
      height: '4',
    });

    renderHook(() => useCreateFromBin());

    // Flush microtasks to ensure hook effects complete
    await act(() => Promise.resolve());

    const state = useDesignerStore.getState();
    expect(state.pendingBinLink).toBeNull();
    expect(mockReplaceState).not.toHaveBeenCalled();
  });

  it('should do nothing when required params are missing', async () => {
    setUrlParams({
      createFrom: 'bin',
      linkBin: 'bin-123',
      name: 'Test Bin',
      // Missing width, depth, height
    });

    renderHook(() => useCreateFromBin());

    await act(() => Promise.resolve());

    const state = useDesignerStore.getState();
    expect(state.pendingBinLink).toBeNull();
    expect(mockReplaceState).not.toHaveBeenCalled();
  });

  it('should do nothing when dimensions are invalid', async () => {
    setUrlParams({
      createFrom: 'bin',
      linkBin: 'bin-123',
      name: 'Test Bin',
      width: '0', // Invalid: too small
      depth: '3',
      height: '4',
    });

    renderHook(() => useCreateFromBin());

    await act(() => Promise.resolve());

    const state = useDesignerStore.getState();
    expect(state.pendingBinLink).toBeNull();
  });

  it('should do nothing when dimensions are not numbers', async () => {
    setUrlParams({
      createFrom: 'bin',
      linkBin: 'bin-123',
      name: 'Test Bin',
      width: 'abc',
      depth: '3',
      height: '4',
    });

    renderHook(() => useCreateFromBin());

    await act(() => Promise.resolve());

    const state = useDesignerStore.getState();
    expect(state.pendingBinLink).toBeNull();
  });

  it('should only process URL params once on multiple renders', async () => {
    setUrlParams({
      createFrom: 'bin',
      linkBin: 'bin-123',
      name: 'Test Bin',
      width: '2',
      depth: '3',
      height: '4',
    });

    const { rerender } = renderHook(() => useCreateFromBin());

    await waitFor(() => {
      expect(useDesignerStore.getState().pendingBinLink).toBe('bin-123');
    });

    // Clear the pending link to check it doesn't get re-set
    useDesignerStore.getState().clearPendingBinLink();
    expect(useDesignerStore.getState().pendingBinLink).toBeNull();

    // Rerender shouldn't re-process URL params
    rerender();

    await act(() => Promise.resolve());
    expect(useDesignerStore.getState().pendingBinLink).toBeNull();
  });

  it('does not inherit the previously open design (#3071)', async () => {
    // The store still holds whatever design the user was just editing —
    // navigating Layout → "create design from bin" is a client-side pushState,
    // so nothing resets it. An inherited overhang in particular makes the new
    // bin no longer fit the footprint it was created from.
    useDesignerStore.setState({
      params: {
        ...DEFAULT_BIN_PARAMS,
        overhang: { left: 9, right: 0, front: 0, back: 0, feet: false },
        wallThickness: 2.4,
      },
    });

    setUrlParams({
      createFrom: 'bin',
      linkBin: 'bin-123',
      name: 'Fresh Bin',
      width: '2',
      depth: '3',
      height: '4',
    });

    renderHook(() => useCreateFromBin());

    await waitFor(() => {
      const { params } = useDesignerStore.getState();
      // depth/height differ from the seeded state, so these actually prove the
      // URL dimensions were applied rather than carried over.
      expect(params.width).toBe(2);
      expect(params.depth).toBe(3);
      expect(params.height).toBe(4);
      expect(params.overhang).toEqual(DEFAULT_BIN_PARAMS.overhang);
      expect(params.wallThickness).toBe(DEFAULT_BIN_PARAMS.wallThickness);
    });
  });

  it('leaves the open undo step and the model of the previous design behind', async () => {
    useDesignerStore.getState().startTransaction();
    useDesignerStore.getState().setGenerationResult({
      vertices: new Float32Array(9),
      normals: new Float32Array(9),
      indices: new Uint32Array(3),
      edgeVertices: new Float32Array(0),
      error: null,
      timingMs: 1,
    });
    setUrlParams({
      createFrom: 'bin',
      linkBin: 'bin-123',
      name: 'Fresh Bin',
      width: '2',
      depth: '3',
      height: '4',
    });
    renderHook(() => useCreateFromBin());
    await waitFor(() => expect(useDesignerStore.getState().params.width).toBe(2));

    useDesignerStore.getState().setParam('width', 4);
    expect(useDesignerStore.getState().history.past).toMatchObject([{ mesh: null }]);
  });

  it('keeps a name with percent signs and other URL characters as written', async () => {
    setUrlParams({
      createFrom: 'bin',
      linkBin: 'bin-123',
      name: '10% resistors & caps #1',
      width: '2',
      depth: '3',
      height: '4',
    });

    renderHook(() => useCreateFromBin());

    await waitFor(() => {
      expect(useDesignerStore.getState().designName).toBe('10% resistors & caps #1');
    });
  });

  it('gives the trip back to the bin the id of the new design', async () => {
    vi.spyOn(DesignerStorage, 'saveDesign').mockResolvedValue(
      ok({ id: 'deep', name: 'Deep tray', updatedAt: new Date().toISOString() } as never)
    );
    setDesignOrigin({ layoutId: layoutId('kitchen'), binId: binId('bin-origin'), designId: null });
    setUrlParams({
      createFrom: 'bin',
      linkBin: 'bin-origin',
      name: 'Deep tray',
      width: '2',
      depth: '3',
      height: '4',
    });

    renderHook(() => useCreateFromBin());

    await waitFor(() => {
      expect(useDesignOriginStore.getState().origin?.designId).toBe('deep');
    });
  });
});
