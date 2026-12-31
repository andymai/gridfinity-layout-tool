import { describe, expect, it } from 'vitest';
import { stlFromMesh } from './taggedStl';

const TRIANGLES = 80;

describe('stlFromMesh', () => {
  it('drops a collapsed triangle, and moves the face groups with it', () => {
    const mesh = {
      positions: Float32Array.from([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10]),
      normals: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
      indices: Uint32Array.from([0, 1, 1, 0, 1, 2, 0, 1, 3]),
      faceGroups: [
        { start: 0, count: 6, tag: 1 },
        { start: 6, count: 3, tag: 2 },
      ],
    };
    const { data, faceGroups } = stlFromMesh(mesh, 'part');
    expect(new DataView(data).getUint32(TRIANGLES, true)).toBe(2);
    expect(faceGroups).toEqual([
      { start: 0, count: 3, tag: 1 },
      { start: 3, count: 3, tag: 2 },
    ]);
  });
});
