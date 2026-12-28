import { isErr } from '@/core/result';
import { parseSTLBinary } from '@/shared/generation/stlParser';

const TOLERANCE_MM = 0.0001;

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

/** One number for each corner. Corners at the same point have the same number. */
function pointIds(vertices: Float32Array): Float64Array {
  const count = vertices.length / 3;
  const ids = new Float64Array(count);
  for (let axis = 0; axis < 3; axis++) {
    const groups = groupNearValues(vertices.filter((_, i) => i % 3 === axis));
    const seen = new Map<number, number>();
    for (let i = 0; i < count; i++) {
      const key = ids[i] * count + (groups.get(vertices[i * 3 + axis]) ?? 0);
      const id = seen.get(key) ?? seen.size;
      seen.set(key, id);
      ids[i] = id;
    }
  }
  return ids;
}

// A group ends only at a gap that is wider than the tolerance. A grid would
// part two near values that lie on the two sides of a grid line.
function groupNearValues(values: Float32Array): Map<number, number> {
  const groups = new Map<number, number>();
  let group = 0;
  values.sort().forEach((value, i, sorted) => {
    if (i > 0 && value - sorted[i - 1] > TOLERANCE_MM) group++;
    groups.set(value, group);
  });
  return groups;
}
