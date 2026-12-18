import type { BinParams } from '@/shared/types/bin';
import { isNestingBase, isRaisedShapeKind } from '@/shared/types/bin';
import { LIP_SMALL_TAPER, MIN_BODY_WALL_MM } from '@/shared/generation/generatorConstants';
import { socketHeightMm } from '@/shared/printSettings/gridfinityGeometry';
import { isLiteFloorOpen, resolveBinFloorMm } from './slotMath';

/**
 * Whether the bin has a closed floor for raised shapes to stand on. A solid
 * body, an opened lite floor and a Nesting body all replace the floor that the
 * shapes are measured from, so on those the list is inert.
 */
export function raisedShapesFloor(params: BinParams): boolean {
  const { base } = params;
  const socketless = base.style === 'flat' || base.style === 'lid';
  const solid = base.solid || (base.tile === true && !socketless);
  return params.style === 'standard' && !solid && !isLiteFloorOpen(params) && !isNestingBase(base);
}

/**
 * Whether the worker stands the design's raised shapes on its floor. Filters
 * as `raisedBuildList` does: a list of hidden shapes builds no roots, so it
 * must not lock the floor pattern.
 */
export function raisedShapesBuild(params: BinParams): boolean {
  return (
    raisedShapesFloor(params) &&
    (params.raisedShapes ?? []).some((c) => c.hidden !== true && isRaisedShapeKind(c.shape))
  );
}

/**
 * Whether the floor pattern keeps the raised-shapes editor shut. A list that
 * builds wins, as it does in the worker: the engine then locks the pattern, so
 * shutting the editor too would leave a design that carries both with no way
 * to turn either off.
 */
export function floorPatternShutsRaisedShapes(params: BinParams): boolean {
  return params.floorPattern?.enabled === true && !raisedShapesBuild(params);
}

/**
 * The tallest a raised shape builds: from the floor top to the interior
 * ceiling, where dividers stop. Mirrors `deriveDimensions` term for term.
 */
export function raisedShapeMaxHeightMm(params: BinParams): number {
  const { base } = params;
  const socketless = base.style === 'flat' || base.style === 'lid';
  if (base.tile === true && !socketless) return 0;
  const totalH = params.height * params.heightUnitMm;
  const wallHeight = socketless
    ? totalH
    : Math.max(totalH - socketHeightMm(base.lowProfile), MIN_BODY_WALL_MM);
  const ceiling = Math.max(0, base.stackingLip ? wallHeight - LIP_SMALL_TAPER : wallHeight);
  return Math.max(0, ceiling - resolveBinFloorMm(params));
}
