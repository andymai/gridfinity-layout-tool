import type { CutPlaneEquation } from './cutPlacement';

type Indices = ArrayLike<number> | null;

/**
 * Where a triangle mesh meets a plane, as `[ax,ay,az, bx,by,bz, ...]` segments:
 * the layout of the worker's `edgeVertices`.
 */
export function sliceMesh(
  positions: ArrayLike<number>,
  indices: Indices,
  plane: CutPlaneEquation
): number[] {
  const { x: nx, y: ny, z: nz } = plane.normal;
  const c = plane.constant;
  const out: number[] = [];
  const count = indices ? indices.length : positions.length / 3;
  const vertex = [0, 0, 0];
  const side = [0, 0, 0];

  const cross = (from: number, to: number): void => {
    // Both triangles on an edge must land on the same point, so the edge always
    // runs from its kept end.
    const [a, b] = side[from] >= 0 ? [from, to] : [to, from];
    const t = side[a] / (side[a] - side[b]);
    const p = vertex[a];
    const q = vertex[b];
    for (let k = 0; k < 3; k++) {
      out.push(positions[p + k] + t * (positions[q + k] - positions[p + k]));
    }
  };

  for (let i = 0; i + 2 < count; i += 3) {
    let kept = 0;
    for (let k = 0; k < 3; k++) {
      const v = (indices ? indices[i + k] : i + k) * 3;
      vertex[k] = v;
      side[k] = positions[v] * nx + positions[v + 1] * ny + positions[v + 2] * nz + c;
      if (side[k] >= 0) kept++;
    }
    if (kept === 0 || kept === 3) continue;
    const alone = side.findIndex((s) => s >= 0 === (kept === 1));
    cross(alone, (alone + 1) % 3);
    cross(alone, (alone + 2) % 3);
  }
  return out;
}

const KEY_PER_MM = 1000;
const STRAIGHT_SINE = 1e-3;

/**
 * Joins the pieces that tessellation cuts a straight run into, so the ends that
 * are left are real corners.
 */
export function mergeStraightRuns(segments: ArrayLike<number>): Float32Array {
  const count = Math.floor(segments.length / 6);
  const at = (s: number, end: 0 | 1): number => s * 6 + end * 3;
  const keyOf = (o: number): string =>
    [0, 1, 2].map((k) => Math.round(segments[o + k] * KEY_PER_MM)).join();
  const keys: string[] = [];
  const meeting = new Map<string, number[]>();
  for (let s = 0; s < count; s++) {
    for (const end of [0, 1] as const) {
      const key = keyOf(at(s, end));
      keys.push(key);
      const here = meeting.get(key);
      if (here) here.push(s);
      else meeting.set(key, [s]);
    }
  }

  const direction = (s: number): [number, number, number] => {
    const a = at(s, 0);
    const d = [0, 1, 2].map((k) => segments[a + 3 + k] - segments[a + k]);
    const length = Math.hypot(d[0], d[1], d[2]) || 1;
    return [d[0] / length, d[1] / length, d[2] / length];
  };
  const parallel = (s: number, t: number): boolean => {
    const u = direction(s);
    const v = direction(t);
    return (
      Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) <
      STRAIGHT_SINE
    );
  };

  const used = new Uint8Array(count);
  const merged: number[] = [];
  for (let s = 0; s < count; s++) {
    if (used[s] || keys[s * 2] === keys[s * 2 + 1]) continue;
    used[s] = 1;
    const ends = [at(s, 0), at(s, 1)];
    for (const side of [0, 1] as const) {
      let key = keys[s * 2 + side];
      let from = s;
      for (;;) {
        const here = meeting.get(key) ?? [];
        const next = here.length === 2 ? here[0] + here[1] - from : -1;
        if (next < 0 || used[next] || !parallel(s, next)) break;
        used[next] = 1;
        const far = keys[next * 2] === key ? 1 : 0;
        ends[side] = at(next, far);
        key = keys[next * 2 + far];
        from = next;
      }
    }
    for (const o of ends) merged.push(segments[o], segments[o + 1], segments[o + 2]);
  }
  return Float32Array.from(merged);
}
