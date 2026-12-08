/**
 * How many grid units of a bin fit on one build plate, charged for the bin's
 * own overhang.
 *
 * `calcMaxGridUnits` answers the question for a nominal footprint — `N *
 * gridUnitMm <= bedMm`. An overhang grows the outer body outward in millimetres
 * past that footprint, so a 4x4 bin on a 168mm-wide grid can be 271mm of actual
 * part and still report as fitting a 180mm bed. That is what left a bin with a
 * large overhang refusing to offer a split.
 *
 * The reserve differs by piece count on purpose. A bin that fits whole is
 * charged for BOTH sides, because one part carries the lot. Once it is cut, the
 * overhang lands only on the two outermost pieces — one side each — so the
 * binding constraint is the larger single side, not their sum. Charging the sum
 * in both cases over-splits every asymmetric overhang.
 */

import { fitsBedAtAnyAngle } from '@/core/bedFit';
import {
  calcBedCapacityForBin,
  calcMaxGridUnitsForAxis,
  keepWholeCapacity,
  pickBedOrientation,
  type BedCapacity,
} from '@/core/constants';
import type { BinParams } from '@/shared/types/bin';
import { isPartialMask } from '@/shared/utils/cellMask';
import type { DividerBedFit } from '@/shared/utils/dividerJoint';
import { resolveOverhang } from '@/shared/utils/overhang';
import { resolveSlant } from '@/shared/utils/slantPlan';
import type { SlantInputs } from '@/shared/utils/slantPlan';

/**
 * The fields the limit depends on. Loose so a caller can pass a whole
 * `BinParams`; a caller that leaves out the slant's inputs gets the upright
 * answer, since it could not have been showing a slant either.
 */
export type BinSplitFitParams = Pick<
  BinParams,
  'width' | 'depth' | 'gridUnitMm' | 'gridUnitMmY' | 'overhang' | 'cellMask' | 'splitToFitBed'
> &
  Partial<SlantInputs>;

/** A slanted bin is never split: vertical cut planes would cross its leaning body. */
function leansWhole(params: BinSplitFitParams): boolean {
  const { slant, base, slide, cutouts, style } = params;
  if (!slant || !base || !slide || !cutouts || !style) return false;
  return resolveSlant({ ...params, slant, base, slide, cutouts, style }) !== null;
}

/** One axis of {@link binSplitChunkUnits}. */
function axisChunkUnits(
  sizeUnits: number,
  gridUnitMm: number,
  bedMm: number,
  near: number,
  far: number
): number {
  if (sizeUnits * gridUnitMm + near + far <= bedMm) return sizeUnits;
  const cap = calcMaxGridUnitsForAxis(Math.max(0, bedMm - Math.max(near, far)), gridUnitMm);
  if (cap < sizeUnits) return cap;
  // Reached only when the cap alone would not cut: a symmetric overhang can
  // leave `cap >= sizeUnits` on an axis that still overruns as one part,
  // because `bedMm - max(near, far)` gives back the side the sum charged.
  // Reporting "needs split" while `getSplitPositions` returns no cut planes
  // would build one oversized piece and call it a split.
  //
  // Halving, not a fixed step down: the piece keeps one side's overhang against
  // half the nominal span, and a step is only a step for an axis big enough to
  // take one — a half-unit axis stepped down by half a unit is the same axis,
  // and reports no cut at all.
  return sizeUnits / 2;
}

type ChunkUnits = { width: number; depth: number };

export interface BinBedFit {
  /** What {@link binSplitChunkUnits} returns: the bin's own size when it prints whole. */
  readonly chunk: ChunkUnits;
  /**
   * The chunk for cutting square-on. Equals `chunk` unless `diagonal`, where it
   * is what a split the user opts into still cuts to.
   */
  readonly squareOn: ChunkUnits;
  /** The whole part overruns the bed square-on and at 90°, but fits lying at an angle. */
  readonly diagonal: boolean;
  /**
   * The part overruns the bed at every angle and its design turns splitting
   * off, so it prints whole anyway. `chunk` and `squareOn` are then its own
   * size, so nothing cuts it.
   */
  readonly keptWhole: boolean;
}

/**
 * {@link binSplitChunkUnits} plus whether the whole fit relies on lying the
 * part at an angle, for the one caller that offers the split anyway: a corner
 * of the bed can be blocked by clips or a purge line.
 */
export function binBedFit(
  params: BinSplitFitParams,
  printBedWidthMm: number,
  printBedDepthMm?: number
): BinBedFit {
  const own: ChunkUnits = { width: params.width, depth: params.depth };
  if (leansWhole(params)) return { chunk: own, squareOn: own, diagonal: false, keptWhole: false };
  const gridUnitMmX = params.gridUnitMm;
  const gridUnitMmY = params.gridUnitMmY ?? params.gridUnitMm;
  const bedDepthMm = printBedDepthMm ?? printBedWidthMm;
  const o = resolveOverhang(isPartialMask(params.cellMask) ? undefined : params.overhang);
  const along = (bedWidth: number, bedDepth: number): ChunkUnits => ({
    width: axisChunkUnits(params.width, gridUnitMmX, bedWidth, o.left, o.right),
    depth: axisChunkUnits(params.depth, gridUnitMmY, bedDepth, o.front, o.back),
  });
  const squareOn = pickBedOrientation(
    params.width,
    params.depth,
    along(printBedWidthMm, bedDepthMm),
    along(bedDepthMm, printBedWidthMm)
  );
  const cuts = params.width > squareOn.width || params.depth > squareOn.depth;
  const diagonal =
    cuts &&
    fitsBedAtAnyAngle(
      params.width * gridUnitMmX + o.left + o.right,
      params.depth * gridUnitMmY + o.front + o.back,
      printBedWidthMm,
      bedDepthMm
    );
  if (params.splitToFitBed === false) {
    return { chunk: own, squareOn: own, diagonal, keptWhole: cuts && !diagonal };
  }
  return { chunk: diagonal ? own : squareOn, squareOn, diagonal, keptWhole: false };
}

/**
 * Largest chunk, per axis, that THIS bin may be cut into for one build plate.
 *
 * NOT the bed's capacity — deliberately named apart from `calcMaxGridUnits`,
 * because it answers a different question and returns a different number for
 * the same bed. It hands straight to `getSplitPositions` /
 * `getSplitPieceCount`, and equals the axis's own size when nothing needs
 * cutting, which is what makes every `size > limit` gate read false.
 *
 * Overhang is suppressed for a partial cell mask, matching the geometry
 * pipeline: a custom shape defines its own footprint.
 *
 * The part can lie across the bed at 90°, so both orientations are charged and
 * `pickBedOrientation` chooses; the overhang stays on the bin's own sides, so
 * left/right are charged against whichever bed axis the width lies along. A
 * part that fits neither way but fits lying at an angle prints whole.
 */
export function binSplitChunkUnits(
  params: BinSplitFitParams,
  printBedWidthMm: number,
  printBedDepthMm?: number
): ChunkUnits {
  return binBedFit(params, printBedWidthMm, printBedDepthMm).chunk;
}

/**
 * The bed capacity a placed bin is drawn against (the grid badge, the 3D cut
 * lines, the inspector card), decided by {@link binBedFit} so it cuts exactly
 * where the print list and the layout ZIP cut.
 *
 * `calcBedCapacityForBin` charges the overhang only against the diagonal, so a
 * bin whose footprint fits but whose overhang overruns the bed read as fitting.
 * Where the fit agrees with it, its numbers stand: an axis that is not cut
 * keeps the bed's capacity rather than the bin's own size, which is what the
 * card states as the largest bin.
 */
export function placedBinBedCapacity(
  params: BinSplitFitParams,
  printBedWidthMm: number,
  printBedDepthMm?: number
): BedCapacity {
  const { width, depth } = params;
  const o = resolveOverhang(isPartialMask(params.cellMask) ? undefined : params.overhang);
  const nominal = calcBedCapacityForBin(
    width,
    depth,
    printBedWidthMm,
    params.gridUnitMm,
    printBedDepthMm,
    params.gridUnitMmY ?? params.gridUnitMm,
    { width: o.left + o.right, depth: o.front + o.back }
  );
  const fit = binBedFit({ ...params, splitToFitBed: true }, printBedWidthMm, printBedDepthMm);
  const cutWidth = width > fit.chunk.width;
  const cutDepth = depth > fit.chunk.depth;
  let capacity: BedCapacity;
  if (cutWidth || cutDepth) {
    capacity = {
      width: cutWidth ? fit.chunk.width : Math.max(nominal.width, width),
      depth: cutDepth ? fit.chunk.depth : Math.max(nominal.depth, depth),
    };
  } else if (width <= nominal.width && depth <= nominal.depth) {
    capacity = nominal;
  } else {
    capacity = { width, depth, ...(fit.diagonal ? { diagonal: true } : {}) };
  }
  return params.splitToFitBed === false ? keepWholeCapacity(width, depth, capacity) : capacity;
}

/** `keptWhole`: larger than the bed, and its design turns splitting off. */
export type PlacedBedFit = 'fits' | 'split' | 'keptWhole';

/** How a placed bin reads against the capacity of {@link placedBinBedCapacity}. */
export function placedBedFit(
  bin: { readonly width: number; readonly depth: number },
  capacity: BedCapacity
): PlacedBedFit {
  if (capacity.keptWhole) return 'keptWhole';
  return bin.width > capacity.width || bin.depth > capacity.depth ? 'split' : 'fits';
}

/**
 * A split cuts square-on even when the whole part would fit diagonally, since
 * that split is the user's choice.
 */
export function binNeedsSplit(
  size: { readonly width: number; readonly depth: number },
  fit: BinBedFit
): boolean {
  const overruns = size.width > fit.squareOn.width || size.depth > fit.squareOn.depth;
  return overruns && !fit.diagonal;
}

/**
 * The bed to give the export of a bin that ships in one piece, so a part
 * larger than the bin (a tray wider than it, a lid with a pull tab) is still
 * cut to fit. Undefined when the bin ships whole against the bed's advice:
 * its design turns splitting off, it fits only at an angle, or the user
 * exports an oversized bin uncut. Its parts then stay whole too.
 */
export function wholeBinPartsBedFit(
  params: BinSplitFitParams,
  nozzleSizeMm: number,
  printBedWidthMm: number,
  printBedDepthMm?: number
): (DividerBedFit & { readonly nozzleSizeMm: number }) | undefined {
  if (params.splitToFitBed === false) return undefined;
  const fit = binBedFit(params, printBedWidthMm, printBedDepthMm);
  if (fit.diagonal || binNeedsSplit(params, fit)) return undefined;
  const printBed = { widthMm: printBedWidthMm, depthMm: printBedDepthMm ?? printBedWidthMm };
  return { printBed, nozzleSizeMm };
}
