import type { BinParams } from '@/shared/types/bin';
import { isNestingBase } from '@/shared/types/bin';
import { isLiteFloorOpen } from './slotMath';

/**
 * Whether the worker stands the design's raised shapes on its floor. A solid
 * body, an opened lite floor and a Nesting body all replace the floor that the
 * shapes are measured from, so on those the list is inert.
 */
export function raisedShapesBuild(params: BinParams): boolean {
  const { base } = params;
  const socketless = base.style === 'flat' || base.style === 'lid';
  const solid = base.solid || (base.tile === true && !socketless);
  return (
    params.style === 'standard' &&
    !solid &&
    !isLiteFloorOpen(params) &&
    !isNestingBase(base) &&
    (params.raisedShapes?.length ?? 0) > 0
  );
}
