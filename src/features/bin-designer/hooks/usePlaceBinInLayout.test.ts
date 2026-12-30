import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createElement } from 'react';
import { act, fireEvent, render, renderHook, waitFor } from '@testing-library/react';
import {
  navigateToPlaceInLayout,
  startTrayPlacement,
  usePlaceBinFromURL,
} from './usePlaceBinInLayout';
import { useLayoutStore } from '@/core/store/layout';
import { useSelectionStore } from '@/core/store/selection';
import { useToastStore } from '@/core/store/toast';
import { useInteractionStore } from '@/core/store/interaction';
import { useHalfGridModeStore } from '@/core/store/halfGridMode';
import { binId, categoryId, designId, gridUnits, heightUnits, layerId } from '@/core/types';
import type { LayerId } from '@/core/types';
import type { TFunction } from '@/i18n';
import { CONSTRAINTS, STAGING_ID } from '@/core/constants';
import { Grid } from '@/features/grid-editor';
import { resetAllStores } from '@/test/testUtils';
import { registerLinkedSlantResolver } from '@/shared/utils/placedSlant';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import {
  createAssemblyPartNode,
  DEFAULT_ASSEMBLY_STRUCTURE,
  DEFAULT_PART_TRANSFORM,
} from '@/shared/items/assembly/descriptor';
import { createDefaultEnvelope } from '@/shared/items/defaultEnvelope';
import { loadRegistry, upsertRegistryEntry } from '../store/customBinRegistry';
import type { SavedDesign } from '../types';

const handoff = vi.hoisted(() => vi.fn());
vi.mock('@/shared/analytics/posthog/handoffEvents', () => ({ trackDesignHandoff: handoff }));

function makeDesign(overrides: Partial<SavedDesign> = {}): SavedDesign {
  return {
    id: designId('design-1'),
    name: 'My Design',
    params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 3, height: 4 },
    thumbnail: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
    exportFileNameConfig: null,
    ...overrides,
  };
}

describe('a spacer of 1u', () => {
  const spacer = makeDesign({
    params: {
      ...DEFAULT_BIN_PARAMS,
      width: 2,
      depth: 1,
      height: 1,
      base: { ...DEFAULT_BIN_PARAMS.base, spacer: true },
    },
  });
  const bins = () => useLayoutStore.getState().layout.bins;
  const dropOnGrid = async () => {
    const { container } = render(createElement(Grid));
    await waitFor(() =>
      expect(container.querySelector('[data-placement-layer]')).toBeInTheDocument()
    );
    fireEvent.keyDown(window, { key: 'Enter' });
  };

  beforeEach(() => {
    localStorage.clear();
    resetAllStores();
    useSelectionStore.setState({
      activeLayerId: useLayoutStore.getState().layout.layers[0].id,
    });
    window.history.replaceState(null, '', '/');
  });

  it('goes from the designer to the stash, and a drop puts it on the grid', async () => {
    navigateToPlaceInLayout(spacer);
    renderHook(() => usePlaceBinFromURL());
    expect(bins()).toMatchObject([
      { layerId: STAGING_ID, height: 1, linkedDesignId: 'design-1', width: 2, depth: 1 },
    ]);

    await dropOnGrid();
    expect(bins()).toMatchObject([
      {
        layerId: useSelectionStore.getState().activeLayerId,
        height: 1,
        linkedDesignId: 'design-1',
      },
    ]);
  });

  it('goes from the designs tray to the grid', async () => {
    expect(startTrayPlacement(spacer, (key) => key)).toBe(true);

    await dropOnGrid();
    expect(bins()).toMatchObject([
      {
        layerId: useSelectionStore.getState().activeLayerId,
        height: 1,
        linkedDesignId: 'design-1',
      },
    ]);
  });
});

describe('navigateToPlaceInLayout', () => {
  let originalPathname: string;

  beforeEach(() => {
    localStorage.clear();
    originalPathname = window.location.pathname + window.location.search;
  });

  afterEach(() => {
    window.history.replaceState(null, '', originalPathname);
  });

  it('sets URL with placeBin, binName and placeDesignId params', () => {
    navigateToPlaceInLayout(makeDesign());
    expect(window.location.search).toContain('placeBin=2x3x4');
    expect(window.location.search).toContain('binName=My+Design');
    expect(window.location.search).toContain('placeDesignId=design-1');
  });

  it('navigates to root path', () => {
    window.history.replaceState(null, '', '/designer');
    navigateToPlaceInLayout(makeDesign());
    expect(window.location.pathname).toBe('/');
  });

  it('counts the send', () => {
    handoff.mockReset();
    navigateToPlaceInLayout(makeDesign());
    expect(handoff.mock.calls).toEqual([['sent']]);
  });

  it('adds a history entry from the designer, and takes the place of a layout address', () => {
    window.history.replaceState(null, '', '/designer?id=design-1');
    const start = window.history.length;
    navigateToPlaceInLayout(makeDesign());
    expect(window.history.length).toBe(start + 1);

    window.history.pushState(null, '', '/l/abc/kitchen-drawer');
    const switched = window.history.length;
    navigateToPlaceInLayout(makeDesign());
    expect(window.history.length).toBe(switched);
    expect(window.location.pathname).toBe('/');
  });

  it('dispatches popstate event for routing sync', () => {
    const listener = vi.fn();
    window.addEventListener('popstate', listener);
    navigateToPlaceInLayout(makeDesign());
    expect(listener).toHaveBeenCalled();
    window.removeEventListener('popstate', listener);
  });

  it('registers an imported-mesh design in the custom-bin registry', () => {
    const imported = makeDesign({
      id: designId('mesh-1'),
      name: 'Scanned Tray',
      params: undefined,
      kind: 'importedMesh',
      envelope: {
        width: 3,
        depth: 2,
        gridUnitMm: 42,
        heightUnitMm: 7,
      } as unknown as SavedDesign['envelope'],
      structure: { kind: 'importedMesh', heightUnits: 5 } as unknown as SavedDesign['structure'],
    });
    navigateToPlaceInLayout(imported);
    const ref = loadRegistry().find((r) => r.id === 'mesh-1');
    expect(ref?.kind).toBe('importedMesh');
    expect(ref).toMatchObject({ width: 3, depth: 2, height: 5 });
    expect(window.location.search).toContain('placeDesignId=mesh-1');
  });

  it('registers an assembly design with rise and lip fields', () => {
    const assembly = makeDesign({
      id: designId('asm-1'),
      name: 'Pliers Rack',
      params: undefined,
      kind: 'assembly',
      envelope: {
        width: 2,
        depth: 2,
        gridUnitMm: 42,
        heightUnitMm: 7,
      } as unknown as SavedDesign['envelope'],
      structure: {
        kind: 'assembly',
        schemaVersion: 1,
        base: { floorThickness: 2 },
        mirrorAxis: 'x',
        parts: [],
      } as unknown as SavedDesign['structure'],
    });
    navigateToPlaceInLayout(assembly);
    const ref = loadRegistry().find((r) => r.id === 'asm-1');
    expect(ref?.kind).toBe('assembly');
    expect(ref).toMatchObject({ width: 2, depth: 2, socketless: false, hasLip: false });
    expect(ref?.assembledRiseMm).toBeGreaterThan(0);
    expect(window.location.search).toContain('placeDesignId=asm-1');
  });

  it('registers a bin design in the custom-bin registry', () => {
    navigateToPlaceInLayout(makeDesign());
    const ref = loadRegistry().find((r) => r.id === 'design-1');
    expect(ref).toBeDefined();
    expect(ref?.width).toBe(2);
    expect(ref?.depth).toBe(3);
    expect(ref?.height).toBe(4);
  });
});

describe('usePlaceBinFromURL', () => {
  let originalPathname: string;

  beforeEach(() => {
    localStorage.clear();
    originalPathname = window.location.pathname + window.location.search;
    const state = useLayoutStore.getState();
    const layerId = state.layout.layers[0]?.id ?? 'test-layer';
    useLayoutStore.setState({
      layout: {
        ...state.layout,
        bins: [],
        drawer: { width: gridUnits(10), depth: gridUnits(8), height: heightUnits(12) },
        layers: [{ id: layerId, name: 'Layer 1', height: heightUnits(3) }],
      },
    });
    useSelectionStore.setState({ selectedBinIds: [], activeLayerId: layerId });
    useToastStore.setState({ toasts: [] });
    useInteractionStore.setState({ placement: null });
  });

  afterEach(() => {
    window.history.replaceState(null, '', originalPathname);
  });

  const lastBin = () => {
    const bins = useLayoutStore.getState().layout.bins;
    return bins[bins.length - 1];
  };
  const placement = () => useInteractionStore.getState().placement;

  it('does nothing when no placeBin param present', () => {
    window.history.replaceState(null, '', '/');
    const binsBefore = useLayoutStore.getState().layout.bins.length;
    renderHook(() => usePlaceBinFromURL());
    expect(useLayoutStore.getState().layout.bins.length).toBe(binsBefore);
  });

  it('stashes a bin of the URL size and starts placement mode for it', () => {
    window.history.replaceState(null, '', '/?placeBin=3x2x3');
    renderHook(() => usePlaceBinFromURL());
    const bins = useLayoutStore.getState().layout.bins;
    expect(bins).toHaveLength(1);
    expect(bins[0]).toMatchObject({ layerId: '__staging__', width: 3, depth: 2, height: 3 });
    expect(bins[0].linkedDesignId).toBeUndefined();
    expect(placement()?.request).toMatchObject({
      source: 'designer',
      stashedBinId: bins[0].id,
      height: 3,
    });
    expect(placement()?.ghost).toEqual({ x: 0, y: 0, width: 3, depth: 2 });
  });

  it('sets label from binName param', () => {
    window.history.replaceState(null, '', '/?placeBin=2x2x3&binName=Custom%20Bin');
    renderHook(() => usePlaceBinFromURL());
    expect(lastBin().label).toBe('Custom Bin');
    expect(placement()?.request.name).toBe('Custom Bin');
  });

  it('stashes a design whose name is longer than a bin label, with the label cut to fit', () => {
    const name = '3.5x1.5 Tape Dispenser Tray';
    window.history.replaceState(null, '', `/?placeBin=2x2x3&binName=${encodeURIComponent(name)}`);
    renderHook(() => usePlaceBinFromURL());
    expect(lastBin()).toMatchObject({ layerId: '__staging__', label: '3.5x1.5 Tape Dispenser…' });
    expect(placement()?.request.name).toBe(name);
  });

  it('cleans URL after placement', () => {
    window.history.replaceState(null, '', '/?placeBin=2x2x3&binName=Test&placeDesignId=design-1');
    renderHook(() => usePlaceBinFromURL());
    expect(window.location.search).not.toContain('placeBin');
    expect(window.location.search).not.toContain('binName');
    expect(window.location.search).not.toContain('placeDesignId');
  });

  it('shows no toast while placement waits for a drop', () => {
    window.history.replaceState(null, '', '/?placeBin=2x2x3&binName=My%20Bin');
    renderHook(() => usePlaceBinFromURL());
    expect(useToastStore.getState().toasts).toHaveLength(0);
    expect(useSelectionStore.getState().selectedBinIds).toHaveLength(0);
  });

  it('ignores invalid dimensions', () => {
    window.history.replaceState(null, '', '/?placeBin=invalid');
    const binsBefore = useLayoutStore.getState().layout.bins.length;
    renderHook(() => usePlaceBinFromURL());
    expect(useLayoutStore.getState().layout.bins.length).toBe(binsBefore);
  });

  it('ignores negative dimensions', () => {
    window.history.replaceState(null, '', '/?placeBin=-1x2x3');
    const binsBefore = useLayoutStore.getState().layout.bins.length;
    renderHook(() => usePlaceBinFromURL());
    expect(useLayoutStore.getState().layout.bins.length).toBe(binsBefore);
  });

  it.each([
    [CONSTRAINTS.GRID_MAX, 1],
    [CONSTRAINTS.GRID_MAX + 1, 0],
  ])('with a height of %d, adds %d bins', (height, count) => {
    window.history.replaceState(null, '', `/?placeBin=2x2x${height}`);
    renderHook(() => usePlaceBinFromURL());
    expect(useLayoutStore.getState().layout.bins).toHaveLength(count);
    expect(window.location.search).not.toContain('placeBin');
  });

  it.each([true, false])('stashes a 53 unit Workshop design, registry entry: %s', (stored) => {
    const part = createAssemblyPartNode('riser', 'riser-1', DEFAULT_PART_TRANSFORM);
    navigateToPlaceInLayout(
      makeDesign({
        params: undefined,
        kind: 'assembly',
        envelope: createDefaultEnvelope(DEFAULT_BIN_PARAMS.featureColors),
        structure: {
          ...DEFAULT_ASSEMBLY_STRUCTURE,
          parts: [{ ...part, params: { ...part.params, stepCount: 6, stepHeight: 60 } }],
        },
      })
    );
    if (!stored) localStorage.clear();
    renderHook(() => usePlaceBinFromURL());
    expect(lastBin()).toMatchObject({ layerId: STAGING_ID, height: 53 });
    expect(lastBin().linkedDesignId).toBe(stored ? 'design-1' : undefined);

    localStorage.clear();
    window.history.replaceState(null, '', '/?placeBin=4x2x54&placeDesignId=design-1');
    renderHook(() => usePlaceBinFromURL());
    expect(useLayoutStore.getState().layout.bins).toHaveLength(1);
  });

  it('links the bin when placeDesignId resolves in the registry', () => {
    upsertRegistryEntry({
      id: designId('design-1'),
      name: 'Screw Bin',
      width: 2,
      depth: 3,
      height: 4,
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    window.history.replaceState(
      null,
      '',
      '/?placeBin=2x3x4&binName=Screw+Bin&placeDesignId=design-1'
    );
    renderHook(() => usePlaceBinFromURL());
    expect(lastBin().linkedDesignId).toBe('design-1');
    expect(placement()?.request.designId).toBe('design-1');
  });

  it('uses registry dimensions over stale URL dimensions', () => {
    upsertRegistryEntry({
      id: designId('design-1'),
      name: 'Screw Bin',
      width: 4,
      depth: 2,
      height: 6,
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    window.history.replaceState(null, '', '/?placeBin=2x3x4&placeDesignId=design-1');
    renderHook(() => usePlaceBinFromURL());
    expect(lastBin()).toMatchObject({ width: 4, depth: 2, height: 6 });
    expect(placement()?.ghost).toMatchObject({ width: 4, depth: 2 });
  });

  it('stays unlinked with URL dimensions when placeDesignId is unknown', () => {
    window.history.replaceState(null, '', '/?placeBin=2x3x4&placeDesignId=missing');
    renderHook(() => usePlaceBinFromURL());
    expect(lastBin().linkedDesignId).toBeUndefined();
    expect(lastBin()).toMatchObject({ width: 2, depth: 3 });
    expect(placement()?.request.designId).toBeUndefined();
  });

  it('finds a half-unit spot in half-grid mode', () => {
    const state = useLayoutStore.getState();
    const layer = state.layout.layers[0]?.id ?? layerId('test-layer');
    const half = (id: string, x: number) => ({
      id: binId(id),
      layerId: layer,
      x: gridUnits(x),
      y: gridUnits(0),
      width: gridUnits(0.5),
      depth: gridUnits(1),
      height: heightUnits(3),
      category: categoryId('cat'),
      label: '',
      notes: '',
    });
    useLayoutStore.setState({
      layout: {
        ...state.layout,
        drawer: { width: gridUnits(3), depth: gridUnits(1), height: heightUnits(12) },
        bins: [half('left', 0), half('right', 2.5)],
      },
    });
    useHalfGridModeStore.setState({ halfGridMode: true });
    window.history.replaceState(null, '', '/?placeBin=2x1x3');
    try {
      renderHook(() => usePlaceBinFromURL());
    } finally {
      useHalfGridModeStore.setState({ halfGridMode: false });
    }
    expect(placement()?.ghost).toMatchObject({ x: 0.5, y: 0, width: 2, depth: 1 });
  });

  it('starts on popstate after mount (in-app navigation from the designer)', () => {
    window.history.replaceState(null, '', '/');
    renderHook(() => usePlaceBinFromURL());
    expect(useLayoutStore.getState().layout.bins.length).toBe(0);

    act(() => {
      window.history.pushState(null, '', '/?placeBin=2x2x3&binName=Popstate+Bin');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    const bins = useLayoutStore.getState().layout.bins;
    expect(bins.length).toBe(1);
    expect(bins[0].label).toBe('Popstate Bin');
    expect(placement()?.request.stashedBinId).toBe(bins[0].id);
    expect(window.location.search).not.toContain('placeBin');
  });

  it('turns the ghost when only the swapped orientation fits', () => {
    const state = useLayoutStore.getState();
    useLayoutStore.setState({
      layout: {
        ...state.layout,
        drawer: { width: gridUnits(2), depth: gridUnits(5), height: heightUnits(12) },
      },
    });
    window.history.replaceState(null, '', '/?placeBin=5x2x3');
    renderHook(() => usePlaceBinFromURL());
    expect(placement()?.ghost).toEqual({ x: 0, y: 0, width: 2, depth: 5 });
  });

  it('half-turns the ghost of a shaped design to fit around a bin in its empty cells', () => {
    // A 2x2 L: its back-right 1x1 unit is empty.
    const L = {
      cols: 4,
      rows: 4,
      cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
    };
    registerLinkedSlantResolver((id) => {
      const ref = loadRegistry().find((r) => r.id === id);
      return ref ? { cellMask: ref.cellMask } : undefined;
    });
    upsertRegistryEntry({
      id: designId('design-1'),
      name: 'L Bin',
      width: 2,
      depth: 2,
      height: 3,
      cellMask: L,
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    const state = useLayoutStore.getState();
    const layerId = state.layout.layers[0].id;
    useLayoutStore.setState({
      layout: {
        ...state.layout,
        drawer: { width: gridUnits(2), depth: gridUnits(2), height: heightUnits(12) },
        bins: [
          {
            id: binId('front-left'),
            layerId,
            x: gridUnits(0),
            y: gridUnits(0),
            width: gridUnits(1),
            depth: gridUnits(1),
            height: heightUnits(3),
            category: categoryId('cat'),
            label: '',
            notes: '',
          },
        ],
      },
    });

    window.history.replaceState(null, '', '/?placeBin=2x2x3&placeDesignId=design-1');
    renderHook(() => usePlaceBinFromURL());
    registerLinkedSlantResolver(null);

    expect(placement()?.ghost).toEqual({ x: 0, y: 0, width: 2, depth: 2, halfTurned: true });
    expect(placement()?.request.cellMask).toEqual(L);
  });

  it('leaves the bin in the stash, selected, when no spot fits', () => {
    const state = useLayoutStore.getState();
    useLayoutStore.setState({
      layout: {
        ...state.layout,
        drawer: { width: gridUnits(1), depth: gridUnits(1), height: heightUnits(10) },
      },
    });

    window.history.replaceState(null, '', '/?placeBin=5x5x3&binName=Big%20Bin');
    renderHook(() => usePlaceBinFromURL());

    const placed = useLayoutStore.getState().layout.bins.find((b) => b.label === 'Big Bin');
    expect(placed?.layerId).toBe('__staging__');
    expect(placement()).toBeNull();
    expect(useSelectionStore.getState().selectedBinIds).toEqual([placed?.id]);
    expect(useToastStore.getState().toasts.some((t) => t.message.includes('Big Bin'))).toBe(true);
  });
});

describe('startTrayPlacement', () => {
  const t = ((key: string, values?: Record<string, unknown>) =>
    `${key}:${JSON.stringify(values ?? {})}`) as unknown as TFunction;
  const placement = () => useInteractionStore.getState().placement;
  let layer: LayerId;

  beforeEach(() => {
    localStorage.clear();
    const state = useLayoutStore.getState();
    layer = state.layout.layers[0]?.id ?? layerId('test-layer');
    useLayoutStore.setState({
      layout: {
        ...state.layout,
        bins: [],
        drawer: { width: gridUnits(3), depth: gridUnits(2), height: heightUnits(12) },
        layers: [{ id: layer, name: 'Layer 1', height: heightUnits(3) }],
      },
    });
    useSelectionStore.setState({ selectedBinIds: [], activeLayerId: layer });
    useToastStore.setState({ toasts: [] });
    useInteractionStore.setState({ placement: null });
  });

  it('registers the design and starts placement at the first free spot, with nothing in the stash', () => {
    const design = makeDesign({ params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 1, height: 4 } });
    expect(startTrayPlacement(design, t)).toBe(true);

    expect(loadRegistry().find((r) => r.id === design.id)).toMatchObject({ width: 2, depth: 1 });
    expect(placement()?.request).toEqual({
      source: 'tray',
      layoutId: useLayoutStore.getState().activeLayoutId,
      name: 'My Design',
      height: 4,
      designId: design.id,
    });
    expect(placement()?.ghost).toEqual({ x: 0, y: 0, width: 2, depth: 1 });
    expect(useLayoutStore.getState().layout.bins).toEqual([]);
  });

  it('marks a placement that a drag starts', () => {
    const design = makeDesign({ params: { ...DEFAULT_BIN_PARAMS, width: 1, depth: 1, height: 4 } });
    expect(startTrayPlacement(design, t, { drag: true })).toBe(true);
    expect(placement()?.drag).toBe(true);
  });

  it('turns the ghost when the design fits the layer only that way', () => {
    const design = makeDesign({ params: { ...DEFAULT_BIN_PARAMS, width: 1, depth: 3, height: 4 } });
    expect(startTrayPlacement(design, t)).toBe(true);
    expect(placement()?.ghost).toMatchObject({ width: 3, depth: 1 });
  });

  it('finds a half-unit spot in half-grid mode', () => {
    const half = (id: string, x: number) => ({
      id: binId(id),
      layerId: layer,
      x: gridUnits(x),
      y: gridUnits(0),
      width: gridUnits(0.5),
      depth: gridUnits(1),
      height: heightUnits(3),
      category: categoryId('cat'),
      label: '',
      notes: '',
    });
    const { layout } = useLayoutStore.getState();
    useLayoutStore.setState({
      layout: {
        ...layout,
        drawer: { width: gridUnits(3), depth: gridUnits(1), height: heightUnits(12) },
        bins: [half('left', 0), half('right', 2.5)],
      },
    });
    useHalfGridModeStore.setState({ halfGridMode: true });
    const design = makeDesign({ params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 1, height: 4 } });
    try {
      expect(startTrayPlacement(design, t)).toBe(true);
    } finally {
      useHalfGridModeStore.setState({ halfGridMode: false });
    }
    expect(placement()?.ghost).toMatchObject({ x: 0.5, y: 0, width: 2, depth: 1 });
  });

  it('starts a drag in a full drawer, so a bin of the design size can take it', () => {
    const plain = (w: number, d: number) => ({
      id: binId('plain'),
      layerId: layer,
      x: gridUnits(0),
      y: gridUnits(0),
      width: gridUnits(w),
      depth: gridUnits(d),
      height: heightUnits(4),
      category: categoryId('cat'),
      label: '',
      notes: '',
    });
    const fill = (w: number, d: number) =>
      useLayoutStore.setState(({ layout }) => ({
        layout: {
          ...layout,
          drawer: { width: gridUnits(w), depth: gridUnits(d), height: heightUnits(12) },
          bins: [plain(w, d)],
        },
      }));
    const design = makeDesign({ params: { ...DEFAULT_BIN_PARAMS, width: 2, depth: 1, height: 4 } });
    fill(2, 1);
    expect(startTrayPlacement(design, t)).toBe(false);
    expect(startTrayPlacement(design, t, { drag: true })).toBe(true);
    expect(placement()).toMatchObject({ drag: true, ghost: { x: 0, y: 0, width: 2, depth: 1 } });
    useInteractionStore.getState().endPlacement();
    fill(1, 2);
    useToastStore.setState({ toasts: [] });
    expect(startTrayPlacement(design, t, { drag: true })).toBe(true);
    expect(placement()?.ghost).toMatchObject({ width: 1, depth: 2 });
    expect(useToastStore.getState().toasts).toEqual([]);
    useInteractionStore.getState().endPlacement();
    const wide = makeDesign({ params: { ...DEFAULT_BIN_PARAMS, width: 3, depth: 1, height: 4 } });
    expect(startTrayPlacement(wide, t, { drag: true })).toBe(false);
    expect(placement()).toBeNull();
  });

  it('says so, and starts nothing, when the layer has no room', () => {
    const design = makeDesign({ params: { ...DEFAULT_BIN_PARAMS, width: 3, depth: 3, height: 4 } });
    expect(startTrayPlacement(design, t)).toBe(false);
    expect(placement()).toBeNull();
    expect(useToastStore.getState().toasts.at(-1)?.message).toBe(
      'designLinking.tray.noRoom:{"name":"My Design"}'
    );
  });
});
