/**
 * Holes that narrow on their way down, for the direct mesh. Two that share space are
 * drawn as one: drawn apart they would take the same space out twice, which is no solid.
 */

import type { MeshBuilder } from './directMeshBuilder';

type Ring = ReadonlyArray<readonly [number, number]>;

/** How far a hole reaches from its axis at one depth, per direction. */
export type Reach = readonly number[];

/** A stretch of a hole, from its top down. */
export interface Stretch {
  readonly top: Reach;
  readonly zTop: number;
  readonly bottom: Reach;
  readonly zBottom: number;
}

/** Below this a face has no area. */
const MIN_FEATURE_MM = 1e-6;

function reachAt({ top, zTop, bottom, zBottom }: Stretch, z: number): Reach {
  const share = (zTop - z) / (zTop - zBottom);
  return top.map((r, i) => r + (bottom[i] - r) * share);
}

/** From the top down. */
function distinctDepths(depths: readonly number[]): number[] {
  return [...depths]
    .sort((p, q) => q - p)
    .filter((z, i, all) => i === 0 || all[i - 1] - z > MIN_FEATURE_MM);
}

/** One hole around the same axis that is as wide as the wider of the two. */
export function mergeHoles(a: readonly Stretch[], b: readonly Stretch[]): Stretch[] {
  const at = (hole: readonly Stretch[], middle: number, z: number): Reach | null => {
    const part = hole.find((p) => p.zTop > middle && p.zBottom < middle);
    return part ? reachAt(part, z) : null;
  };
  const levels = distinctDepths([...a, ...b].flatMap((part) => [part.zTop, part.zBottom]));

  return levels.slice(1).flatMap((zBottom, i): Stretch[] => {
    const zTop = levels[i];
    const middle = (zTop + zBottom) / 2;
    const wider = (z: number): Reach => {
      const [p, q] = [at(a, middle, z), at(b, middle, z)];
      return p && q ? p.map((r, k) => Math.max(r, q[k])) : (p ?? q ?? []);
    };
    const [aTop, bTop] = [at(a, middle, zTop), at(b, middle, zTop)];
    const [aBottom, bBottom] = [at(a, middle, zBottom), at(b, middle, zBottom)];
    // Where the holes swap places the outline has a corner, with ribs at another
    // depth in each direction.
    const corners =
      aTop && bTop && aBottom && bBottom
        ? aTop.flatMap((r, k) => {
            const [before, after] = [r - bTop[k], aBottom[k] - bBottom[k]];
            const share = before / (before - after);
            return before * after < 0 ? [zTop - (zTop - zBottom) * share] : [];
          })
        : [];
    const inside = corners.filter((z) => zTop - z > MIN_FEATURE_MM && z - zBottom > MIN_FEATURE_MM);
    const cuts = [zTop, ...distinctDepths(inside), zBottom];
    return cuts
      .slice(1)
      .map((z, k) => ({ top: wider(cuts[k]), zTop: cuts[k], bottom: wider(z), zBottom: z }));
  });
}

function ringAt(
  mb: MeshBuilder,
  [cx, cy]: readonly [number, number],
  z: number,
  reach: Reach,
  directions: Ring,
  facing: number
): number[] {
  return directions.map(([ux, uy], i) =>
    mb.pushVertex(cx + ux * reach[i], cy + uy * reach[i], z, 0, 0, facing)
  );
}

/** Horizontal lid of a hole, wound so its face points along `facing`. */
export function addHoleDisc(
  mb: MeshBuilder,
  axis: readonly [number, number],
  z: number,
  reach: Reach,
  facing: 1 | -1,
  directions: Ring
): void {
  const center = mb.pushVertex(axis[0], axis[1], z, 0, 0, facing);
  const rim = ringAt(mb, axis, z, reach, directions, facing);
  for (let i = 0; i < rim.length; i++) {
    const j = (i + 1) % rim.length;
    if (facing > 0) mb.pushTriangle(center, rim[i], rim[j]);
    else mb.pushTriangle(center, rim[j], rim[i]);
  }
}

/** Flat ring facing +Z, where a hole gets narrower at one depth. */
function addShoulder(
  mb: MeshBuilder,
  axis: readonly [number, number],
  z: number,
  above: Reach,
  below: Reach,
  directions: Ring
): void {
  const steps = above.map((r, i) => r - below[i] > MIN_FEATURE_MM);
  if (!steps.includes(true)) return;
  const outer = ringAt(mb, axis, z, above, directions, 1);
  const inner = ringAt(mb, axis, z, below, directions, 1);
  for (let i = 0; i < outer.length; i++) {
    const j = (i + 1) % outer.length;
    if (steps[j]) mb.pushTriangle(outer[i], outer[j], inner[j]);
    if (steps[i]) mb.pushTriangle(outer[i], inner[j], inner[i]);
  }
}

/** The walls of a hole and its floor, all seen from inside it. */
export function addHoleWalls(
  mb: MeshBuilder,
  axis: readonly [number, number],
  hole: readonly Stretch[],
  directions: Ring
): void {
  hole.forEach(({ top, zTop, bottom, zBottom }, i) => {
    if (i > 0) addShoulder(mb, axis, zTop, hole[i - 1].bottom, top, directions);
    const upper = ringAt(mb, axis, zTop, top, directions, 0);
    const lower = ringAt(mb, axis, zBottom, bottom, directions, 0);
    for (let k = 0; k < upper.length; k++) {
      const j = (k + 1) % upper.length;
      mb.pushQuad(upper[k], upper[j], lower[j], lower[k]);
    }
  });
  const last = hole[hole.length - 1];
  addHoleDisc(mb, axis, last.zBottom, last.bottom, 1, directions);
}
