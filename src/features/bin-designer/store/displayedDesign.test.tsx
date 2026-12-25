import { describe, it, expect, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { createStore } from 'zustand/vanilla';
import { useShallow } from 'zustand/react/shallow';
import { resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS, DEFAULT_GENERATION_STATE } from '../constants';
import type { GenerationResult, SplitPieceMeshEntry } from '../types';
import { useDesignerStore } from './designer';
import {
  DisplayedDesignProvider,
  createDisplayedDesignerApi,
  useDisplayedDesigner,
  useDisplayedCutoutSelection,
  useGetDisplayed,
  type DisplayedOverride,
} from './displayedDesign';
import { useCutoutSelection } from './cutoutSelection';

const MESH: GenerationResult = {
  vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
  normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
  indices: new Uint32Array([0, 1, 2]),
  edgeVertices: new Float32Array(0),
  error: null,
  timingMs: 1,
};

const PIECE: SplitPieceMeshEntry = {
  label: 'A1',
  col: 0,
  row: 0,
  widthUnits: 1,
  depthUnits: 1,
  offsetX: 0,
  offsetY: 0,
  builtFrom: DEFAULT_BIN_PARAMS,
  mesh: { vertices: null, normals: null, indices: null, edgeVertices: null },
};

function overrideSource(initial: DisplayedOverride) {
  const store = createStore<DisplayedOverride>(() => initial);
  const api = createDisplayedDesignerApi({
    getOverride: () => store.getState(),
    subscribe: (listener) => store.subscribe(listener),
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DisplayedDesignProvider value={api}>{children}</DisplayedDesignProvider>
  );
  return { store, api, wrapper };
}

const proposed: DisplayedOverride = {
  params: { ...DEFAULT_BIN_PARAMS, width: 5 },
  generation: { status: 'complete', mesh: MESH, isDraft: false },
  splitPieceMeshes: [PIECE],
};

describe('useDisplayedDesigner', () => {
  beforeEach(() => {
    resetAllStores();
    useDesignerStore.setState({
      params: { ...DEFAULT_BIN_PARAMS, width: 2 },
      generation: { ...DEFAULT_GENERATION_STATE },
    });
  });

  it('reads the live store outside a provider', () => {
    const { result } = renderHook(() => useDisplayedDesigner((s) => s.params.width));
    expect(result.current).toBe(2);

    act(() => useDesignerStore.getState().setParam('width', 3));
    expect(result.current).toBe(3);
  });

  it('reads params, generation and split pieces from the override under a provider', () => {
    const { wrapper } = overrideSource(proposed);
    const { result } = renderHook(
      () =>
        useDisplayedDesigner(
          useShallow((s) => ({
            width: s.params.width,
            mesh: s.generation.mesh,
            pieces: s.ui.splitPieceMeshes,
            status: s.generation.status,
          }))
        ),
      { wrapper }
    );

    expect(result.current.width).toBe(5);
    expect(result.current.mesh).toBe(MESH);
    expect(result.current.pieces).toEqual([PIECE]);
    expect(result.current.status).toBe('complete');
  });

  it('keeps live actions and preferences, and empties pointer state that names live ids', () => {
    useDesignerStore.setState((s) => ({
      ui: {
        ...s.ui,
        splitViewMode: 'assembled',
        hoveredCompartmentId: 3,
        hoveredOverhangSide: 'left',
        colorTool: 'eyedropper',
      },
    }));
    const { wrapper } = overrideSource(proposed);
    const { result } = renderHook(() => useDisplayedDesigner((s) => s), { wrapper });

    expect(result.current.undo).toBe(useDesignerStore.getState().undo);
    expect(result.current.ui.splitViewMode).toBe('assembled');
    expect(result.current.ui.hoveredCompartmentId).toBeNull();
    expect(result.current.ui.hoveredOverhangSide).toBeNull();
    expect(result.current.ui.colorTool).toBeNull();
  });

  it('follows both sources', () => {
    const { store, wrapper } = overrideSource(proposed);
    const { result } = renderHook(
      () => useDisplayedDesigner((s) => `${s.params.width}:${s.designName}:${s.generation.status}`),
      { wrapper }
    );
    expect(result.current).toBe('5:Untitled Bin:complete');

    act(() => store.setState({ params: { ...DEFAULT_BIN_PARAMS, width: 6 } }));
    expect(result.current).toBe('6:Untitled Bin:complete');

    act(() => useDesignerStore.getState().setDesignName('Drawer'));
    expect(result.current).toBe('6:Drawer:complete');

    // A live edit never reaches the displayed params.
    act(() => useDesignerStore.getState().setParam('width', 1));
    expect(result.current).toBe('6:Drawer:complete');
  });

  it('keeps the cutout editor selection on the live design', () => {
    useCutoutSelection.setState({
      selectedIds: new Set(['c1']),
      previewOverrides: new Map([['c1', { x: 4 }]]),
    });
    const live = renderHook(() => useDisplayedCutoutSelection());
    expect([...live.result.current.selectedIds]).toEqual(['c1']);

    const { wrapper } = overrideSource(proposed);
    const shown = renderHook(() => useDisplayedCutoutSelection(), { wrapper });
    expect(shown.result.current.selectedIds.size).toBe(0);
    expect(shown.result.current.previewOverrides.size).toBe(0);
    useCutoutSelection.setState({ selectedIds: new Set(), previewOverrides: new Map() });
  });

  it('serves imperative reads from the same merged state', () => {
    const { api, wrapper } = overrideSource(proposed);
    const { result } = renderHook(() => useGetDisplayed(), { wrapper });

    expect(result.current().params.width).toBe(5);
    expect(result.current()).toBe(api.getState());
    expect(api.getState(), 'identity holds while neither source changes').toBe(api.getState());
  });
});
