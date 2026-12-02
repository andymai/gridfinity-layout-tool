import { PUZZLE_PROTRUSION } from '@/shared/constants/connectors';
import type { BinParams } from '@/shared/types/bin';
import { binBedFit } from './binSplitFit';
import { dividerJointClearance } from './dividerJoint';
import type { DividerBedFit } from './dividerJoint';
import { getSplitPlanePositionsMm } from './splitPositions';

/** Cut planes in mm from the bin's centre: `x` planes of constant X, `y` of constant Y. */
export interface LidSeams {
  readonly x: readonly number[];
  readonly y: readonly number[];
}

/**
 * Where a lid is cut for the bed. The lid has the bin's footprint, so it takes
 * the bin's own fit, on a bed made smaller by the tongue that one part of each
 * seam carries past its cut face.
 */
export function planLidSeams(params: BinParams, fit: DividerBedFit): LidSeams {
  const reach = PUZZLE_PROTRUSION + dividerJointClearance(fit.nozzleSizeMm);
  const { squareOn } = binBedFit(
    params,
    fit.printBed.widthMm - reach,
    fit.printBed.depthMm - reach
  );
  return {
    x: getSplitPlanePositionsMm(params.width, squareOn.width, params.gridUnitMm),
    y: getSplitPlanePositionsMm(
      params.depth,
      squareOn.depth,
      params.gridUnitMmY ?? params.gridUnitMm
    ),
  };
}
