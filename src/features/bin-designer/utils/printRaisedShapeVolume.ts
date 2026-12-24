import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { isRaisedShapeKind } from '@/features/bin-designer/types/raisedShape';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import { openingAreaMm2, openingPerimeterMm, sumOverCutoutList } from '@/shared/utils/fitTestPlan';
import { raisedShapesBuild } from '@/shared/utils/raisedShapes';

/**
 * Material the raised shapes add, as prisms of their outline. The top round
 * and the root flare are left out: on a peg they trade a few percent each way.
 */
export const raisedShapesVolume = (params: BinParams, ceilingMm: number): number =>
  sumOverHeight(params, ceilingMm, openingAreaMm2);

/** The sides of the same prisms, which a slicer prints as walls. */
export const raisedShapesWallArea = (params: BinParams, ceilingMm: number): number =>
  sumOverHeight(params, ceilingMm, openingPerimeterMm);

function sumOverHeight(
  params: BinParams,
  ceilingMm: number,
  sizeOf: (outline: Cutout) => number
): number {
  if (!raisedShapesBuild(params) || ceilingMm <= 0) return 0;
  const shapes = (params.raisedShapes ?? [])
    .filter((c) => c.hidden !== true && isRaisedShapeKind(c.shape))
    .flatMap((shape) =>
      // Copy i of every member of a repeated group builds together, so each
      // copy is its own group for the largest-member bound.
      expandCutoutArray(shape).map((copy, i) =>
        copy.groupId === null ? copy : { ...copy, groupId: `${copy.groupId}#${i}` }
      )
    );
  return sumOverCutoutList(
    shapes,
    (shape) => sizeOf({ ...shape, clearance: 0 }) * Math.min(Math.max(0, shape.cutDepth), ceilingMm)
  );
}
