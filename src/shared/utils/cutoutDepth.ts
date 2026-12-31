/**
 * Depth modes for bin cutouts: what a pocket's depth is held to when the bin
 * around it changes.
 *
 * `cutDepth` stays the one number every reader uses. For `floor` and `through`
 * it is derived here, and the designer store re-derives it after every write,
 * so the ghost preview, the depth readouts, the fit test and the generator all
 * see the same depth without each learning about modes. The generator also
 * resolves on entry, so a params object that skipped the store still builds
 * the pocket its mode describes.
 */

import type { BinParams, Cutout, CutoutDepthMode, CutoutShape } from '@/shared/types/bin';
import {
  hasDetachableFeet,
  isCradle,
  MAX_CUTOUT_FLOOR_MM,
  MAX_LEANED_CUT_DEPTH_MM,
  resolveCutoutLeanDeg,
} from '@/shared/types/bin';
import { binDimensions } from '@/shared/utils/binDimensions';
import { socketHeightMm } from '@/shared/printSettings/gridfinityGeometry';
import { isPartialMask } from './cellMask';
import { solidFillOffsetMm } from './cutoutFill';
import { clearedProfile } from './cutoutFit';
import { pathCutoutCut } from './pathCutoutOutline';
import { resolveDetachableFeet } from './detachableFeetPlan';
import { resolveOverhang } from './overhang';

/** Shapes whose depth the user sets. A mesh imprint's depth is its tool's
 *  shape, a knife slot's comes from the knife, and text cuts no cavity. */
export const DEPTH_MODE_SHAPES: readonly CutoutShape[] = [
  'rectangle',
  'circle',
  'polygon',
  'slot',
  'trapezoid',
  'path',
];

export const MIN_CUTOUT_FLOOR_MM = 0.6;

export const DEFAULT_CUTOUT_FLOOR_MM = 2;

/** Shallowest pocket a floored mode resolves to, so a floor set higher than
 *  the fill leaves a visible pocket instead of none at all. */
const MIN_FLOORED_DEPTH_MM = 0.5;

export interface CutoutDepthFrame {
  readonly fillDepthMm: number;
  /**
   * Solid base under every pocket, counted toward its floor: a full socket.
   * 0 when nothing solid is guaranteed there (flat, tray, lightweight or
   * detachable-foot bases), so the floor is the body's own plastic.
   */
  readonly baseMm: number;
  /**
   * Height of the fill's top above the bin's underside, as the worker cuts a
   * mesh imprint from it: a mesh cut may reach down through any base.
   */
  readonly solidTopMm: number;
  /** How much lower than its setting the fill ends, to let a stacked bin seat on the lip. */
  readonly seatMm: number;
}

export interface CutoutFloorRange {
  readonly min: number;
  readonly max: number;
  readonly initial: number;
}

export type CutoutThroughBlock = 'group' | 'tilt' | 'cradle' | 'taper' | 'feet' | 'nesting';

function round2(mm: number): number {
  return Math.round(mm * 100) / 100;
}

function solidBaseMm(params: BinParams): number {
  const { base } = params;
  if (base.style === 'flat' || base.style === 'lid') return 0;
  // Shelled cups stand in for the socket: open air under most of the floor.
  if (base.lightweight || base.spacer) return 0;
  if (hasDetachableFeet(base) && resolveDetachableFeet(params).placements.length > 0) return 0;
  return socketHeightMm(base.lowProfile);
}

export function cutoutDepthFrame(params: BinParams): CutoutDepthFrame {
  const { wallHeight, floorZ } = binDimensions(params);
  const offset = solidFillOffsetMm(params);
  return {
    fillDepthMm: Math.max(0, wallHeight - Math.max(0, offset)),
    baseMm: solidBaseMm(params),
    solidTopMm: floorZ + wallHeight - offset,
    seatMm: offset - params.cutoutConfig.topOffset,
  };
}

/**
 * How far above the bottom of the fill every pocket stops, unless it is cut
 * through. The feet of neighbouring cells stand apart up to their tops, so a
 * pocket flush with them opens a slit over every seam: the thinnest floor
 * bridges them.
 */
export function pocketFloorMm(frame: Pick<CutoutDepthFrame, 'baseMm'>): number {
  return frame.baseMm > 0 ? MIN_CUTOUT_FLOOR_MM : 0;
}

/** Deepest a pocket that is not cut through can go, measured from the fill surface. */
export function maxPocketDepthMm(params: BinParams): number {
  const frame = cutoutDepthFrame(params);
  const floor = frame.seatMm > 0 ? MIN_CUTOUT_FLOOR_MM : pocketFloorMm(frame);
  return Math.max(0, frame.fillDepthMm - floor);
}

const FLUSH_MM = 1e-6;

/** The set depth that opens the underside, or null over a base that stays closed. */
export function openingDepthMm(frame: CutoutDepthFrame): number | null {
  return frame.baseMm <= 0 ? frame.fillDepthMm + frame.seatMm : null;
}

/** {@link maxPocketDepthMm}, or the set fill for a pocket deep enough to open the underside. */
export function pocketRoomMm(cutout: DepthCutout, params: BinParams): number {
  const opening = openingDepthMm(cutoutDepthFrame(params));
  const { cos, sweep } = leanTerms(cutout);
  return opening !== null && cutout.cutDepth * cos + sweep >= opening - FLUSH_MM
    ? opening
    : maxPocketDepthMm(params);
}

export function cutoutFloorRange(frame: CutoutDepthFrame): CutoutFloorRange {
  const min = frame.baseMm + MIN_CUTOUT_FLOOR_MM;
  const max = Math.min(
    MAX_CUTOUT_FLOOR_MM,
    Math.max(min, frame.baseMm + frame.fillDepthMm - MIN_FLOORED_DEPTH_MM)
  );
  const initial = Math.min(max, frame.baseMm > 0 ? min : DEFAULT_CUTOUT_FLOOR_MM);
  return { min: round2(min), max: round2(max), initial: round2(initial) };
}

export function hasDepthModes(cutout: Pick<Cutout, 'shape'>): boolean {
  return DEPTH_MODE_SHAPES.includes(cutout.shape);
}

export function cutoutDepthMode(cutout: Pick<Cutout, 'shape' | 'depthMode'>): CutoutDepthMode {
  if (!hasDepthModes(cutout)) return 'fixed';
  return cutout.depthMode ?? 'fixed';
}

type DepthCutout = Pick<
  Cutout,
  | 'shape'
  | 'depthMode'
  | 'cutDepth'
  | 'floorMm'
  | 'leanDeg'
  | 'x'
  | 'y'
  | 'width'
  | 'depth'
  | 'clearance'
  | 'path'
>;

/**
 * A leaning pocket turns about its mouth, so `cutDepth` runs along the tilted
 * axis and a floor point at local `y` ends `-y·sin θ` below the axis end. The
 * sweep is the most any point drops: half the cleared depth for a parametric
 * shape, which is symmetric, but read from the cleared outline for a path,
 * which offsets each edge by its clearance and need not be symmetric.
 */
function leanTerms(cutout: DepthCutout): { readonly cos: number; readonly sweep: number } {
  const lean = (resolveCutoutLeanDeg(cutout) * Math.PI) / 180;
  if (lean === 0) return { cos: 1, sweep: 0 };
  const sin = Math.sin(lean);
  const cleared = clearedProfile(cutout);
  const outline =
    cutout.shape === 'path' ? pathCutoutCut(cutout, cleared.clearance, 0)?.base : undefined;
  const sweep = outline
    ? Math.max(0, ...outline.map((p) => -p.y * sin))
    : (cleared.d / 2) * Math.abs(sin);
  return { cos: Math.cos(lean), sweep };
}

/** How far below the fill surface a cut of `depth` along the pocket's axis reaches. */
export function cutoutDropMm(cutout: DepthCutout, depth: number): number {
  const { cos, sweep } = leanTerms(cutout);
  return depth * cos + sweep;
}

/**
 * How far along its axis the worker builds a cutter that is set to `depth`.
 * An upright one stops at the bottom of the fill. A leaning one keeps its full
 * length, as a tool lies in it whole, and the fill's floor clips what passes it.
 */
export function cutterDepth(
  cutout: Pick<Cutout, 'shape' | 'leanDeg' | 'cradle'>,
  depth: number,
  fillDepthMm: number
): number {
  return resolveCutoutLeanDeg(cutout) === 0 ? Math.min(depth, fillDepthMm) : depth;
}

export function heldFloorMm(cutout: Pick<Cutout, 'floorMm'>, frame: CutoutDepthFrame): number {
  const range = cutoutFloorRange(frame);
  return Math.max(range.min, cutout.floorMm ?? range.initial);
}

export function resolveCutoutDepth(cutout: DepthCutout, frame: CutoutDepthFrame): number {
  switch (cutoutDepthMode(cutout)) {
    case 'fixed':
      return cutout.cutDepth;
    case 'through':
      return round2(frame.fillDepthMm);
    case 'floor': {
      const floor = heldFloorMm(cutout, frame);
      const drop = frame.fillDepthMm + frame.baseMm - floor;
      const { cos, sweep } = leanTerms(cutout);
      const depth = (drop - sweep) / cos;
      const shallowest = Math.min(MIN_FLOORED_DEPTH_MM, frame.fillDepthMm);
      const reach = cutterDepth(cutout, Math.max(shallowest, depth), frame.fillDepthMm);
      return round2(Math.min(MAX_LEANED_CUT_DEPTH_MM, reach));
    }
  }
}

/**
 * The depth to build a pocket at that is set to `depth`. The seat lowers every
 * pocket with the fill, so one that the set fill would hold keeps the thinnest
 * floor and loses the rest from its depth. One that is meant to open the
 * underside, or to reach down into the feet, keeps its depth.
 */
export function seatedDepthMm(cutout: DepthCutout, depth: number, frame: CutoutDepthFrame): number {
  if (frame.seatMm <= 0) return depth;
  const { cos, sweep } = leanTerms(cutout);
  const drop = depth * cos + sweep;
  const deepest = Math.max(0, frame.fillDepthMm - MIN_CUTOUT_FLOOR_MM);
  const opening = openingDepthMm(frame);
  const passesFloor =
    opening === null
      ? drop > frame.fillDepthMm + frame.seatMm + FLUSH_MM
      : drop >= opening - FLUSH_MM;
  if (drop <= deepest || passesFloor) return depth;
  return Math.max(0, (deepest - sweep) / cos);
}

/**
 * `params` with each pocket at the depth that leaves it a floor under the seat
 * (see {@link seatedDepthMm}), or the same object when none moved. For what
 * reads the built pockets, never for what is stored: the depths return when the
 * lip goes.
 */
export function withSeatedPockets<P extends BinParams>(params: P): P {
  if (params.cutouts.length === 0) return params;
  const frame = cutoutDepthFrame(params);
  if (frame.seatMm <= 0) return params;
  const cutouts = params.cutouts.map((c) => {
    if (c.shape === 'text' || cutoutDepthMode(c) === 'through') return c;
    const cutDepth = seatedDepthMm(c, c.cutDepth, frame);
    const split = c.split && {
      ...c.split,
      cutDepth: seatedDepthMm(splitSideB(c), c.split.cutDepth, frame),
    };
    if (cutDepth === c.cutDepth && split?.cutDepth === c.split?.cutDepth) return c;
    return { ...c, cutDepth, ...(split ? { split } : {}) };
  });
  return cutouts.some((c, i) => c !== params.cutouts[i]) ? { ...params, cutouts } : params;
}

/** Floor left under the lowest point of `cutout`, measured like {@link Cutout.floorMm}. */
export function floorUnderCutout(cutout: DepthCutout, frame: CutoutDepthFrame): number {
  const { cos, sweep } = leanTerms(cutout);
  const depth = seatedDepthMm(cutout, cutout.cutDepth, frame);
  const drop = Math.min(frame.fillDepthMm - pocketFloorMm(frame), depth * cos + sweep);
  return round2(frame.baseMm + frame.fillDepthMm - drop);
}

/**
 * Side B of a split pocket as a cutout of its own, cut to side B's depth: what
 * resolves that depth and reads its floor. Upright, as a leaning pocket cannot
 * be split.
 */
export function splitSideB<C extends DepthCutout>(cutout: C & Pick<Cutout, 'split'>): C {
  const split = cutout.split;
  if (!split) return cutout;
  const { depthMode: _mode, floorMm: _floor, ...rest } = cutout;
  return {
    ...rest,
    cutDepth: split.cutDepth,
    ...(split.depthMode ? { depthMode: split.depthMode } : {}),
    ...(split.floorMm !== undefined ? { floorMm: split.floorMm } : {}),
  } as C;
}

/** Whether a cutout holds any depth to its mode: its own, or a split's side B. */
export function followsDepthMode(c: Pick<Cutout, 'depthMode' | 'split'>): boolean {
  return c.depthMode !== undefined || c.split?.depthMode !== undefined;
}

/**
 * `params` with every bin cutout's `cutDepth` matching its mode, a split's
 * side B included, or the same object when nothing moved. Lid cutouts always
 * cut through their plate and carry no mode.
 */
export function withResolvedCutoutDepths<P extends BinParams>(params: P): P {
  if (!params.cutouts.some(followsDepthMode)) return params;
  const frame = cutoutDepthFrame(params);
  const cutouts = params.cutouts.map((c) => {
    const cutDepth = resolveCutoutDepth(c, frame);
    const split = c.split?.depthMode
      ? { ...c.split, cutDepth: resolveCutoutDepth(splitSideB(c), frame) }
      : c.split;
    if (cutDepth === c.cutDepth && split?.cutDepth === c.split?.cutDepth) return c;
    return { ...c, cutDepth, ...(split ? { split } : {}) };
  });
  return cutouts.some((c, i) => c !== params.cutouts[i]) ? { ...params, cutouts } : params;
}

/**
 * Why a cutout cannot open out of the underside, or null when it can.
 *
 * - `group`: a Pathfinder group's other members would leave islands
 *   floating in the opening.
 * - `tilt`: the opening under a leaning pocket would need its own lean.
 * - `cradle`: a cradle's arc is its floor, so there is nothing to open.
 * - `taper`: the flared wall narrows the interior below the floor line.
 * - `feet`: detachable feet print separately and would close the opening.
 * - `nesting`: a Nesting body's lid-mating underside (its skirt, and the
 *   bed-level floor of newer designs) is built after the cutouts and would
 *   close the opening again.
 */
export function throughBlockedReason(
  cutout: Pick<Cutout, 'groupId' | 'leanDeg' | 'shape' | 'cradle'>,
  params: BinParams
): CutoutThroughBlock | null {
  if (cutout.groupId !== null) return 'group';
  if (resolveCutoutLeanDeg(cutout) !== 0) return 'tilt';
  if (isCradle(cutout)) return 'cradle';
  const overhang = resolveOverhang(isPartialMask(params.cellMask) ? undefined : params.overhang);
  if (overhang.taper) return 'taper';
  if (hasDetachableFeet(params.base) && resolveDetachableFeet(params).placements.length > 0) {
    return 'feet';
  }
  if (params.base.style === 'lid') return 'nesting';
  return null;
}

/** How far a through cut reaches past the underside, so it never ends on the
 *  bottom face it is meant to open. */
export const THROUGH_CUT_MARGIN_MM = 1;

export function isThroughCut(
  cutout: Pick<Cutout, 'groupId' | 'leanDeg' | 'shape' | 'depthMode' | 'cradle'>,
  params: BinParams
): boolean {
  return cutoutDepthMode(cutout) === 'through' && throughBlockedReason(cutout, params) === null;
}
