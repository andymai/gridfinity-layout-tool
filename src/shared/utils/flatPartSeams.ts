import { PUZZLE_PROTRUSION } from '@/shared/constants/connectors';
import { dividerJointClearance } from './dividerJoint';
import type { DividerBedFit } from './dividerJoint';

/** Seam offsets in mm from the part's own centre, along its width and its depth. */
export interface FlatPartSeams {
  readonly x: readonly number[];
  readonly y: readonly number[];
}

function axisParts(lengthMm: number, bedMm: number, reachMm: number): number {
  if (lengthMm <= bedMm) return 1;
  const usable = bedMm - reachMm;
  return usable > 0 ? Math.ceil(lengthMm / usable) : Number.POSITIVE_INFINITY;
}

function evenSeams(lengthMm: number, parts: number): number[] {
  return Array.from({ length: parts - 1 }, (_, i) => (lengthMm * (i + 1)) / parts - lengthMm / 2);
}

/**
 * Seams that cut a `widthMm` by `depthMm` part into the fewest equal parts
 * that fit the bed, each with room for the tongue it can carry. The part can
 * lie along the bed or across it. Empty when the part fits whole, or when the
 * bed leaves no room for a jointed part.
 */
export function planFlatPartSeams(
  widthMm: number,
  depthMm: number,
  fit: DividerBedFit
): FlatPartSeams {
  const reach = PUZZLE_PROTRUSION + dividerJointClearance(fit.nozzleSizeMm);
  const { widthMm: bedW, depthMm: bedD } = fit.printBed;
  const along = { x: axisParts(widthMm, bedW, reach), y: axisParts(depthMm, bedD, reach) };
  const across = { x: axisParts(widthMm, bedD, reach), y: axisParts(depthMm, bedW, reach) };
  const best = across.x * across.y < along.x * along.y ? across : along;
  if (!Number.isFinite(best.x * best.y)) return { x: [], y: [] };
  return { x: evenSeams(widthMm, best.x), y: evenSeams(depthMm, best.y) };
}
