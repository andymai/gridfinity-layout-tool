import { describe, expect, it } from 'vitest';
import { BoxGeometry, CylinderGeometry } from 'three';
import type { BufferGeometry } from 'three';
import { mergeStraightRuns, sliceMesh } from './cutOutline';
import type { CutPlaneEquation } from './cutPlacement';

const at = (z: number): CutPlaneEquation => ({ normal: { x: 0, y: 0, z: -1 }, constant: z });

function slice(geometry: BufferGeometry, plane: CutPlaneEquation): number[] {
  return sliceMesh(geometry.getAttribute('position').array, geometry.index?.array ?? null, plane);
}

function lengthOf(segments: ArrayLike<number>): number {
  let total = 0;
  for (let i = 0; i < segments.length; i += 6) {
    total += Math.hypot(
      segments[i + 3] - segments[i],
      segments[i + 4] - segments[i + 1],
      segments[i + 5] - segments[i + 2]
    );
  }
  return total;
}

describe('sliceMesh', () => {
  it('traces the edge of the cut, on the plane', () => {
    const cut = slice(new BoxGeometry(20, 10, 8), at(1));
    expect(lengthOf(cut)).toBeCloseTo(60);
    for (let i = 2; i < cut.length; i += 3) expect(cut[i]).toBeCloseTo(1);
  });

  it('reads a mesh without an index the same way', () => {
    const box = new BoxGeometry(20, 10, 8);
    expect(lengthOf(slice(box.toNonIndexed(), at(1)))).toBeCloseTo(lengthOf(slice(box, at(1))));
  });

  it('is empty where the plane misses the mesh', () => {
    expect(slice(new BoxGeometry(20, 10, 8), at(9))).toEqual([]);
  });
});

describe('mergeStraightRuns', () => {
  it('leaves a box four sides, however finely it is tessellated', () => {
    const merged = mergeStraightRuns(slice(new BoxGeometry(20, 10, 8, 5, 4, 3), at(1)));
    expect(merged.length / 6).toBe(4);
    expect(lengthOf(merged)).toBeCloseTo(60);
  });

  it('keeps the corners of a curve', () => {
    const disc = new CylinderGeometry(10, 10, 8, 24).rotateX(Math.PI / 2);
    const cut = slice(disc, at(1));
    const merged = mergeStraightRuns(cut);
    expect(merged.length / 6).toBe(24);
    expect(lengthOf(merged)).toBeCloseTo(lengthOf(cut));
  });

  it('keeps every piece where more than two meet', () => {
    const cross = [0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0];
    expect(mergeStraightRuns(cross).length / 6).toBe(4);
  });
});
