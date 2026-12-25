import type { CutPlaneEquation } from '../cutView/cutPlacement';

/** Inside where `nx·x + ny·y + nz·z + d >= 0`, in mm in the frame of the mesh. */
export type Bound = readonly [nx: number, ny: number, nz: number, d: number];

/** The side that a cut keeps, for a mesh that the scene lifts. */
export function boundOf({ normal, constant }: CutPlaneEquation, liftMm: number): Bound {
  return [normal.x, normal.y, normal.z, constant + normal.z * liftMm];
}

/** Within all of its bounds, so it is convex. */
export type Piece = readonly Bound[];
export type Place = readonly Piece[];

export type Corner = readonly [x: number, y: number, z: number];

export interface SurfaceMesh {
  readonly vertices: Float32Array;
  readonly indices: Uint32Array;
}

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

/** Adds what a place keeps of `count` corners of the mesh, with nine numbers a triangle. */
export function clipInto(
  out: number[],
  { vertices, indices }: SurfaceMesh,
  place: Place,
  start = 0,
  count = indices.length
): void {
  const corner = (index: number): Corner => [
    vertices[index * 3],
    vertices[index * 3 + 1],
    vertices[index * 3 + 2],
  ];
  for (let i = start; i < start + count; i += 3) {
    const triangle = [corner(indices[i]), corner(indices[i + 1]), corner(indices[i + 2])];
    for (const bounds of place) {
      if (bounds.some((bound) => triangle.every((c) => distanceTo(bound, c) < 0))) continue;
      const kept = bounds.reduce<readonly Corner[]>(clipCorners, triangle);
      for (let k = 2; k < kept.length; k++) out.push(...kept[0], ...kept[k - 1], ...kept[k]);
    }
  }
}

export const within = (place: Place, bound: Bound | null): Place =>
  bound ? place.map((bounds) => [...bounds, bound]) : place;

export function clippedSurface(mesh: SurfaceMesh, place: Place): Float32Array {
  const out: number[] = [];
  clipInto(out, mesh, place);
  return Float32Array.from(out);
}

export function joinSurfaces(surfaces: readonly Float32Array[]): Float32Array {
  if (surfaces.length === 1) return surfaces[0];
  const all = new Float32Array(surfaces.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const surface of surfaces) {
    all.set(surface, at);
    at += surface.length;
  }
  return all;
}
