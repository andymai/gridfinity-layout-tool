import { describe, expect, it } from 'vitest';
import type { StackMeshArrays } from './stackPrint';
import { rotateMeshInPlane } from './stackMeshRotation';

const VERTICES = [1, 2, 3, -4, 5, 6, 7, -8, 9];
const NORMALS = [0.5, 0.25, 1, -0.5, 0.75, -1, 0.125, -0.25, 2];
const EDGES = [10, 20, 30, -11, 21, -31];
const INDICES = [0, 1, 2];

function makeMesh(): StackMeshArrays {
  return {
    vertices: new Float32Array(VERTICES),
    normals: new Float32Array(NORMALS),
    indices: new Uint32Array(INDICES),
    edgeVertices: new Float32Array(EDGES),
  };
}

/** Adding 0 turns -0 into 0, which toEqual would otherwise tell apart. */
function values(array: Float32Array | Uint32Array): number[] {
  return Array.from(array, (v) => v + 0);
}

function mapPoints(flat: number[], fn: (x: number, y: number, z: number) => number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < flat.length; i += 3) {
    out.push(...fn(flat[i], flat[i + 1], flat[i + 2]).map((v) => v + 0));
  }
  return out;
}

const CASES: ReadonlyArray<{
  deg: 90 | 180 | 270;
  fn: (x: number, y: number, z: number) => number[];
}> = [
  { deg: 90, fn: (x, y, z) => [-y, x, z] },
  { deg: 180, fn: (x, y, z) => [-x, -y, z] },
  { deg: 270, fn: (x, y, z) => [y, -x, z] },
];

describe('rotateMeshInPlane', () => {
  it.each(CASES)('turns vertices, normals and edges by $deg degrees', ({ deg, fn }) => {
    const out = rotateMeshInPlane(makeMesh(), deg);

    expect(values(out.vertices)).toEqual(mapPoints(VERTICES, fn));
    expect(values(out.normals)).toEqual(mapPoints(NORMALS, fn));
    expect(values(out.edgeVertices)).toEqual(mapPoints(EDGES, fn));
  });

  it('gives the input back after four turns of 90 degrees', () => {
    let mesh = makeMesh();
    for (let i = 0; i < 4; i++) mesh = rotateMeshInPlane(mesh, 90);

    expect(values(mesh.vertices)).toEqual(VERTICES);
    expect(values(mesh.normals)).toEqual(NORMALS);
    expect(values(mesh.edgeVertices)).toEqual(EDGES);
    expect(values(mesh.indices)).toEqual(INDICES);
  });

  it('leaves the input arrays unchanged', () => {
    const input = makeMesh();
    for (const deg of [90, 180, 270] as const) rotateMeshInPlane(input, deg);

    expect(values(input.vertices)).toEqual(VERTICES);
    expect(values(input.normals)).toEqual(NORMALS);
    expect(values(input.edgeVertices)).toEqual(EDGES);
    expect(values(input.indices)).toEqual(INDICES);
  });

  it('copies the indices into a new array', () => {
    const input = makeMesh();
    const out = rotateMeshInPlane(input, 90);

    expect(out.indices).not.toBe(input.indices);
    expect(out.indices).toBeInstanceOf(Uint32Array);
    expect(values(out.indices)).toEqual(INDICES);
  });
});
