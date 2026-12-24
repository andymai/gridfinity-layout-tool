/** The surface of one part of a bin, cut out of the bin's own mesh, and its outline. */

import type { FaceGroupData } from '@/shared/types/generation';
import type { BinPart, Bound } from './partRegions';
import { takesTag } from './partRegions';

export interface TaggedMesh {
  readonly vertices: Float32Array;
  readonly indices: Uint32Array;
  readonly faceGroups?: readonly FaceGroupData[] | null;
}

/** The tag of the face that a triangle belongs to, or null in a mesh without tags. */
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
  const pieces = cut ? part.pieces.map((bounds) => [...bounds, cut]) : part.pieces;
  const corner = (index: number): Corner => [
    vertices[index * 3],
    vertices[index * 3 + 1],
    vertices[index * 3 + 2],
  ];
  const take = (start: number, count: number): void => {
    for (let i = start; i < start + count; i += 3) {
      const triangle = [corner(indices[i]), corner(indices[i + 1]), corner(indices[i + 2])];
      for (const bounds of pieces) {
        if (bounds.some((bound) => triangle.every((c) => distanceTo(bound, c) < 0))) continue;
        const kept = bounds.reduce<readonly Corner[]>(clipCorners, triangle);
        for (let k = 2; k < kept.length; k++) out.push(...kept[0], ...kept[k - 1], ...kept[k]);
      }
    }
  };
  if (!faceGroups) {
    if (takesTag(part, null, parts)) take(0, indices.length);
  } else {
    for (const { start, count, tag } of faceGroups)
      if (takesTag(part, tag, parts)) take(start, count);
  }
  return Float32Array.from(out);
}

/** Corners this close are one corner. */
const SAME_CORNER = 1e3;
/** Faces that turn by more than this meet in an edge to draw. */
const CREASE_COS = Math.cos((30 * Math.PI) / 180);

/** Where the surface ends and where it folds, as pairs of points. */
export function surfaceOutline(surface: Float32Array): Float32Array {
  interface Edge {
    readonly ends: readonly number[];
    readonly normal: readonly number[];
    faces: number;
    folds: boolean;
  }
  const edges = new Map<string, Edge>();
  const keyOf = (at: number): string =>
    [0, 1, 2].map((k) => Math.round(surface[at + k] * SAME_CORNER)).join();
  for (let t = 0; t < surface.length; t += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = surface.subarray(t, t + 9);
    const n = [
      (by - ay) * (cz - az) - (bz - az) * (cy - ay),
      (bz - az) * (cx - ax) - (bx - ax) * (cz - az),
      (bx - ax) * (cy - ay) - (by - ay) * (cx - ax),
    ];
    const size = Math.hypot(...n);
    if (size < 1e-9) continue;
    const normal = n.map((v) => v / size);
    const keys = [keyOf(t), keyOf(t + 3), keyOf(t + 6)];
    for (let k = 0; k < 3; k++) {
      const [from, to] = [k, (k + 1) % 3];
      if (keys[from] === keys[to]) continue;
      const key = [keys[from], keys[to]].sort().join('|');
      const known = edges.get(key);
      if (known) {
        known.faces++;
        const cos = known.normal.reduce((sum, v, i) => sum + v * normal[i], 0);
        if (cos < CREASE_COS) known.folds = true;
        continue;
      }
      const ends = [from, to].flatMap((c) => [...surface.subarray(t + c * 3, t + c * 3 + 3)]);
      edges.set(key, { ends, normal, faces: 1, folds: false });
    }
  }
  const drawn = [...edges.values()].filter(({ faces, folds }) => faces === 1 || folds);
  return Float32Array.from(drawn.flatMap(({ ends }) => ends));
}
