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

it('ends a measurement when the padding of a draft becomes loose rails', () => {
  const points = measureOn();
  act(() => store.getState().setMarginMeshes(rails(2)));
  expect(points()).toBe(0);
});

it('ends a measurement when another print bed or nozzle rebuilds the plate', () => {
  const points = measureOn();
  act(() => store.getState().setTiling({ isSplit: true } as BaseplateTiling));
  expect(points()).toBe(0);
});

it('keeps a measurement when the exact pieces replace their draft', () => {
  store.getState().setTiling({ isSplit: true } as BaseplateTiling);
  store.getState().setPieceMeshes(pieces());
  const points = measureOn();
  act(() => store.getState().setPieceMeshes(pieces()));
  expect(points()).toBe(1);
});
