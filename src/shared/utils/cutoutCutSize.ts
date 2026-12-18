import type { BinParams, Cutout, CutoutShape } from '@/shared/types/bin';
import { DEFAULT_GROUP_OP, isCradle, resolveCutoutLeanDeg } from '@/shared/types/bin';
import { isCopyOf } from './cutoutArray';
import { cutsCavityTool } from './cutoutCutPlan';
import { THROUGH_CUT_MARGIN_MM, cutoutDepthFrame, cutterDepth, isThroughCut } from './cutoutDepth';
import { shallowerDepth } from './cutoutSplit';
import { cutterSections } from './leanedOpening';
import type { NestedOpeningPlan } from './nestedCutoutOpenings';
import { pathCutoutOutline } from './pathCutoutOutline';

export interface CutExtent {
  readonly w: number;
  readonly d: number;
}

export interface CutSize {
  /** The wall below any entry edge, clearance included. */
  readonly wall: CutExtent;
  /** Where the entry edge meets the surface, or null when no single rim does. */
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

/** Rims closer than this to the wall are the same size at two decimals. */
const SAME_MM = 0.005;

function extent(ring: readonly (readonly [number, number])[]): CutExtent {
  const xs = ring.map(([x]) => x);
  const ys = ring.map(([, y]) => y);
  return {
    w: Math.max(...xs) - Math.min(...xs),
    d: Math.max(...ys) - Math.min(...ys),
  };
}

/** A subtract, intersect or exclude group shapes its members, so a member is not a hole of its own. */
function cutsAsItsOwnHole(cutout: Cutout, cutouts: readonly Cutout[]): boolean {
  if (cutout.groupId === null) return true;
  const first = cutouts.find((c) => c.groupId === cutout.groupId && cutsCavityTool(c)) ?? cutout;
  return (first.groupOp ?? DEFAULT_GROUP_OP) === 'union';
}

/** Whether a copy of the pocket opens onto the floor of a pocket around it, below the surface. */
function opensOntoAFloor(nested: NestedOpeningPlan, id: string): boolean {
  return (
    [...nested.sunk.keys()].some((key) => isCopyOf(key, id)) ||
    nested.flares.some((flare) => flare.ownerId === id)
  );
}

/**
 * The size a pocket is cut to in its own unturned frame, from the sections the
 * worker lofts at the depth it cuts. `nested` is the worker's plan for the
 * bin's cutouts. The rim is null where it is not one outline on the surface:
 * across a lean, or on a pocket that opens onto another pocket's floor.
 */
export function cutoutCutSize(
  cutout: Cutout,
  params: BinParams,
  nested: NestedOpeningPlan
): CutSize | null {
  if (!SIZED_SHAPES.includes(cutout.shape) || isCradle(cutout) || !cutsCavityTool(cutout)) {
    return null;
  }
  // The worker cuts a plain W × D box for a path it cannot outline.
  if (cutout.shape === 'path' && !pathCutoutOutline(cutout)) return null;
  if (!cutsAsItsOwnHole(cutout, params.cutouts)) return null;

  const { fillDepthMm } = cutoutDepthFrame(params);
  // A through cut's tool reaches past the base under the body, whose height
  // only the worker knows; with none, it is this deep.
  const through = isThroughCut(cutout, params);
  const depth = through
    ? fillDepthMm + THROUGH_CUT_MARGIN_MM
    : cutterDepth(cutout, shallowerDepth(cutout), fillDepthMm);
  if (depth <= 0) return null;
  const s = cutterSections(cutout, depth);
  if (!s || s.wall.length === 0) return null;

  const wall = extent(s.wall);
  const rim = extent(s.rim);
  const rimShown =
    s.chamfer > 0 &&
    !(through && s.chamfer < (cutout.chamferWidth ?? 0)) &&
    resolveCutoutLeanDeg(cutout) === 0 &&
    !opensOntoAFloor(nested, cutout.id) &&
    (Math.abs(rim.w - wall.w) >= SAME_MM || Math.abs(rim.d - wall.d) >= SAME_MM);
  return { wall, rim: rimShown ? rim : null };
}
