/**
 * Where a lid's click rails have to step around compartment dividers.
 *
 * A divider wall is built from the cavity floor to the interior ceiling, whose
 * top sits `LIP_SMALL_TAPER` below the bin's wall top. A seated rail hangs
 * `LID_CLICK_RAIL_BAND_BELOW_WALL_TOP` (3.05mm) under that same wall top and
 * reaches inboard past the inner wall face, so every point where a divider
 * terminates on a perimeter wall is solid-on-solid overlap — measured at 3.1mm
 * on a stock 3x2 grid, which is a lid that cannot close at all.
 *
 * Pure and kernel-free for the same reason `labelTabPlan` is: three layers have
 * to agree on the answer — the worker that places the rails, the panel readout
 * that counts them, and the compatibility warning that explains them — and the
 * latter two run on the main thread, which cannot import brepjs.
 */

import type { BinParams } from '@/shared/types/bin';
import { dividerFootDrift } from '@/shared/types/bin';
import type { DividerRun } from './dividerRuns';
import { dividerRuns } from './dividerRuns';
import type { LidCompatibilitySide } from '@/shared/utils/lidCompatibility';
import { isPartialMask } from '@/shared/utils/cellMask';
import { compartmentsCanBeBuilt, dividersRiseIntoLip } from '@/shared/utils/compartmentCavities';
import { crossingHalfSpan } from '@/shared/utils/compartmentGrid';
import { resolveCompartmentDividerHeight } from '@/shared/utils/slotMath';
import { clickRailZBandAboveFloor, labelTabInteriorDims } from '@/shared/utils/labelTabPlan';
import type { WallSpanBlock } from '@/shared/utils/labelTabPlan';
import { railInboardReachMm } from '@/shared/constants/lidKeepout';
import { interiorReliefActive } from '@/shared/utils/lidInteriorRelief';

/**
 * Air (mm) kept between a rail's cut end and a divider's face.
 *
 * Deliberately below `labelTabPlan`'s 2mm: a divider is a thin wall crossing
 * the run rather than a shelf occupying it, so the margin is paid twice per
 * divider and a grid can carry seven of them on one wall. The lid is located by
 * the lip to within `LID_FIT_CLEARANCE` (0.25mm), so 1mm is four times the slop
 * the parts can actually have.
 */
export const DIVIDER_RAIL_MARGIN = 1;

/**
 * One stretch of one wall a divider takes out of the rail run.
 *
 * Structurally a {@link WallSpanBlock} — a divider is one of the four things
 * that can deny a rail a stretch of wall, and `railSegmentsClearOfBlocks`
 * applies them all with one pass.
 */
export type DividerRailBlock = WallSpanBlock;

/**
 * Every stretch of wall a compartment divider denies to a click rail.
 *
 * Geometry only — it says nothing about whether this lid HAS rails. The
 * attachment gate lives at the call sites, matching `railFoulingLabelFootprints`.
 *
 * Returns nothing when the bin builds no divider walls at all: a polygon mask
 * (compartments are gated off), a solid or slotted style, a single compartment,
 * or a grid that {@link compartmentsCanBeBuilt} refuses. A
 * block that no divider backs would cost a rail for nothing.
 */
export function dividerRailBlocks(params: BinParams): readonly DividerRailBlock[] {
  const { cols, rows, cells, thickness } = params.compartments;
  // Nothing to notch: the interior relief has already taken this ring out of
  // the cavity, so the dividers stop short of the rails by construction and
  // the rails run unbroken.
  if (interiorReliefActive(params)) return [];
  if (isPartialMask(params.cellMask)) return [];
  if (params.style !== 'standard') return [];
  if (cols < 1 || rows < 1 || cells.length !== cols * rows) return [];
  if (new Set(cells).size <= 1) return [];

  const dims = labelTabInteriorDims(params);
  if (!dims) return [];
  const { innerW, innerD, interiorHeight, collarHeight } = dims;

  if (!compartmentsCanBeBuilt(params, dims)) return [];

  // A divider stands on the floor, so only its top can reach the band. An
  // explicit `dividerHeight` that ends below the rail fouls nothing, and a tall
  // `extraWallHeightMm` collar lifts the band clear without moving the divider.
  const dividerTopZ = resolveCompartmentDividerHeight(
    params.compartments.dividerHeight,
    interiorHeight,
    dividersRiseIntoLip(params, dims)
  );
  const railBandLo = clickRailZBandAboveFloor(interiorHeight, collarHeight).lo;
  if (dividerTopZ <= railBandLo) return [];

  // Inboard-most reach of a rail on each axis, in the interior frame. Shared
  // with the keep-out ring so the two cannot disagree about where a rail ends.
  const reach = railInboardReachMm(params.wallThickness);
  const railInnerX = innerW / 2 - reach;
  const railInnerY = innerD / 2 - reach;

  const half = thickness / 2;
  const out: DividerRailBlock[] = [];

  const blockSpan = (side: LidCompatibilitySide, lo: number, hi: number): void => {
    out.push({ side, lo: lo - DIVIDER_RAIL_MARGIN, hi: hi + DIVIDER_RAIL_MARGIN });
  };
  // A rail is a bar occupying a BAND below the wall top, not a line at the rim,
  // so a leaning divider sweeps sideways across it. The notch has to cover the
  // whole swept footprint: at 45 degrees that is 2.45mm on a stock bin, well
  // past DIVIDER_RAIL_MARGIN, and a notch cut for the top edge alone leaves the
  // rail driving into solid divider a couple of millimetres down.
  const leanSweep = (run: DividerRun): number =>
    dividerFootDrift(run, Math.max(0, dividerTopZ - railBandLo));
  const blockCrossing = (
    side: LidCompatibilitySide,
    at: number,
    halfSpan: number,
    sweep: number
  ): void => {
    blockSpan(side, at - halfSpan + Math.min(0, sweep), at + halfSpan + Math.max(0, sweep));
  };

  const walls = {
    y: { atStart: 'front', atEnd: 'back', low: 'left', high: 'right' },
    x: { atStart: 'left', atEnd: 'right', low: 'front', high: 'back' },
  } as const;
  for (const run of dividerRuns(params.compartments, innerW, innerD)) {
    const { atStart, atEnd, low, high } = walls[run.axis];
    const cellCount = run.axis === 'y' ? rows : cols;
    const railInner = run.axis === 'y' ? railInnerX : railInnerY;
    const startAt = run.line + run.offsetStart;
    const endAt = run.line + run.offsetEnd;
    const halfSpan = crossingHalfSpan(thickness, run.to - run.from, endAt - startAt);
    const sweep = leanSweep(run);
    if (run.start === 0) blockCrossing(atStart, startAt, halfSpan, sweep);
    if (run.end === cellCount) blockCrossing(atEnd, endAt, halfSpan, sweep);
    if (Math.max(startAt, endAt) + half > railInner) blockSpan(high, run.from, run.to);
    if (Math.min(startAt, endAt) - half < -railInner) blockSpan(low, run.from, run.to);
  }

  return out;
}

/** Walls that lose rail to a divider. Drives the panel's warning row. */
export function dividerRailSides(
  blocks: readonly DividerRailBlock[]
): readonly LidCompatibilitySide[] {
  const sides = new Set(blocks.map((b) => b.side));
  return (['front', 'back', 'left', 'right'] as const).filter((s) => sides.has(s));
}
