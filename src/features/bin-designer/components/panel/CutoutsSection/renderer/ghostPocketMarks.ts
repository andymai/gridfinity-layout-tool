/**
 * What the ghost overlay draws for a proposed change, in board millimetres:
 * the pockets that arrive (added, or moved to where they end up), the way a
 * moved pocket travels, and the pockets that leave, each struck through.
 */

import type { Cutout } from '@/features/bin-designer/types';
import type { GhostPockets } from '@/features/bin-designer/store/ghostPockets';
import type { MeshAssetEntry } from '@/shared/generation/meshAsset';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import { getCutoutOutline } from '../cutoutOutline';

export interface GhostPoint {
  readonly x: number;
  readonly y: number;
}

/** One placed copy of a pocket: its outline first, then its islands. */
export type GhostShape = readonly (readonly GhostPoint[])[];

export interface GhostSegment {
  readonly from: GhostPoint;
  readonly to: GhostPoint;
}

export interface GhostMarks {
  /** Pockets the change adds, and moved pockets where they end up. */
  readonly arriving: readonly GhostShape[];
  /** Each moved pocket's way, from the middle of where it stands to the middle of where it ends up. */
  readonly moves: readonly GhostSegment[];
  /** Pockets the change removes, as they stand. */
  readonly leaving: readonly GhostShape[];
  /** A line struck across each removed pocket, corner to corner. */
  readonly strikes: readonly GhostSegment[];
}

/** A move shorter than this, in mm, is a turn or a reshape in place: no way is drawn. */
const MIN_MOVE_MM = 1;

type MeshAssets = Readonly<Record<string, MeshAssetEntry>> | undefined;

function shapesOf(cutout: Cutout, meshAssets: MeshAssets): GhostShape[] {
  return expandCutoutArray(cutout).flatMap((copy): GhostShape[] => {
    const rings = getCutoutOutline(copy, meshAssets);
    if (!rings || rings.length === 0) return [];
    // A mesh imprint's rings are separate parts; a path's are its outline and islands.
    return copy.shape === 'mesh' ? rings.map((ring) => [ring]) : [rings];
  });
}

function bounds(shapes: readonly GhostShape[]) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const shape of shapes) {
    for (const p of shape[0] ?? []) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

const middle = (b: { minX: number; minY: number; maxX: number; maxY: number }): GhostPoint => ({
  x: (b.minX + b.maxX) / 2,
  y: (b.minY + b.maxY) / 2,
});

/**
 * The marks for `ghosts` over `cutouts`, the pockets on the board now. A moved
 * or removed id that is not on the board draws no way and no strike; null
 * when nothing is left to draw.
 */
export function ghostPocketMarks(
  ghosts: GhostPockets,
  cutouts: readonly Cutout[],
  meshAssets?: MeshAssets
): GhostMarks | null {
  const byId = new Map(cutouts.map((c) => [c.id, c]));
  const arriving = [...ghosts.added, ...ghosts.moved].flatMap((c) => shapesOf(c, meshAssets));

  const moves: GhostSegment[] = [];
  for (const destination of ghosts.moved) {
    const origin = byId.get(destination.id);
    const from = origin && bounds(shapesOf(origin, meshAssets));
    const to = bounds(shapesOf(destination, meshAssets));
    if (!from || !to) continue;
    const a = middle(from);
    const b = middle(to);
    if (Math.hypot(b.x - a.x, b.y - a.y) >= MIN_MOVE_MM) moves.push({ from: a, to: b });
  }

  const leaving: GhostShape[] = [];
  const strikes: GhostSegment[] = [];
  for (const id of ghosts.removed) {
    const cutout = byId.get(id);
    if (!cutout) continue;
    const shapes = shapesOf(cutout, meshAssets);
    const box = bounds(shapes);
    if (!box) continue;
    leaving.push(...shapes);
    strikes.push({ from: { x: box.minX, y: box.minY }, to: { x: box.maxX, y: box.maxY } });
  }

  if (arriving.length === 0 && leaving.length === 0) return null;
  return { arriving, moves, leaving, strikes };
}
