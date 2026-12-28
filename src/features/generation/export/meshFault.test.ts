import { describe, expect, it } from 'vitest';
import { buildSTLBuffer } from '@/features/generation/export/stlExporter';
import { findMeshFault } from '@/features/generation/export/meshFault';

type Point = readonly [number, number, number];
type Triangle = readonly [Point, Point, Point];

const CORNERS: readonly Point[] = [
  [0, 0, 0],
  [10, 0, 0],
  [10, 10, 0],
  [0, 10, 0],
  [0, 0, 10],
  [10, 0, 10],
  [10, 10, 10],
  [0, 10, 10],
];

const BOX_FACES: readonly (readonly [number, number, number])[] = [
  [0, 2, 1],
  [0, 3, 2],
  [4, 5, 6],
  [4, 6, 7],
  [0, 1, 5],
  [0, 5, 4],
  [1, 2, 6],
  [1, 6, 5],
  [2, 3, 7],
  [2, 7, 6],
  [3, 0, 4],
  [3, 4, 7],
];

function boxTriangles(): Triangle[] {
  return BOX_FACES.map(([a, b, c]) => [CORNERS[a], CORNERS[b], CORNERS[c]]);
}

function toStl(triangles: readonly Triangle[]): ArrayBuffer {
  const vertices = new Float32Array(triangles.flatMap((t) => t.flatMap((p) => [...p])));
  const normals = new Float32Array(vertices.length).fill(0);
  for (let i = 2; i < normals.length; i += 3) normals[i] = 1;
  return buildSTLBuffer(vertices, normals, 'test', { keepCollapsedTriangles: true });
}

describe('findMeshFault', () => {
  it('passes a closed box', () => {
    expect(findMeshFault(toStl(boxTriangles()))).toBeNull();
  });

  it('finds the open edges of a box with one absent triangle', () => {
    const fault = findMeshFault(toStl(boxTriangles().slice(1)));
    expect(fault).not.toBeNull();
    expect(fault?.openEdges).toBe(3);
  });

  it('finds the negative volume of a box with reversed triangles', () => {
    const reversed = boxTriangles().map(([a, b, c]): Triangle => [a, c, b]);
    const fault = findMeshFault(toStl(reversed));
    expect(fault).not.toBeNull();
    expect(fault?.openEdges).toBe(0);
    expect(fault?.volume).toBeCloseTo(-1000, 3);
  });

  it('finds the edges of a box with one triangle turned the wrong way', () => {
    const triangles = boxTriangles();
    const [a, b, c] = triangles[0];
    triangles[0] = [a, c, b];
    expect(findMeshFault(toStl(triangles))?.openEdges).toBeGreaterThan(0);
  });

  it('joins points that are less than 0.0001 mm apart', () => {
    const triangles = boxTriangles().map((t, i) => (i % 2 === 0 ? shift(t, 0.00004, -0.00004) : t));
    expect(findMeshFault(toStl(triangles))).toBeNull();
  });

  it('keeps apart points that are more than 0.0001 mm apart', () => {
    const triangles = boxTriangles().map((t, i) => (i === 0 ? shift(t, 0.001, 0) : t));
    expect(findMeshFault(toStl(triangles))?.openEdges).toBeGreaterThan(0);
  });

  it('ignores a triangle with two equal points', () => {
    const triangles: Triangle[] = [...boxTriangles(), [CORNERS[0], CORNERS[0], CORNERS[6]]];
    expect(findMeshFault(toStl(triangles))).toBeNull();
  });

  it('leaves alone a buffer with no triangles to judge', () => {
    expect(findMeshFault(new ArrayBuffer(84))).toBeNull();
    expect(findMeshFault(new ArrayBuffer(10))).toBeNull();
  });
});

function shift([a, b, c]: Triangle, dx: number, dz: number): Triangle {
  const move = ([x, y, z]: Point): Point => [x + dx, y, z + dz];
  return [move(a), move(b), move(c)];
}
