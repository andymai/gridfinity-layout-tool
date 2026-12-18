import type { Cutout, CutoutShape } from '@/shared/types/bin';
import { isCradle, resolveCutoutLeanDeg } from '@/shared/types/bin';
import { cutterDepth } from './cutoutDepth';
import { shallowerDepth } from './cutoutSplit';
import { cutterSections } from './leanedOpening';

export interface CutExtent {
  readonly w: number;
  readonly d: number;
}

export interface CutSize {
  /** The wall below any entry edge, clearance included. */
  readonly wall: CutExtent;
  /** Where the entry edge meets the surface; null without one, or on a lean. */
  readonly rim: CutExtent | null;
}

// A mesh imprint grows by a 3D offset and a knife slot by its own width rule,
// so the outlines below do not give their size.
const SIZED_SHAPES: readonly CutoutShape[] = [
  'rectangle',
  'circle',
  'polygon',
  'slot',
  'trapezoid',
  'path',
];

function extent(ring: readonly (readonly [number, number])[]): CutExtent {
  const xs = ring.map(([x]) => x);
  const ys = ring.map(([, y]) => y);
  return {
    w: Math.max(...xs) - Math.min(...xs),
    d: Math.max(...ys) - Math.min(...ys),
  };
}

/**
 * The size a pocket is cut to in a fill `fillDepthMm` deep, in its own
 * unturned frame, from the sections the worker lofts. A leaning pocket's rim
 * stretches across the lean on the surface, so it has no single rim size.
 */
export function cutoutCutSize(cutout: Cutout, fillDepthMm: number): CutSize | null {
  if (!SIZED_SHAPES.includes(cutout.shape) || isCradle(cutout)) return null;
  const depth = cutterDepth(cutout, shallowerDepth(cutout), fillDepthMm);
  if (depth <= 0) return null;
  const s = cutterSections(cutout, depth);
  if (!s || s.wall.length === 0) return null;
  const rim = s.chamfer > 0 && resolveCutoutLeanDeg(cutout) === 0 ? extent(s.rim) : null;
  return { wall: extent(s.wall), rim };
}
