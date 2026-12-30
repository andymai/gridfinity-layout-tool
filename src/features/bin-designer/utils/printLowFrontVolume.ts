/** What a low front takes off the walls, the lip, the dividers and a wall pattern. */

import { GRIDFINITY } from '@/features/bin-designer/constants/gridfinity';
import { CUTOUT_BORDER_WIDTH } from '@/shared/constants/wallBands';
import type { LowFrontSide } from '@/shared/types/bin';
import { lowFrontCorners, lowFrontReachMm, type LowFrontPlan } from '@/shared/utils/lowFrontPlan';
import type { Rect } from './printRegions';
import { shellInsetAt } from './printShellVolume';
import type { TaperedWalls, WallInsets } from './printTaper';

const SLICES = 160;
/** Just over the sill, where the opening already reaches across its whole ledge. */
const ABOVE_SILL_MM = 1e-6;

const isFrontOrBack = (side: LowFrontSide): boolean => side === 'front' || side === 'back';

function overSlices(z0: number, z1: number, section: (z: number) => number): number {
  if (z1 <= z0) return 0;
  const dz = (z1 - z0) / SLICES;
  let sum = 0;
  for (let i = 0; i < SLICES; i++) sum += section(z0 + (i + 0.5) * dz);
  return sum * dz;
}

/** The shell's ring at one height, as far in from its low face as the opening reaches. */
function ringArea(plan: LowFrontPlan, z: number, inset: number, at: WallInsets): number {
  const narrowed = isFrontOrBack(plan.side) ? at.left + at.right : at.front + at.back;
  const width = plan.widthMm - narrowed;
  const reach = Math.max(0, lowFrontReachMm(plan, z) - at[plan.side]);
  const strip = (by: number): number => {
    const radius = Math.max(0, GRIDFINITY.BOX_CORNER_RADIUS - by);
    const corners = (2 - Math.PI / 2) * radius * radius;
    return Math.max(0, (width - 2 * by) * (reach - by) - corners);
  };
  return strip(0) - strip(inset);
}

export interface LowFrontShellCut {
  readonly volumeMm3: number;
  /** The plain wall in it, without the lip and its support. */
  readonly wallMm3: number;
}

export function lowFrontShellCut(
  plan: LowFrontPlan,
  walls: TaperedWalls,
  wallThickness: number,
  stackingLip: boolean
): LowFrontShellCut {
  const { sillZ, wallTopZ, rimZ } = plan;
  const cut = (top: number, inset: (z: number) => number): number =>
    overSlices(sillZ, top, (z) => ringArea(plan, z, inset(z), walls.insetsAt(z)));
  const wallMm3 = cut(wallTopZ, () => wallThickness);
  if (!stackingLip) return { volumeMm3: wallMm3, wallMm3 };
  const inset = (z: number): number => shellInsetAt(rimZ - z, wallTopZ, wallThickness);
  return { volumeMm3: cut(rimZ, inset), wallMm3 };
}

/** The part of a rectangle, from the cavity's centre, that stands behind the opening at `z`. */
export function behindLowFront(plan: LowFrontPlan, within: Rect, z: number): Rect {
  const edge = plan.spanMm / 2 - lowFrontReachMm(plan, z);
  switch (plan.side) {
    case 'front':
      return { ...within, y0: Math.max(within.y0, -edge) };
    case 'back':
      return { ...within, y1: Math.min(within.y1, edge) };
    case 'left':
      return { ...within, x0: Math.max(within.x0, -edge) };
    case 'right':
      return { ...within, x1: Math.min(within.x1, edge) };
  }
}

/** Heights between `z0` and `z1` where the opening's edge jumps or turns. */
export function lowFrontStops(plan: LowFrontPlan, z0: number, z1: number): number[] {
  const turns = [plan.sillZ, plan.sillZ + ABOVE_SILL_MM, plan.stepZ];
  return [z0, ...turns.filter((z) => z > z0 && z < z1), z1];
}

/**
 * The share of a wall's pattern band, from `z0` to `z1`, that the opening and
 * the solid border around it leave.
 */
export function lowFrontBandShare(
  plan: LowFrontPlan,
  side: LowFrontSide,
  z0: number,
  z1: number
): number {
  if (z1 <= z0) return 0;
  const sill = plan.sillZ - CUTOUT_BORDER_WIDTH;
  if (side === plan.side) return Math.min(1, Math.max(0, (sill - z0) / (z1 - z0)));
  if (isFrontOrBack(side) === isFrontOrBack(plan.side)) return 1;
  const border = lowFrontCorners(plan, CUTOUT_BORDER_WIDTH).knee[0] - lowFrontCorners(plan).knee[0];
  const taken = overSlices(Math.max(z0, sill), z1, (z) =>
    Math.min(plan.spanMm, lowFrontReachMm(plan, Math.max(z, plan.sillZ + ABOVE_SILL_MM)) + border)
  );
  return 1 - taken / (plan.spanMm * (z1 - z0));
}
