import { planFlatPartSeams } from '@/shared/utils/flatPartSeams';
import type { DividerBedFit } from '@/shared/utils/dividerJoint';
import { faceNormals, splitByPlane } from '@/features/bin-designer/utils/lipSeamSplitter';

export interface LidPreviewMesh {
  readonly vertices: Float32Array;
  readonly indices: Uint32Array;
}

export interface LidPreviewPart {
  readonly col: number;
  readonly row: number;
  readonly cols: number;
  readonly rows: number;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
}

const EPS = 1e-7;

function cellOf(value: number, seams: readonly number[]): number {
  let i = 0;
  while (i < seams.length && value > seams[i] + EPS) i++;
  return i;
}

interface Segment {
  readonly u0: number;
  readonly z0: number;
  readonly u1: number;
  readonly z1: number;
}

function crossSection(v: Float32Array, idx: Uint32Array, axis: 0 | 1, c: number): Segment[] {
  const u = axis === 0 ? 1 : 0;
  const hi = c + EPS;
  const segments: Segment[] = [];
  for (let t = 0; t < idx.length; t += 3) {
    const pts: number[][] = [];
    for (let k = 0; k < 3; k++) {
      const a = idx[t + k] * 3;
      const b = idx[t + ((k + 1) % 3)] * 3;
      if (v[a + axis] <= hi === v[b + axis] <= hi) continue;
      const [p, q] = v[a + axis] < v[b + axis] ? [a, b] : [b, a];
      const s = (c - v[p + axis]) / (v[q + axis] - v[p + axis]);
      pts.push([v[p + u] + (v[q + u] - v[p + u]) * s, v[p + 2] + (v[q + 2] - v[p + 2]) * s]);
    }
    if (pts.length === 2) {
      segments.push({ u0: pts[0][0], z0: pts[0][1], u1: pts[1][0], z1: pts[1][1] });
    }
  }
  return segments;
}

function uAt(s: Segment, z: number): number {
  return s.u0 + ((s.u1 - s.u0) * (z - s.z0)) / (s.z1 - s.z0);
}

function fillSection(segments: readonly Segment[]): number[][] {
  const zs = [...new Set(segments.flatMap((s) => [s.z0, s.z1]))].sort((a, b) => a - b);
  const levels: number[] = [];
  for (const z of zs)
    if (levels.length === 0 || z - levels[levels.length - 1] > 1e-6) levels.push(z);

  const quads: number[][] = [];
  for (let i = 0; i + 1 < levels.length; i++) {
    const zb = levels[i];
    const zt = levels[i + 1];
    const zm = (zb + zt) / 2;
    const spanning = segments
      .filter((s) => Math.min(s.z0, s.z1) < zm && Math.max(s.z0, s.z1) > zm)
      .sort((a, b) => uAt(a, zm) - uAt(b, zm));
    for (let k = 0; k + 1 < spanning.length; k += 2) {
      const l = spanning[k];
      const r = spanning[k + 1];
      quads.push([uAt(l, zb), uAt(r, zb), uAt(r, zt), uAt(l, zt), zb, zt]);
    }
  }
  return quads;
}

function capTriangles(quads: readonly number[][], axis: 0 | 1, c: number): number[][] {
  const point = (u: number, z: number): number[] => (axis === 0 ? [c, u, z] : [u, c, z]);
  const tris: number[][] = [];
  for (const [lb, rb, rt, lt, zb, zt] of quads) {
    const a = point(lb, zb);
    const b = point(rb, zb);
    const d = point(rt, zt);
    const e = point(lt, zt);
    if (rb - lb > EPS) tris.push([...a, ...b, ...d]);
    if (rt - lt > EPS) tris.push([...a, ...d, ...e]);
  }
  return tris;
}

function facing(tri: readonly number[], axis: 0 | 1, outward: 1 | -1): number[] {
  const u = axis === 0 ? 1 : 0;
  const du1 = tri[3 + u] - tri[u];
  const dz1 = tri[5] - tri[2];
  const du2 = tri[6 + u] - tri[u];
  const dz2 = tri[8] - tri[2];
  const cross = axis === 0 ? du1 * dz2 - dz1 * du2 : dz1 * du2 - du1 * dz2;
  if (Math.sign(cross) === outward) return [...tri];
  return [...tri.slice(0, 3), ...tri.slice(6, 9), ...tri.slice(3, 6)];
}

export function lidPreviewParts(
  mesh: LidPreviewMesh,
  fit: DividerBedFit | undefined
): LidPreviewPart[] {
  if (!fit || mesh.vertices.length === 0 || mesh.indices.length === 0) return [];

  const v = mesh.vertices;
  let xMin = Infinity;
  let xMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;
  for (let i = 0; i < v.length; i += 3) {
    xMin = Math.min(xMin, v[i]);
    xMax = Math.max(xMax, v[i]);
    yMin = Math.min(yMin, v[i + 1]);
    yMax = Math.max(yMax, v[i + 1]);
  }

  const planned = planFlatPartSeams(xMax - xMin, yMax - yMin, fit);
  if (planned.x.length === 0 && planned.y.length === 0) return [];
  const centreX = (xMin + xMax) / 2;
  const centreY = (yMin + yMax) / 2;
  const seamsX = planned.x.map((x) => x + centreX);
  const seamsY = planned.y.map((y) => y + centreY);
  const cols = seamsX.length + 1;
  const rows = seamsY.length + 1;

  const buckets: number[][] = Array.from({ length: cols * rows }, () => []);
  const idx = mesh.indices;
  for (let t = 0; t < idx.length; t += 3) {
    const tri: number[] = [];
    for (let k = 0; k < 3; k++) {
      const o = idx[t + k] * 3;
      tri.push(v[o], v[o + 1], v[o + 2]);
    }
    let pieces: number[][] = [tri];
    for (const c of seamsX) pieces = splitByPlane(pieces, 0, c);
    for (const c of seamsY) pieces = splitByPlane(pieces, 1, c);
    for (const p of pieces) {
      const col = cellOf((p[0] + p[3] + p[6]) / 3, seamsX);
      const row = cellOf((p[1] + p[4] + p[7]) / 3, seamsY);
      buckets[row * cols + col].push(...p);
    }
  }

  seamsX.forEach((c, col) => {
    let caps = capTriangles(fillSection(crossSection(v, idx, 0, c)), 0, c);
    for (const s of seamsY) caps = splitByPlane(caps, 1, s);
    for (const tri of caps) {
      const row = cellOf((tri[1] + tri[4] + tri[7]) / 3, seamsY);
      buckets[row * cols + col].push(...facing(tri, 0, 1));
      buckets[row * cols + col + 1].push(...facing(tri, 0, -1));
    }
  });
  seamsY.forEach((c, row) => {
    let caps = capTriangles(fillSection(crossSection(v, idx, 1, c)), 1, c);
    for (const s of seamsX) caps = splitByPlane(caps, 0, s);
    for (const tri of caps) {
      const col = cellOf((tri[0] + tri[3] + tri[6]) / 3, seamsX);
      buckets[row * cols + col].push(...facing(tri, 1, 1));
      buckets[(row + 1) * cols + col].push(...facing(tri, 1, -1));
    }
  });

  const parts: LidPreviewPart[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const flat = buckets[row * cols + col];
      if (flat.length === 0) continue;
      const positions = new Float32Array(flat);
      parts.push({ col, row, cols, rows, positions, normals: faceNormals(positions) });
    }
  }
  return parts;
}
