import { expect, it } from 'vitest';
import type { Intersection } from 'three';
import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three';
import type { CutPlaneEquation } from '@/shared/components/preview/cutView/cutPlacement';
import { hitsOnKeptHalf } from '@/shared/components/preview/cutView/cutRig';
import { pieceHitBox } from './pieceHitBox';

/** Two corners of a piece of 84 by 42, five high. */
const VERTICES = new Float32Array([-42, -21, 0, 42, 21, 5]);

function hitsFromAbove(x: number, plane: CutPlaneEquation): Intersection[] {
  const material = new MeshBasicMaterial({ visible: false, side: DoubleSide });
  const area = new Mesh(pieceHitBox(VERTICES, 84, 42), material);
  const ray = new Raycaster(new Vector3(x, 0, 100), new Vector3(0, 0, -1));
  return hitsOnKeptHalf(ray.intersectObject(area), plane, area);
}

it('answers over the pockets of either half of a level cut', () => {
  expect(hitsFromAbove(10, { normal: { x: 0, y: 0, z: 1 }, constant: -2 })).not.toHaveLength(0);
  expect(hitsFromAbove(10, { normal: { x: 0, y: 0, z: -1 }, constant: 2 })).not.toHaveLength(0);
});

it('answers only where an upright cut leaves the piece', () => {
  const right = { normal: { x: 1, y: 0, z: 0 }, constant: 0 };
  expect(hitsFromAbove(10, right)).not.toHaveLength(0);
  expect(hitsFromAbove(-10, right)).toHaveLength(0);
});
