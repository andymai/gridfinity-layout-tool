import { beforeEach, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createMeasureStore } from '@/shared/components/preview/measure/measureStore';
import { useBaseplatePageStore } from '../store/baseplatePageStore';
import type { MarginMeshEntry, PieceMeshEntry } from '../store/baseplatePageStore';
import type { BaseplateTiling } from '../types/tiling';
import { useEndPlateMeasure } from './useEndPlateMeasure';

const PLATE = {};
const store = useBaseplatePageStore;
const rails = (count: number): MarginMeshEntry[] =>
  Array.from({ length: count }, (_, i) => ({ id: `rail ${i}` }) as MarginMeshEntry);
const pieces = (): PieceMeshEntry[] => [{ label: 'A1' } as PieceMeshEntry];

function measureOn() {
  const { state, actions } = createMeasureStore();
  renderHook(() => useEndPlateMeasure(actions, PLATE, 'exploded'));
  act(() => actions.setPoints([{ x: 1, y: 2, z: 3, kind: 'surface' }]));
  return () => state.getState().points.length;
}

beforeEach(() => store.setState(store.getInitialState()));

const tiling = (isSplit: boolean, margins: number): BaseplateTiling =>
  ({
    isSplit,
    pieces: [],
    margins: Array.from({ length: margins }, () => ({})),
  }) as unknown as BaseplateTiling;
const setBody = (): void =>
  store.getState().setGenerationResult({
    vertices: new Float32Array(9),
    normals: null,
    indices: null,
    edgeVertices: null,
    error: null,
    timingMs: 0,
  });

it.each([
  ['plate', false, setBody],
  ['pieces', true, () => store.getState().setPieceMeshes(pieces())],
])('ends a measurement when the exact %s has its padding as loose rails', (_, split, build) => {
  store.getState().setTiling(tiling(split, 2));
  build();
  const points = measureOn();
  act(build);
  expect(points()).toBe(0);
});

it('keeps a measurement of the exact plate while its rails are built', () => {
  store.getState().setTiling(tiling(false, 2));
  setBody();
  const points = measureOn();
  act(() => store.getState().setMarginMeshes(rails(2)));
  expect(points()).toBe(1);
});

it('ends a measurement when another print bed or nozzle rebuilds the plate', () => {
  const points = measureOn();
  act(() => store.getState().setTiling(tiling(true, 0)));
  expect(points()).toBe(0);
});

it('keeps a measurement when the exact pieces replace their draft', () => {
  store.getState().setTiling(tiling(true, 0));
  store.getState().setPieceMeshes(pieces());
  const points = measureOn();
  act(() => store.getState().setPieceMeshes(pieces()));
  expect(points()).toBe(1);
});
