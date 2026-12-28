import { isErr } from '@/core/result';
import { parseSTLBinary } from '@/shared/generation/stlParser';

const TOLERANCE_MM = 0.0001;
const CELL_MM = 0.01;

/**
 * True when an edge of a binary STL does not have exactly one opposite edge, or
 * when its volume is zero or less. A file with no triangles gives false,
 * because the writers refuse an empty mesh.
 */
export function hasMeshFault(stl: ArrayBuffer): boolean {
  const parsed = parseSTLBinary(stl);
  if (isErr(parsed) || parsed.value.vertices.length === 0) return false;
  const { vertices } = parsed.value;
  const ids = pointIds(vertices);
  const count = ids.length;

  const edges = new Set<number>();
  let sixVolumes = 0;
  for (let i = 0; i < count; i += 3) {
    const [a, b, c] = [ids[i], ids[i + 1], ids[i + 2]];
    if (a === b || b === c || c === a) continue;
    for (const edge of [a * count + b, b * count + c, c * count + a]) {
      if (edges.has(edge)) return true;
      edges.add(edge);
    }
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = vertices.subarray(i * 3, i * 3 + 9);
    sixVolumes += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  for (const edge of edges) {
    if (!edges.has((edge % count) * count + Math.floor(edge / count))) return true;
  }
  return !(sixVolumes > 0);
}

/**
 * One number for each corner. A corner has the number of an earlier corner that
 * is within the tolerance. A cell lists the points in it or just outside of it.
 */
function pointIds(vertices: Float32Array): number[] {
  const cells = new Map<string, number[]>();
  const ids: number[] = [];
  for (let i = 0; i < vertices.length; i += 3) {
    const [x, y, z] = vertices.subarray(i, i + 3);
    const isNear = (p: number): boolean =>
      [x, y, z].every((mm, axis) => Math.abs(vertices[p * 3 + axis] - mm) <= TOLERANCE_MM);
    const id = cells.get(`${cellOf(x)},${cellOf(y)},${cellOf(z)}`)?.find(isNear);
    ids.push(id ?? i / 3);
    if (id !== undefined) continue;
    for (const cellX of cellsNear(x))
      for (const cellY of cellsNear(y))
        for (const cellZ of cellsNear(z)) {
          const cell = `${cellX},${cellY},${cellZ}`;
          cells.set(cell, [...(cells.get(cell) ?? []), i / 3]);
        }
  }
  return ids;
}

const cellOf = (mm: number): number => Math.floor(mm / CELL_MM);
const cellsNear = (mm: number): Set<number> =>
  new Set([cellOf(mm - TOLERANCE_MM), cellOf(mm + TOLERANCE_MM)]);
