import { describe, expect, it } from 'vitest';
import { buildSTLBuffer } from '@/shared/generation/export';
import { hasMeshFault } from '@/shared/generation/meshFault';
import { squareFrustum } from '@/test/meshFixtures';

type Triangle = readonly number[];

function closedBox(): Triangle[] {
  const { positions, indices } = squareFrustum(10, 10, 10);
  const corners = [...indices].map((i) => [...positions.subarray(i * 3, i * 3 + 3)]);
  return Array.from({ length: 12 }, (_, t) => corners.slice(t * 3, t * 3 + 3).flat());
}

function stlOf(triangles: readonly Triangle[]): ArrayBuffer {
  const vertices = new Float32Array(triangles.flat());
  return buildSTLBuffer(vertices, new Float32Array(vertices.length), 'test', {
    keepCollapsedTriangles: true,
  });
}

const reversed = (t: Triangle): Triangle => [...t.slice(0, 3), ...t.slice(6), ...t.slice(3, 6)];
const movedX = (t: Triangle, mm: number): Triangle => t.map((v, i) => (i % 3 === 0 ? v + mm : v));

const box = closedBox();
const [first, ...others] = box;
const boxOfNaN = box.map((t) => t.map((v, i) => (i % 3 === 0 && v === 0 ? NaN : v)));
const collapsed = [...first.slice(0, 6), ...first.slice(3, 6)];
const gap = [movedX(first, 0.00018), ...others];
const boxBeside = box.map((t) => t.map((v, i) => v + [0.00009, 20, 20][i % 3]));
const boxOnEdge = box.map((t) => t.map((v, i) => (i % 3 === 2 ? v : v + 10)));

describe('hasMeshFault', () => {
  it.each<[string, Triangle[], boolean]>([
    ['a closed box', box, false],
    ['a box with one absent triangle', others, true],
    ['a box with all triangles reversed', box.map(reversed), true],
    ['a box with one triangle reversed', [reversed(first), ...others], true],
    ['two boxes that share one edge', [...box, ...boxOnEdge], true],
    ['a box with coordinates that are not a number', boxOfNaN, true],
    ['a triangle 0.00009 mm from its place', [movedX(first, 0.00009), ...others], false],
    ['a triangle -0.00009 mm from its place', [movedX(first, -0.00009), ...others], false],
    ['a triangle 0.0002 mm from its place', [movedX(first, 0.0002), ...others], true],
    ['a gap, with a second box at a value between', [...gap, ...boxBeside], true],
    ['a triangle with two equal points', [...box, collapsed], false],
  ])('%s', (_name, triangles, fault) => {
    expect(hasMeshFault(stlOf(triangles))).toBe(fault);
  });

  it.each([10, 84])('does not judge a file of %d bytes, which has no triangles', (bytes) => {
    expect(hasMeshFault(new ArrayBuffer(bytes))).toBe(false);
  });
});
