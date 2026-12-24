import { expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { CutPlacement, CutPlaneEquation } from '../cutView/cutPlacement';
import { cutPlane } from '../cutView/cutPlacement';
import type { MeasurePoint } from './measure3d';
import { createMeasureStore } from './measureStore';
import { useEndCutMeasure } from './useEndCutMeasure';

const BODY = { min: [-42, -42, 0], max: [42, 42, 21] } as const;
const cutAt = (offsetMm: number, over: Partial<CutPlacement> = {}): CutPlaneEquation =>
  cutPlane({ axis: 'y', offsetMm: null, flipped: false, ...over }, BODY, offsetMm);

const onFace = (offsetMm: number): MeasurePoint => {
  const { normal, constant } = cutAt(offsetMm);
  return { x: 10, y: -constant / normal.y, z: 5, kind: 'surface' };
};
const onWall: MeasurePoint = { x: 42, y: 30, z: 5, kind: 'surface' };

function measureOn(cut: CutPlaneEquation | null, points: readonly MeasurePoint[]) {
  const { state, actions } = createMeasureStore();
  const { rerender } = renderHook((p: { cut: typeof cut }) => useEndCutMeasure(actions, p.cut), {
    initialProps: { cut },
  });
  actions.setPoints(points);
  return (next: typeof cut) => {
    rerender({ cut: next });
    return state.getState().points.length;
  };
}

it.each([
  ['moves', cutAt(30)],
  ['is turned off', null],
  ['turns another way', cutAt(21, { axis: 'x' })],
])('ends a measurement on the face of a cut that %s', (_, next) => {
  expect(measureOn(cutAt(21), [onWall, onFace(21)])(next)).toBe(0);
});

it.each([
  ['the other half of the same cut', cutAt(21), [onFace(21)], cutAt(21, { flipped: true })],
  ['the same cut resolved again', cutAt(21), [onFace(21)], cutAt(21)],
  ['points beside the cut', cutAt(21), [onWall, onWall], cutAt(30)],
  ['a cut that comes after it', null, [onWall], cutAt(21)],
])('keeps a measurement for %s', (_, before, points, next) => {
  expect(measureOn(before, points)(next)).toBe(points.length);
});
