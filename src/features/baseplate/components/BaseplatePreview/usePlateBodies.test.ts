import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { mm } from '@/core/types';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import { buildFullParams } from '../../utils/buildFullParams';
import { usePlateBodies } from './usePlateBodies';

beforeEach(() => {
  useBaseplatePageStore.setState(useBaseplatePageStore.getInitialState(), true);
  useBaseplatePageStore.setState((s) => {
    s.generation.mesh = {
      vertices: new Float32Array(9),
      normals: new Float32Array(9),
      indices: new Uint32Array(3),
      edgeVertices: new Float32Array(0),
      error: null,
      timingMs: 0,
    };
  });
});

it.each([
  [false, ['padding:left', 'grid']],
  [true, ['grid']],
])('has the padding on the plate, unless it is a rail (%s)', (detachMargins, keys) => {
  const stored = { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(12), detachMargins };
  const params = buildFullParams(stored, 2, 1, 42, 'end', 'end');
  const { result } = renderHook(() => usePlateBodies(params));
  expect(result.current.map(({ zones }) => zones.map(({ key }) => key))).toEqual([keys]);
});
