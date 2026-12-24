import type { FaceGroupData } from '@/shared/types/generation';
import type { Bound } from './partGround';
import type { BinPart } from './partRegions';
import { placeFor } from './partRegions';

export interface TaggedMesh {
  readonly vertices: Float32Array;
  readonly indices: Uint32Array;
  readonly faceGroups?: readonly FaceGroupData[] | null;
}

export function tagOfTriangle({ faceGroups }: TaggedMesh, triangle: number): number | null {
  const at = triangle * 3;
  return faceGroups?.find(({ start, count }) => at >= start && at < start + count)?.tag ?? null;
}

type Corner = readonly [x: number, y: number, z: number];

const distanceTo = ([nx, ny, nz, d]: Bound, [x, y, z]: Corner): number =>
  nx * x + ny * y + nz * z + d;

function clipCorners(corners: readonly Corner[], bound: Bound): readonly Corner[] {
  const kept: Corner[] = [];
  corners.forEach((to, i) => {
    const from = corners[(i + corners.length - 1) % corners.length];
    const before = distanceTo(bound, from);
    const after = distanceTo(bound, to);
    if (before >= 0 !== after >= 0) {
      const t = before / (before - after);
      kept.push([
        from[0] + (to[0] - from[0]) * t,
        from[1] + (to[1] - from[1]) * t,
        from[2] + (to[2] - from[2]) * t,
      ]);
    }
    if (after >= 0) kept.push(to);
  });
  return kept;
}

/** Three corners a triangle, nine numbers each. `cut` keeps only what a cut view shows. */
export function partSurface(
  mesh: TaggedMesh,
  part: BinPart,
  parts: readonly BinPart[],
  cut: Bound | null = null
): Float32Array {
  const { vertices, indices, faceGroups } = mesh;
  const out: number[] = [];
  const corner = (index: number): Corner => [
    vertices[index * 3],
    vertices[index * 3 + 1],
    vertices[index * 3 + 2],
  ];
  const take = (start: number, count: number, tag: number | null): void => {
    const place = placeFor(part, tag, parts);
    const pieces = cut ? place.map((bounds) => [...bounds, cut]) : place;
    for (let i = start; i < start + count; i += 3) {
      const triangle = [corner(indices[i]), corner(indices[i + 1]), corner(indices[i + 2])];
      for (const bounds of pieces) {
        if (bounds.some((bound) => triangle.every((c) => distanceTo(bound, c) < 0))) continue;
        const kept = bounds.reduce<readonly Corner[]>(clipCorners, triangle);
        for (let k = 2; k < kept.length; k++) out.push(...kept[0], ...kept[k - 1], ...kept[k]);
      }
    }
  };
  if (faceGroups) {
    for (const { start, count, tag } of faceGroups) take(start, count, tag);
  } else {
    take(0, indices.length, null);
  }
  return Float32Array.from(out);
}

const ALL_OF_IT: BinPart = { kind: 'body', key: 'body', place: [[]] };

/** All of a mesh that a cut view shows. */
export const wholeSurface = (mesh: TaggedMesh, cut: Bound | null): Float32Array =>
  partSurface(mesh, ALL_OF_IT, [ALL_OF_IT], cut);

/** Corners this close are one corner. */
const SAME_CORNER = 1e3;
/** Off the round numbers of a design, so that noise does not part what lies on one line. */
const LINE_GRID_MM = 0.02;
const LINE_GRID_SHIFT = 0.137;
const SHORTEST_MM = 1e-3;
/** Faces that turn by more than this meet in an edge to draw. */
const CREASE_COS = Math.cos((30 * Math.PI) / 180);

interface Edge {
  readonly from: Corner;
  readonly to: Corner;
  readonly normal: Corner;
}

const dot = (a: Corner, b: Corner): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const folds = (a: Edge, b: Edge): boolean => dot(a.normal, b.normal) < CREASE_COS;

/** The line that an edge lies on, and its two ends along it. */
function lineOf({ from, to }: Edge): { key: string; along: Corner; start: number; end: number } {
  const size = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  const raw = [0, 1, 2].map((k) => (to[k] - from[k]) / size);
  const sign = (raw.find((v) => Math.abs(v) > 1e-3) ?? 1) < 0 ? -1 : 1;
  const along: Corner = [raw[0] * sign, raw[1] * sign, raw[2] * sign];
  const [a, b] = [dot(from, along), dot(to, along)];
  const foot = from.map((v, k) => Math.round((v - a * along[k]) / LINE_GRID_MM + LINE_GRID_SHIFT));
  const heading = along.map((v) => Math.round(v * 100 + LINE_GRID_SHIFT));
  return { key: [...heading, ...foot].join(), along, start: Math.min(a, b), end: Math.max(a, b) };
}

/**
 * What is left of edges that no other edge matches from end to end. Pieces cut
 * at different places meet along a line all the same, so along each line only
 * the stretches with one face, or with a fold, are drawn.
 */
function openStretches(edges: readonly Edge[]): number[] {
  const lines = new Map<string, { readonly edge: Edge; start: number; end: number }[]>();
  for (const edge of edges) {
    const { key, start, end } = lineOf(edge);
    const line = lines.get(key);
    if (line) line.push({ edge, start, end });
    else lines.set(key, [{ edge, start, end }]);
  }
  const out: number[] = [];
  for (const line of lines.values()) {
    const { from: base } = line[0].edge;
    const { along } = lineOf(line[0].edge);
    const at = dot(base, along);
    const stops = line.flatMap(({ start, end }) => [start, end]).sort((a, b) => a - b);
    for (let i = 1; i < stops.length; i++) {
      const [start, end] = [stops[i - 1], stops[i]];
      if (end - start < SHORTEST_MM) continue;
      const middle = (start + end) / 2;
      const here = line.filter((each) => each.start < middle && each.end > middle);
      const flat = here.length > 1 && !here.some(({ edge }) => folds(here[0].edge, edge));
      if (here.length === 0 || flat) continue;
      for (const t of [start, end]) out.push(...base.map((v, k) => v + along[k] * (t - at)));
    }
  }
  return out;
}

/** Pairs of points, for line segments. */
export function surfaceOutline(surface: Float32Array): Float32Array {
  const edges = new Map<string, { readonly edge: Edge; faces: number; folded: boolean }>();
  const cornerAt = (i: number): Corner => [surface[i], surface[i + 1], surface[i + 2]];
  const keyOf = (corner: Corner): string => corner.map((v) => Math.round(v * SAME_CORNER)).join();
  for (let t = 0; t < surface.length; t += 9) {
    const corners = [cornerAt(t), cornerAt(t + 3), cornerAt(t + 6)];
    const [a, b, c] = corners;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const size = Math.hypot(...n);
    if (size < 1e-9) continue;
    const normal: Corner = [n[0] / size, n[1] / size, n[2] / size];
    const keys = corners.map(keyOf);
    for (let k = 0; k < 3; k++) {
      const next = (k + 1) % 3;
      if (keys[k] === keys[next]) continue;
      const key = [keys[k], keys[next]].sort().join('|');
      const edge: Edge = { from: corners[k], to: corners[next], normal };
      const known = edges.get(key);
      if (!known) {
        edges.set(key, { edge, faces: 1, folded: false });
        continue;
      }
      known.faces++;
      if (folds(known.edge, edge)) known.folded = true;
    }
  }
  const all = [...edges.values()];
  const folded = all.flatMap(({ edge, folded: isFold }) =>
    isFold ? [...edge.from, ...edge.to] : []
  );
  const open = all.flatMap(({ edge, faces }) => (faces === 1 ? [edge] : []));
  return Float32Array.from([...folded, ...openStretches(open)]);
}
