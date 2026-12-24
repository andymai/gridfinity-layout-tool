import { describe, it, expect } from 'vitest';
import type * as THREE from 'three';
import { overhangStripGeometry } from './overhangStripGeometry';
import type { OverhangStrip } from './binOverhangStrips';

const strip: OverhangStrip = {
  key: 'b1-l',
  position: [-0.5, 0.5, 1],
  size: [1, 1, 2],
  outlines: [
    { z: 0, x0: 0, x1: 0, y0: 0, y1: 1 },
    { z: 1, x0: -1, x1: 0, y0: 0, y1: 1 },
    { z: 2, x0: -1, x1: 0, y0: 0, y1: 1 },
  ],
};

/** Positive only when the surface is closed and every face looks outward. */
function volume(geometry: THREE.BufferGeometry): number {
  const p = geometry.getAttribute('position').array;
  let sum = 0;
  for (let i = 0; i < p.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = p.slice(i, i + 9);
    sum += ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  }
  return sum / 6;
}

describe('overhangStripGeometry', () => {
  it('encloses a wall that leans below and stands upright above', () => {
    expect(volume(overhangStripGeometry(strip))).toBeCloseTo(0.5 + 1, 5);
  });

  it('lies around its position, as large as its size', () => {
    const geometry = overhangStripGeometry(strip);
    geometry.computeBoundingBox();
    expect(geometry.boundingBox?.min.toArray()).toEqual([-0.5, -0.5, -1]);
    expect(geometry.boundingBox?.max.toArray()).toEqual([0.5, 0.5, 1]);
  });

  it('has no broken normals where the foot narrows to a line', () => {
    const normals = overhangStripGeometry(strip).getAttribute('normal').array;
    expect(Array.from(normals).every(Number.isFinite)).toBe(true);
  });
});
