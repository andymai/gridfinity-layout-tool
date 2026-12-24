import { expect, it } from 'vitest';
import type { LabelPlateMeshData } from '@/shared/types/generation';
import { plateSocket, seatedMesh } from './seatedPlate';

const plate = (over: Partial<LabelPlateMeshData>): LabelPlateMeshData => ({
  // One corner at the end of the plate, one at its upper edge, one on its face.
  vertices: new Float32Array([18, 0, 0, 0, 5, 0, 0, 0, 1]),
  normals: new Float32Array(9),
  indices: new Uint32Array([0, 1, 2]),
  ...{ triangleCount: 1, widthMm: 36, seatX: 10, seatY: 20, seatZ: 30, slideY: -1 },
  ...over,
});
const corners = (mesh: { readonly vertices: Float32Array }): number[][] =>
  [0, 3, 6].map((i) => [...mesh.vertices.subarray(i, i + 3)].map((v) => Math.round(v) + 0));

it('knows what a plate sits in', () => {
  expect(plateSocket(plate({}))).toBe('labelTab');
  expect(plateSocket(plate({ slideZ: 1 }))).toBe('cutout');
  expect(plateSocket(plate({ slideZ: 1, standing: true }))).toBe('labelSlot');
});

it('places a plate as it is drawn: lying, turned, standing and pulled out', () => {
  expect(corners(seatedMesh(plate({}), 0))).toEqual([
    [28, 20, 30],
    [10, 25, 30],
    [10, 20, 31],
  ]);
  expect(corners(seatedMesh(plate({ yawDeg: 90 }), 0))[0]).toEqual([10, 38, 30]);
  // Its upper edge points up and its face to the front.
  expect(corners(seatedMesh(plate({ standing: true, slideZ: 1 }), 0))).toEqual([
    [28, 20, 30],
    [10, 20, 35],
    [10, 19, 30],
  ]);
  expect(corners(seatedMesh(plate({}), 6))[0]).toEqual([28, 14, 30]);
});
