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
  sumOverHeight(params, ceilingMm, (outline, heightMm) => openingAreaMm2(outline) * heightMm);

/** What the walls of the same prisms leave to the infill, above `missingShellMm` of solid layers. */
export const raisedShapesCore = (
  params: BinParams,
  ceilingMm: number,
  sideMm: number,
  missingShellMm: number
): number =>
  sumOverHeight(params, ceilingMm, (outline, heightMm) =>
    Math.max(
      0,
      openingAreaMm2(outline) * (heightMm - missingShellMm) -
        openingPerimeterMm(outline) * heightMm * sideMm
    )
  );

function sumOverHeight(
  params: BinParams,
  ceilingMm: number,
  valueOf: (outline: Cutout, heightMm: number) => number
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
  return sumOverCutoutList(shapes, (shape) =>
    valueOf({ ...shape, clearance: 0 }, Math.min(Math.max(0, shape.cutDepth), ceilingMm))
  );
}
