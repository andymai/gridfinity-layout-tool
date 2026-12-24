import { expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { DEFAULT_CUT } from './cutPlacement';
import type { CutBox } from './cutPlacement';
import { useCut } from './useCut';

const BODY: CutBox = { min: [-63, -42, 0], max: [63, 42, 35] };

it('is nothing while the cut is off', () => {
  expect(renderHook(() => useCut(null, BODY)).result.current.cut).toBeNull();
});

it('reaches parts beside the body once the scene reports them, and stays where it was', () => {
  const { result } = renderHook(() => useCut({ ...DEFAULT_CUT, axis: 'x' }, BODY));
  expect(result.current.cut).toMatchObject({ offsetMm: 63, range: { max: 125.8 } });
  act(() => result.current.setModelBox({ min: [-63, -42, 0], max: [100, 42, 35] }));
  expect(result.current.cut).toMatchObject({ offsetMm: 63, centerMm: 63, range: { max: 162.8 } });
});
