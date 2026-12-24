/**
 * Where a bin's stacking lip has been cut away, and what that costs a click
 * rail.
 *
 * A wall cutout always descends from the wall top and overshoots above it, and
 * a handle hole placed high enough reaches the same material — so both leave a
 * stretch of wall with no lip for a rail's bump to hook under. Until a
 * single window cost the whole wall its rail, which on a 40%-wide cutout threw
 * away 60% of the retention it did not have to.
 *
 * A cutout's opening is not always the span the user set. A rounded shoulder
 * flares the cut outward as it rises and reaches its full radius exactly at the
 * rim, so the stretch with no lip is the span plus a radius at each end — which
 * is why the gap is measured through `safeCutoutCornerRadii` rather than off
 * `cutWidth`.
 *
 * This is the OTHER kind of obstruction (see {@link WallSpanBlock}): nothing is
 * in the way, the grip is simply absent. Two consequences, both easy to get
 * wrong:
 *
 * - The interior relief (`lid.relieveInterior`,) does nothing for it.
 *    That ring carves back material that intrudes; it cannot put back material
 *    that was removed, so these blocks apply whether it is on or off.
 *  - Mating the bin and lid and sweeping for interference cannot see it. A rail
 *    hanging over a window collides with nothing at all, so
 *    `worstSeatInterference` reports clean on a lid that does not hold. The
 *    probe this needs asks the opposite question — is there bin material ABOVE
 *    the rail — and lives in `__kernel-tests__/lidSeating.ungrippedRailMm`.
 *
 * Pure and kernel-free for the same reason `labelTabPlan` and `dividerRailPlan`
 * are: the worker that places rails, the panel readout that counts them, and
 * the compatibility warning that explains them all have to agree, and the
 * latter two run on the main thread, which cannot import brepjs.
 */

import { bodyMask } from '@/shared/utils/bodyShape';
import type { BinParams, HandleConfig, KnifeSpec } from '@/shared/types/bin';
import type { LidCompatibilitySide } from '@/shared/utils/lidCompatibility';
import { LID_MIN_RAIL_LENGTH, DEFAULT_KNIFE_SPEC } from '@/shared/types/bin';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import { openSidePolygonExits, openSideWallExits } from '@/shared/utils/cutoutOpenSides';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { isPartialMask } from '@/shared/utils/cellMask';
import {
  computeCutoutCenter,
  cornerSlackFor,
  resolveCutoutCornerRadii,
  resolveCutoutDrop,
  resolveCutoutSpan,
  safeCutoutCornerRadii,
} from '@/shared/utils/wallCutoutPosition';
import {
  computeHandleHoleGeometry,
  computeWallHandleSegments,
} from '@/shared/utils/handleCutoutClip';
import { computeMultiHandleOffsets } from '@/shared/utils/handleLayout';
import { getSlotFreeWalls, isSlottedBody } from '@/shared/utils/slotFreeWalls';
import {
  labelTabInteriorDims,
  subtractSpan,
  type RailSegment,
  type WallSpanBlock,
} from '@/shared/utils/labelTabPlan';
import { maskEdgesMm, outermostEdgeForSide } from '@/shared/utils/maskEdgeGeometry';

const WALL_SIDES = ['front', 'back', 'left', 'right'] as const;

/**
 * Air (mm) kept between a rail's cut end and the edge of a lip gap.
 *
 * Not a clearance — the two never touch, since the gap is exactly the place the
 * bin has no material. It stands the rail off a free edge: the lip beside a
 * window is unsupported at the cut and flexes, so the last millimetre of a rail
 * ending flush with it would grip the springiest part of the wall. Matches
 * `DIVIDER_RAIL_MARGIN` rather than `labelTabPlan`'s 2mm, which is sized for a
 * shelf the rail would otherwise interpenetrate.
 */
export const LIP_GAP_RAIL_MARGIN = 1;

/** What removed the lip. The compatibility panel reports each separately. */
export type LipGapSource = 'cutout' | 'handle' | 'knifeSlot' | 'openSide';

/** One stretch of one wall where the stacking lip has been cut away. */
export interface LipGap {
  readonly side: LidCompatibilitySide;
  readonly source: LipGapSource;
  /** Along-axis extent, in the bin's centred interior frame. No margin. */
  readonly lo: number;
  readonly hi: number;
  /** The wall's full interior span, so a caller can ask what lip survives. */
  readonly wallSpan: number;
}

/**
 * Z below which a hole through the wall leaves the lip intact, measured above
 * the cavity floor.
 *
 * Deliberately the LIP test and not the rail-band test, which sits ~2mm higher:
 * a friction lid grips the lip's inner face over its whole perimeter and has no
 * rails to segment, so the warning this feeds has to answer the lip question.
 * Erring high would let a rail keep a stretch whose grip is marginal; erring low
 * only costs a rail nobody would miss.
 */
function lipBottomZ(interiorHeight: number): number {
  return interiorHeight - GRIDFINITY_SPEC.LIP_HEIGHT;
}

/**
 * Every stretch of outer wall this design actually opens through the lip.
 *
 * Mirrors `wallCutoutBuilder` and `handleBuilder` gate for gate, because a gap
 * reported where no hole is cut costs a rail for nothing — the exact defect
 * Is about, in miniature. The gates that bite in practice: handles are
 * skipped on a slotted bin's grooved walls and on the BACK wall of a bin with
 * label tabs, and a hole clamped under 1mm tall is not built at all.
 *
 * Rectangular footprints only. A polygon bin's cutouts and handles are cut
 * against resolved polygon edges rather than the interior AABB, and its rails
 * are placed by `railPlacementsForPolygon`, which does no clipping at all —
 *.
 */
export function lipGaps(params: BinParams): readonly LipGap[] {
  return rectangleGaps(params, (dims) => ({
    top: Infinity,
    bottom: lipBottomZ(dims.interiorHeight),
  }));
}

/**
 * {@link lipGaps} for the openings that overlap a band of wall instead of the
 * lip. The band is given as depths below the wall top INCLUDING any collar,
 * the plane a sliding lid's plan is stated against. Knife slots and open sides
 * run the wall's full height, so they always count.
 */
export function wallOpenings(
  params: BinParams,
  band: { readonly topDepthMm: number; readonly bottomDepthMm: number }
): readonly LipGap[] {
  return rectangleGaps(params, (dims) => {
    const top = dims.wallHeight + dims.collarHeight;
    return { top: top - band.topDepthMm, bottom: top - band.bottomDepthMm };
  });
}

/** A band of wall, as Z above the cavity floor. */
interface ZBand {
  readonly top: number;
  readonly bottom: number;
}

type InteriorDims = NonNullable<ReturnType<typeof labelTabInteriorDims>>;

function rectangleGaps(
  params: BinParams,
  bandOf: (dims: InteriorDims) => ZBand
): readonly LipGap[] {
  if (isPartialMask(params.cellMask)) return [];
  const dims = labelTabInteriorDims(params);
  if (!dims) return [];
  const spanOf = (side: LidCompatibilitySide): number =>
    side === 'front' || side === 'back' ? dims.innerW : dims.innerD;

  const out: LipGap[] = [];
  for (const side of WALL_SIDES) {
    const wallSpan = spanOf(side);
    for (const g of wallGaps(params, dims, side, wallSpan, bandOf(dims))) {
      // A rectangle's wall is centred on the interior origin, so its local
      // coordinates are already the bin's.
      out.push({
        side,
        source: g.source,
        lo: g.centre - g.width / 2,
        hi: g.centre + g.width / 2,
        wallSpan,
      });
    }
  }
  return out;
}

/**
 * Which wall a knife slot's open end exits through. The builder rotates the
 * tool by `-rotation` about Z, so the local +X end ('end') sweeps
 * right → front → left → back as rotation steps through 0/90/180/270;
 * 'start' is the opposite end.
 */
export function knifeExitSide(rotation: number, openEnd: 'start' | 'end'): LidCompatibilitySide {
  const steps = quarterTurnSteps(rotation);
  return KNIFE_EXIT_DIRS[openEnd === 'end' ? steps : (steps + 2) % 4];
}

const KNIFE_EXIT_DIRS: readonly LidCompatibilitySide[] = ['right', 'front', 'left', 'back'];

function quarterTurnSteps(rotation: number): number {
  return ((Math.round(rotation / 90) % 4) + 4) % 4;
}

/**
 * Inverse of {@link knifeExitSide}: the handle side whose open end exits
 * through `side` at `rotation`. `undefined` when the slot runs parallel to
 * that wall, so neither end reaches it.
 */
export function knifeOpenEndForExit(
  side: LidCompatibilitySide,
  rotation: number
): 'start' | 'end' | undefined {
  const steps = quarterTurnSteps(rotation);
  const index = KNIFE_EXIT_DIRS.indexOf(side);
  if (index === steps) return 'end';
  if (index === (steps + 2) % 4) return 'start';
  return undefined;
}

/** One knife-slot breach through a perimeter wall. */
export interface KnifeSlotExit {
  readonly side: LidCompatibilitySide;
  /** Along-wall centre, in the bin's centred interior frame. */
  readonly centre: number;
  /** Opening width along the wall: the slot's thickness (mm). */
  readonly width: number;
  /** The slot's centre on the exit axis, same frame; the breach runs from here out. */
  readonly start: number;
  /** Where the slot itself ends on the exit axis, same frame. */
  readonly edge: number;
  /** The knife the slot was sized for — drives the rest's saddle derivation. */
  readonly knife: KnifeSpec;
}

/**
 * Every wall opening the design's knife slots cut, mirroring
 * `buildKnifeBreachChannels` gate for gate: solid hosts only, ungrouped,
 * unhidden, axis-aligned, an open end on the knife spec. Shared by the
 * lip-gap plan (which rails yield) and the wall-pattern border clip, so the two can
 * never disagree about where an exit is.
 */
export function knifeSlotWallExits(
  params: BinParams,
  innerW: number,
  innerD: number
): readonly KnifeSlotExit[] {
  if (!params.base.solid) return [];
  const out: KnifeSlotExit[] = [];
  for (const master of params.cutouts) {
    if (master.shape !== 'knifeSlot' || master.groupId !== null || master.hidden === true) {
      continue;
    }
    const knife = master.knife ?? DEFAULT_KNIFE_SPEC;
    if (knife.openEnd === undefined) continue;
    const instances = master.array ? expandCutoutArray(master) : [master];
    for (const inst of instances) {
      if (inst.rotation % 90 !== 0) continue;
      const side = knifeExitSide(inst.rotation, knife.openEnd);
      const cx = inst.x + inst.width / 2 - innerW / 2;
      const cy = inst.y + inst.depth / 2 - innerD / 2;
      const alongX = side === 'left' || side === 'right';
      const start = alongX ? cx : cy;
      const outward = side === 'right' || side === 'back' ? 1 : -1;
      out.push({
        side,
        centre: alongX ? cy : cx,
        start,
        edge: start + (outward * inst.width) / 2,
        width: inst.depth,
        knife,
      });
    }
  }
  return out;
}

/** One opening, in coordinates local to the wall it sits on. */
interface WallGap {
  readonly source: LipGapSource;
  /** Offset from the wall's own midpoint, along the wall. */
  readonly centre: number;
  readonly width: number;
}

/**
 * Every opening one wall carries, measured from that wall's midpoint.
 *
 * Wall-local rather than bin-centred so the rectangle and polygon paths share
 * it: they disagree only about where a wall IS and how long it is, never about
 * what a cutout or a handle does to it. Splitting on that boundary is what
 * keeps the builders' gates — the grooved-wall skip, the back-wall-with-labels skip,
 * the sub-1mm clamp, the end gaps a full-width handle cannot fit inside —
 * written once for both.
 */
function wallGaps(
  params: BinParams,
  dims: InteriorDims,
  side: LidCompatibilitySide,
  wallSpan: number,
  band: ZBand
): readonly WallGap[] {
  const { wallHeight, interiorHeight } = dims;
  const wallThickness = params.wallThickness;
  const out: WallGap[] = [];
  if (wallSpan <= 0) return out;

  // Wall cutouts. The profile's top sits at `wallHeight + overshoot`, where the
  // overshoot alone exceeds the lip, so every cutout opens the lip; only a band
  // that starts below the rim can lie entirely under one.
  const cfg = params.walls[side];
  if (params.walls.enabled && cfg.enabled) {
    const cutWidth = resolveCutoutSpan(cfg, wallSpan);
    // The builder measures depth against the wall MINUS one thickness, not
    // against the cavity ceiling. Only decides whether the cut is built.
    const userCutHeight = resolveCutoutDrop(cfg, wallHeight - wallThickness);
    if (cutWidth >= 0.1 && userCutHeight >= 0.1 && wallHeight - userCutHeight < band.top) {
      const centre = computeCutoutCenter(
        wallSpan,
        cutWidth,
        wallThickness,
        cfg.alignment,
        cfg.offset
      );
      // The opening AT THE LIP, not the nominal span. A rounded shoulder is a
      // flare that reaches its full radius exactly at the rim, so the stretch
      // with no lip is wider than the cut the user set — per end, since one
      // end can sit flush against the wall and take no round at all. A
      // funnel's leaning side reaches less (`shoulderBlend`), so for it this
      // is a bound that costs a rail a little length, never its grip.
      const round = safeCutoutCornerRadii(
        resolveCutoutCornerRadii(params.walls, cfg, cutWidth),
        cutWidth,
        userCutHeight,
        dims.collarHeight + (params.base.stackingLip ? GRIDFINITY_SPEC.LIP_HEIGHT : 0),
        cornerSlackFor(wallSpan, cutWidth, centre)
      );
      const width = cutWidth + round.topLeft + round.topRight;
      out.push({
        source: 'cutout',
        centre: centre + (round.topRight - round.topLeft) / 2,
        width,
      });
    }
  }

  // Knife-slot exits. The channel has straight sides all the way up through
  // the lip, so the opening AT the lip is exactly the slot's thickness — no
  // shoulder flare to widen it. This block must run before the handle gates
  // below: those return early, and a wall with no handles can still carry a
  // knife exit.
  if (wallHeight - params.cutoutConfig.topOffset > 0) {
    for (const exit of knifeSlotWallExits(params, dims.innerW, dims.innerD)) {
      if (exit.side !== side) continue;
      out.push({ source: 'knifeSlot', centre: exit.centre, width: exit.width });
    }
    // Open-sided rectangles breach the same way: straight sides through the
    // lip, so the opening at the lip is the pocket's own span across the wall.
    for (const exit of openSideWallExits(params, dims.innerW, dims.innerD)) {
      if (exit.side !== side) continue;
      out.push({ source: 'openSide', centre: exit.centre, width: exit.width });
    }
  }

  // Handle holes. Unlike a cutout these are windows in the middle of the wall,
  // so a hole low enough leaves the lip whole and takes nothing.
  const handles: HandleConfig = params.handles;
  if (!handles.enabled || handles.height <= 0) return out;
  const sideCfg = handles[side];
  if (!sideCfg.enabled) return out;
  // A label tab owns the back wall's interior face, so the builder skips the
  // hole outright rather than cutting through the shelf.
  if (side === 'back' && params.label.enabled) return out;
  // Divider slots own the walls they groove, so only the pair they leave alone
  // carries a hole.
  if (isSlottedBody(params) && !getSlotFreeWalls(params)[side]) return out;

  const { centerZ, effectiveHeight } = computeHandleHoleGeometry(
    interiorHeight,
    sideCfg.height ?? handles.height,
    handles.verticalPosition
  );
  if (effectiveHeight < 1) return out;
  if (centerZ + effectiveHeight / 2 <= band.bottom) return out;
  if (centerZ - effectiveHeight / 2 >= band.top) return out;

  const sideWidth = sideCfg.width ?? handles.width;
  const segments = computeWallHandleSegments(
    wallSpan,
    sideWidth,
    wallThickness,
    params.walls.enabled ? params.walls[side] : undefined
  );
  if (!segments) return out;
  // Multi-handle offsets translate the whole segment set, which is how the
  // builder composes the two: a wall with a cutout and three handles cuts each
  // surviving segment once per handle position.
  for (const handleOffset of computeMultiHandleOffsets(
    handles.count,
    wallSpan,
    wallSpan * (sideWidth / 100)
  )) {
    for (const seg of segments) {
      out.push({ source: 'handle', centre: seg.offset + handleOffset, width: seg.width });
    }
  }
  return out;
}

/**
 * The gaps as rail blocks, widened by {@link LIP_GAP_RAIL_MARGIN}.
 *
 * Takes an already-computed plan rather than `BinParams` so a caller that also
 * needs the sides (the panel) walks the design once.
 */
export function lipGapRailBlocks(gaps: readonly LipGap[]): readonly WallSpanBlock[] {
  return gaps.map((g) => ({
    side: g.side,
    lo: g.lo - LIP_GAP_RAIL_MARGIN,
    hi: g.hi + LIP_GAP_RAIL_MARGIN,
  }));
}

/** Walls that lose some lip to `source`. Drives the panel's warning rows. */
export function lipGapSides(
  // Structural, so the rectangle and polygon plans both feed it — the question
  // is only which walls carry a gap, which neither frame changes.
  gaps: readonly { readonly side: LidCompatibilitySide; readonly source: LipGapSource }[],
  source: LipGapSource
): readonly LidCompatibilitySide[] {
  const sides = new Set(gaps.filter((g) => g.source === source).map((g) => g.side));
  return WALL_SIDES.filter((s) => sides.has(s));
}

/**
 * Walls `source` has left with no usable lip.
 *
 * The blocker's real question. "A cutout is enabled on all four sides" is not
 * the same as "there is no lip anywhere", and treating it as such is what made
 * four 40%-wide windows refuse to generate a lid that the same four windows on
 * three walls generated happily.
 *
 * "Usable" is `LID_MIN_RAIL_LENGTH` rather than a literal zero, because a
 * literal zero is unreachable for one of the two sources and far too generous
 * for the other. `computeMultiHandleOffsets` reserves 3mm of wall at each end,
 * so no arrangement of handles ever clears a whole span — the blocker would be
 * dead code — while a 98%-wide cutout leaves 0.8mm in each corner and is
 * plainly not a grip either. The threshold the rail placement already uses to
 * decide a stretch is not worth building answers both, and answers them the
 * same way.
 *
 * Merges the gaps rather than testing each: two handles either side of a
 * central cutout can jointly clear a wall no one of them covers.
 */
export function unlippedSides(
  gaps: readonly LipGap[],
  source: LipGapSource
): readonly LidCompatibilitySide[] {
  return WALL_SIDES.filter((side) => {
    const own = gaps.filter((g) => g.side === side && g.source === source);
    if (own.length === 0) return false;
    const half = own[0].wallSpan / 2;
    // Walk the merged union left to right; the widest daylight it leaves is the
    // longest stretch of lip that survives.
    let reached = -half;
    let longest = 0;
    for (const g of [...own].sort((a, b) => a.lo - b.lo)) {
      longest = Math.max(longest, g.lo - reached);
      reached = Math.max(reached, g.hi);
    }
    longest = Math.max(longest, half - reached);
    return longest < LID_MIN_RAIL_LENGTH;
  });
}

/**
 * One stretch of one POLYGON edge where the lip has been cut away.
 *
 * Carries the edge's own cross-axis coordinate rather than just a side name,
 * because a custom shape can face one direction with several edges — a U has
 * two front walls — and a cutout is placed on exactly one of them. Blocking by
 * side alone would take the rail off both.
 */
export interface PolygonLipGap {
  readonly side: LidCompatibilitySide;
  readonly source: LipGapSource;
  /** Constant coordinate of the edge this gap sits on, in centred mm. */
  readonly edgeCross: number;
  /** Along-axis extent in centred mm, on that edge's axis. */
  readonly lo: number;
  readonly hi: number;
}

/**
 * Lip gaps on a custom-shape footprint.
 *
 * The live half of that issue: `wallCutoutsFeature` and `handlesFeature` both
 * declare `supportsCellMask`, and `FeatureGate` only greys the controls out, so
 * a polygon bin really does get its cutouts and handles cut — against resolved
 * polygon edges — while `railPlacementsForPolygon` clipped nothing at all. The
 * result was a rail running the full length of a wall with a window in it.
 *
 * Placement mirrors `resolvePolygonSideGeometry` exactly, and has to: the wall
 * span a percentage width is taken of is the EDGE's span less the clearance and
 * two walls, not the bin's bounding box. Reading the bounding box instead makes
 * every gap on a stepped shape the wrong width and the wrong place.
 */
export function polygonLipGaps(params: BinParams): readonly PolygonLipGap[] {
  const mask = bodyMask(params);
  if (!mask) return [];
  const dims = labelTabInteriorDims(params);
  if (!dims) return [];

  const unitX = params.gridUnitMm;
  const unitY = params.gridUnitMmY ?? params.gridUnitMm;
  const edges = maskEdgesMm(mask, unitX, unitY);
  const wallThickness = params.wallThickness;

  const out: PolygonLipGap[] = [];
  for (const side of WALL_SIDES) {
    const edge = outermostEdgeForSide(edges, side);
    if (!edge) continue;
    const alongX = side === 'front' || side === 'back';
    // Same derivation `resolvePolygonSideGeometry` uses for its `wallSpan`.
    const wallSpan = edge.length - GRIDFINITY_SPEC.TOLERANCE - 2 * wallThickness;
    if (wallSpan <= 0) continue;

    const alongMid = alongX ? edge.midX : edge.midY;
    const edgeCross = alongX ? edge.midY : edge.midX;
    const band = { top: Infinity, bottom: lipBottomZ(dims.interiorHeight) };
    for (const g of wallGaps(params, dims, side, wallSpan, band)) {
      out.push({
        side,
        source: g.source,
        edgeCross,
        lo: alongMid + g.centre - g.width / 2,
        hi: alongMid + g.centre + g.width / 2,
      });
    }
  }
  // Open-side exits sit on whichever edge their ray met, not the outermost
  // one per side, so they arrive with their own edge coordinate.
  if (dims.wallHeight - params.cutoutConfig.topOffset > 0) {
    for (const exit of openSidePolygonExits(params)) {
      out.push({ source: 'openSide', ...exit });
    }
  }
  return out;
}

/** Tolerance (mm) on matching a gap to the edge it was measured against. */
const EDGE_MATCH_TOL = 0.01;

/**
 * Cut a polygon edge's rail run down around the gaps on THAT edge.
 *
 * Matched on the edge's own cross coordinate, not its side name, so a U's two
 * front walls keep their own rails when only one carries a cutout.
 */
export function railSegmentsClearOfPolygonGaps(
  segments: readonly RailSegment[],
  side: LidCompatibilitySide,
  edgeCross: number,
  gaps: readonly PolygonLipGap[]
): RailSegment[] {
  let out = [...segments];
  for (const g of gaps) {
    if (g.side !== side) continue;
    if (Math.abs(g.edgeCross - edgeCross) > EDGE_MATCH_TOL) continue;
    out = subtractSpan(out, g.lo - LIP_GAP_RAIL_MARGIN, g.hi + LIP_GAP_RAIL_MARGIN);
    if (out.length === 0) break;
  }
  return out;
}
