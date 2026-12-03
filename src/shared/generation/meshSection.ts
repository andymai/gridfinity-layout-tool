/**
 * Kernel-free reads of an imprint tool's mesh, shared by the worker that cuts
 * the pocket and the editor that draws and checks it. The mesh is
 * origin-normalized by the importer: x, y and z each start at 0.
 */

/**
 * The pocket keeps the tool's relief below its lowest top-shoulder and fills
 * the silhouette flat above it, since a top-face recess cannot survive in a
 * pocket the tool lifts straight out of. The shoulder is sampled on a grid this
 * many cells across each axis.
 */
const SHOULDER_GRID = 72;

/** Drops the fill line below the shoulder, so sampling slop never raises it into a roof. */
const SHOULDER_MARGIN_MM = 1;

/** The opening is read this far under the surface, so a tool face lying in
 *  the surface plane cannot make the section ambiguous. */
export const OPENING_PROBE_MM = 0.01;

/**
 * The tool's lowest top-shoulder (mm): the minimum over the footprint of the
 * top-surface height, sampled on a {@link SHOULDER_GRID} raster. Filling the
 * silhouette from this height up removes every roof — nothing above a shoulder
 * can strand a floating boss — while the contoured relief BELOW it (the part a
 * straight-up lift actually clears) is preserved. Returns 0 when no cell is
 * sampled (degenerate mesh), which fills the whole pocket flat (safe).
 *
 * The mesh is origin-normalized by the importer, so z spans [0, sizeZ].
 */
export function minTopShoulder(positions: Float32Array, indices: Uint32Array): number {
  const N = SHOULDER_GRID;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    minX = Math.min(minX, positions[i]);
    maxX = Math.max(maxX, positions[i]);
    minY = Math.min(minY, positions[i + 1]);
    maxY = Math.max(maxY, positions[i + 1]);
  }
  const spanX = maxX - minX || 1;
  const spanY = maxY - minY || 1;
  const cellTop = new Float32Array(N * N).fill(-Infinity);
  // `| 0` truncates toward zero; (v - m) is always ≥ 0 here, so it equals floor.
  const cellIndex = (v: number, s: number, m: number): number =>
    Math.max(0, (((v - m) / s) * N) | 0);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t] * 3;
    const b = indices[t + 1] * 3;
    const c = indices[t + 2] * 3;
    // Sample every grid centre inside the triangle's XY bounds, keeping the
    // highest interpolated surface height per cell (the top there).
    const cx0 = cellIndex(Math.min(positions[a], positions[b], positions[c]), spanX, minX);
    const cx1 = Math.min(
      N - 1,
      cellIndex(Math.max(positions[a], positions[b], positions[c]), spanX, minX)
    );
    const cy0 = cellIndex(
      Math.min(positions[a + 1], positions[b + 1], positions[c + 1]),
      spanY,
      minY
    );
    const cy1 = Math.min(
      N - 1,
      cellIndex(Math.max(positions[a + 1], positions[b + 1], positions[c + 1]), spanY, minY)
    );
    for (let cy = cy0; cy <= cy1; cy++) {
      const py = minY + ((cy + 0.5) / N) * spanY;
      for (let cx = cx0; cx <= cx1; cx++) {
        const px = minX + ((cx + 0.5) / N) * spanX;
        const z = triangleTopZ(px, py, positions, a, b, c);
        if (!Number.isNaN(z)) {
          const idx = cy * N + cx;
          if (z > cellTop[idx]) cellTop[idx] = z;
        }
      }
    }
  }
  let shoulder = Infinity;
  for (let i = 0; i < cellTop.length; i++) {
    if (cellTop[i] > -Infinity && cellTop[i] < shoulder) shoulder = cellTop[i];
  }
  return Number.isFinite(shoulder) ? shoulder : 0;
}

/** Barycentric-interpolated surface z at (px,py) inside triangle (a,b,c), or
 *  NaN when the point falls outside it. */
function triangleTopZ(
  px: number,
  py: number,
  p: Float32Array,
  a: number,
  b: number,
  c: number
): number {
  const d = (p[b + 1] - p[c + 1]) * (p[a] - p[c]) + (p[c] - p[b]) * (p[a + 1] - p[c + 1]);
  if (d === 0) return NaN;
  const l1 = ((p[b + 1] - p[c + 1]) * (px - p[c]) + (p[c] - p[b]) * (py - p[c + 1])) / d;
  const l2 = ((p[c + 1] - p[a + 1]) * (px - p[c]) + (p[a] - p[c]) * (py - p[c + 1])) / d;
  const l3 = 1 - l1 - l2;
  if (l1 < -0.001 || l2 < -0.001 || l3 < -0.001) return NaN;
  return l1 * p[a + 2] + l2 * p[b + 2] + l3 * p[c + 2];
}

/**
 * The height above the tool's floor from which the pocket fills its
 * clearance-grown silhouette flat. Growing the tool lifts its shoulders by the
 * clearance too.
 */
export function shoulderFillHeight(topShoulder: number, sizeZ: number, clearance: number): number {
  return Math.max(0, Math.min(topShoulder + clearance - SHOULDER_MARGIN_MM, sizeZ + clearance));
}

/** A closed loop of (x, y) points in mm, its first point not repeated at the end. */
export type SectionLoop = [number, number][];

/**
 * The closed loops where the plane z = `at` cuts the mesh. A vertex on the
 * plane counts as below it, so a face lying in the plane adds nothing. Each
 * point sits on a mesh edge, and the two triangles on that edge name it by the
 * same pair of vertices, so the loops close without matching coordinates.
 */
export function sliceMesh(
  positions: Float32Array,
  indices: Uint32Array,
  at: number
): SectionLoop[] {
  const vertexCount = positions.length / 3;
  const points = new Map<number, [number, number]>();
  const links = new Map<number, number[]>();
  const crossing = (i: number, j: number): number => {
    const lo = Math.min(i, j);
    const hi = Math.max(i, j);
    const key = lo * vertexCount + hi;
    if (!points.has(key)) {
      const zi = positions[i * 3 + 2];
      const t = (at - zi) / (positions[j * 3 + 2] - zi);
      points.set(key, [
        positions[i * 3] + t * (positions[j * 3] - positions[i * 3]),
        positions[i * 3 + 1] + t * (positions[j * 3 + 1] - positions[i * 3 + 1]),
      ]);
    }
    return key;
  };
  const link = (a: number, b: number): void => {
    links.set(a, [...(links.get(a) ?? []), b]);
    links.set(b, [...(links.get(b) ?? []), a]);
  };

  for (let t = 0; t < indices.length; t += 3) {
    const v = [indices[t], indices[t + 1], indices[t + 2]];
    const above = v.map((i) => positions[i * 3 + 2] > at);
    if (above[0] === above[1] && above[1] === above[2]) continue;
    const ends: number[] = [];
    for (let e = 0; e < 3; e++) {
      const f = (e + 1) % 3;
      if (above[e] !== above[f]) ends.push(crossing(v[e], v[f]));
    }
    link(ends[0], ends[1]);
  }

  const loops: SectionLoop[] = [];
  const seen = new Set<number>();
  for (const start of links.keys()) {
    if (seen.has(start)) continue;
    const loop: SectionLoop = [];
    let previous = -1;
    let current = start;
    while (!seen.has(current)) {
      seen.add(current);
      const point = points.get(current);
      if (point) loop.push(point);
      const next = (links.get(current) ?? []).find((n) => n !== previous && !seen.has(n));
      if (next === undefined) break;
      previous = current;
      current = next;
    }
    if (loop.length >= 3) loops.push(loop);
  }
  return loops;
}

/** A decoded tool and the shoulder its pocket fills flat above. */
export interface ToolShape {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
  readonly topShoulder: number;
  readonly sizeZ: number;
}

/**
 * The tool's outline where the pocket meets the surface, before the round
 * growth by clearance and entry edge: null where the cut reaches the height
 * the pocket fills flat from, so the silhouette is the opening. Below it, the
 * worker grows the tool by copies moved up and down by the clearance, so the
 * outline holds the tool's sections at the probe height and one clearance
 * above and below it.
 */
export function openingLoops(
  tool: ToolShape,
  cutDepth: number,
  clearance: number
): SectionLoop[] | null {
  const at = cutDepth - OPENING_PROBE_MM;
  if (at >= shoulderFillHeight(tool.topShoulder, tool.sizeZ, clearance)) return null;
  const heights = clearance > 0 ? [at - clearance, at, at + clearance] : [at];
  const loops = heights
    .filter((z) => z > 0 && z < tool.sizeZ)
    .flatMap((z) => sliceMesh(tool.positions, tool.indices, z));
  return loops.length > 0 ? loops : null;
}
