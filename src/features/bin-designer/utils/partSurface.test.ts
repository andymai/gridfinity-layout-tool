import { describe, expect, it } from 'vitest';
import type { Bound } from './partGround';
import type { BinPart } from './partRegions';
import { partSurface, surfaceOutline, tagOfTriangle } from './partSurface';

/** A 10 mm square on the ground, as two triangles with a tag each. */
const mesh = {
  vertices: new Float32Array([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 10, 0]),
  indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
  faceGroups: [
    { start: 0, count: 3, tag: 255 },
    { start: 3, count: 3, tag: 1 },
  ],
};
const past = (x: number): Bound => [1, 0, 0, -x];
const part = (over: Partial<BinPart> = {}): BinPart =>
  ({ kind: 'inside', key: 'inside', place: [[past(4)]], ...over }) as BinPart;

function area(surface: Float32Array): number {
  let sum = 0;
  for (let t = 0; t < surface.length; t += 9) {
    const [ax, ay, , bx, by, , cx, cy] = surface.subarray(t, t + 9);
    sum += Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
  }
  return sum;
}

describe('partSurface', () => {
  it('cuts faces off where the part ends', () => {
    const plain = { ...mesh, faceGroups: null };
    const one = part();
    expect(area(partSurface(plain, one, [one]))).toBeCloseTo(60);
    expect(area(partSurface(plain, one, [one], [-1, 0, 0, 6]))).toBeCloseTo(20);
  });

  it('takes only faces that no other part claims', () => {
    const scoop = part({ key: 'scoop', kind: 'scoop', place: [], tagged: new Map([[1, [[]]]]) });
    const rest = part({ place: [[]] });
    const parts = [scoop, rest];
    expect(area(partSurface(mesh, scoop, parts))).toBeCloseTo(50);
    expect(area(partSurface(mesh, rest, parts))).toBeCloseTo(50);
    expect([tagOfTriangle(mesh, 0), tagOfTriangle(mesh, 1)]).toEqual([255, 1]);
    expect(tagOfTriangle({ ...mesh, faceGroups: undefined }, 0)).toBeNull();
  });
});

describe('surfaceOutline', () => {
  it('draws the rim of a flat part and not the seam between its triangles', () => {
    const one = part({ place: [[]] });
    const outline = surfaceOutline(partSurface({ ...mesh, faceGroups: null }, one, [one]));
    expect(outline.length / 6).toBe(4);
  });

  it('draws a fold between two faces', () => {
    const folded = new Float32Array([0, 0, 0, 10, 0, 0, 10, 10, 0, 0, 0, 0, 10, 0, 0, 10, 0, 10]);
    expect(surfaceOutline(folded).length / 6).toBe(5);
  });
});
