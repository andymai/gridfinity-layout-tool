import { describe, expect, it } from 'vitest';
import { BoxGeometry, BufferAttribute, CylinderGeometry, Matrix4 } from 'three';
import type { BufferGeometry } from 'three';
import { cutOutline, dropSeams, mergeStraightRuns, sliceMesh } from './cutOutline';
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

describe('cutOutline', () => {
  const upright: CutPlaneEquation = { normal: { x: 0, y: 1, z: 0 }, constant: 0 };
  const solids = (...boxes: readonly BufferGeometry[]): number[] =>
    boxes.flatMap((box) => [...box.toNonIndexed().getAttribute('position').array]);
  /** Two feet of 8 by 4 with a gap of 2 between them, under a body of 18 by 10. */
  const bin = solids(
    new BoxGeometry(18, 10, 10, 3, 1, 2).translate(0, 0, 9),
    new BoxGeometry(8, 10, 4, 2).translate(-5, 0, 2),
    new BoxGeometry(8, 10, 4, 2).translate(5, 0, 2)
  );

  it('leaves out the line where one solid stands on another', () => {
    const outline = cutOutline(bin, null, upright);
    expect(lengthOf(outline)).toBeCloseTo(18 + 2 * 14 + 2 * 8 + 2 * 4 + 2);
    const level = Array.from({ length: outline.length / 6 }, (_, i) =>
      [...outline.slice(i * 6, i * 6 + 6)].map((v) => Math.round(v * 100) / 100)
    ).filter(([, , z1, , , z2]) => z1 === 4 && z2 === 4);
    expect(level).toHaveLength(1);
    expect([level[0][0], level[0][3]].sort((a, b) => a - b)).toEqual([-1, 1]);
  });

  it('finds a seam in any direction', () => {
    const turned = new BufferAttribute(Float32Array.from(bin), 3).applyMatrix4(
      new Matrix4().makeRotationY(Math.PI / 4)
    );
    expect(lengthOf(cutOutline(turned.array, null, upright))).toBeCloseTo(72);
  });

  it('keeps both edges of a gap', () => {
    const apart = solids(
      new BoxGeometry(10, 10, 4).translate(0, 0, 2),
      new BoxGeometry(10, 10, 4).translate(0, 0, 6.1)
    );
    expect(lengthOf(cutOutline(apart, null, upright))).toBeCloseTo(56);
  });

  it('runs every edge the same way round the material', () => {
    const slices = slice(new BoxGeometry(20, 10, 8, 3, 2, 2), at(1));
    expect(dropSeams(slices)).toHaveLength(slices.length);
    let turn = 0;
    for (let i = 0; i < slices.length; i += 6) {
      const cross = slices[i] * slices[i + 4] - slices[i + 1] * slices[i + 3];
      turn += Math.sign(cross);
    }
    expect(Math.abs(turn)).toBe(slices.length / 6);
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
