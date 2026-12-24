import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import type { Bound } from './clippedSurface';
import { boundOf, clippedSurface, within } from './clippedSurface';

/** A 10 mm square on the ground. */
const square = {
  vertices: new Float32Array([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0]),
  indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
};
const CUT_AT_2 = { normal: new Vector3(0, 0, 1), constant: -2 };
const past = (x: number): Bound => [1, 0, 0, -x];
const before = (x: number): Bound => [-1, 0, 0, x];

function area(surface: Float32Array): number {
  let sum = 0;
  for (let t = 0; t < surface.length; t += 9) {
    const [ax, ay, , bx, by, , cx, cy] = surface.subarray(t, t + 9);
    sum += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
  }
  return sum;
}

it('keeps what is within all bounds of a piece, for each piece', () => {
  expect(area(clippedSurface(square, [[]]))).toBeCloseTo(100);
  expect(area(clippedSurface(square, [[past(4), before(6)]]))).toBeCloseTo(20);
  expect(area(clippedSurface(square, [[past(9)], [before(3)]]))).toBeCloseTo(40);
  expect(clippedSurface(square, [])).toHaveLength(0);
});

it('keeps the side that a cut keeps, of a mesh that the scene lifts', () => {
  expect(clippedSurface(square, [[boundOf(CUT_AT_2, 1)]])).toHaveLength(0);
  expect(area(clippedSurface(square, [[boundOf(CUT_AT_2, 3)]]))).toBeCloseTo(100);
});

it('takes one more bound for all of the pieces', () => {
  expect(within([[past(9)], [before(3)]], past(2))).toEqual([
    [past(9), past(2)],
    [before(3), past(2)],
  ]);
  expect(within([[past(9)]], null)).toEqual([[past(9)]]);
});
