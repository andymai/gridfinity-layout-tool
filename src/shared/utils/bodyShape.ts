/**
 * The outline a bin's body is built on: the grid cells of its shape, grown by
 * its overhang. The base stays on the cells, so sockets, magnet holes and the
 * pocket frame read `params.cellMask`, and walls read {@link bodyMask}.
 */

import type { OverhangConfig } from '@/core/types';
import type { BinParams } from '@/shared/types/bin';
import { isPartialMask, maskShift } from '@/shared/utils/cellMask';
import type { CellMask, MaskShift, ShiftedMask } from '@/shared/utils/cellMask';
import { overhangBaseSides, overhangEnabled, resolveOverhang } from '@/shared/utils/overhang';
import type { ResolvedOverhang } from '@/shared/utils/overhang';

type ShapeParams = Pick<BinParams, 'overhang' | 'cellMask'>;
type BodyMaskParams = ShapeParams & Pick<BinParams, 'gridUnitMm' | 'gridUnitMmY'>;

/** A custom shape grows only by an overhang set for it: older designs hold one that never printed. */
const suppressed = (params: ShapeParams): boolean =>
  isPartialMask(params.cellMask) && params.overhang?.customShape !== true;

/**
 * The overhang the body is built with. A custom shape has straight walls and no
 * feet under the overhang, so it grows by the width at the base.
 */
export function bodyOverhang(params: ShapeParams): ResolvedOverhang {
  if (suppressed(params)) return resolveOverhang(undefined);
  const resolved = resolveOverhang(params.overhang);
  if (!isPartialMask(params.cellMask)) return resolved;
  return { ...overhangBaseSides(resolved), feet: false, taper: null };
}

/** Whether the overhang control reads as on. */
export function bodyOverhangEnabled(params: ShapeParams): boolean {
  return !suppressed(params) && overhangEnabled(params.overhang);
}

const shifted = new WeakMap<CellMask, ShiftedMask>();

const sameShift = (a: MaskShift | undefined, b: MaskShift): boolean =>
  a?.left === b.left && a.right === b.right && a.front === b.front && a.back === b.back;

/**
 * The custom shape whose outline the walls follow, or undefined for a
 * rectangle. Safe to call on params that already hold a body mask.
 */
export function bodyMask(params: BodyMaskParams): CellMask | undefined {
  const mask = params.cellMask;
  if (!isPartialMask(mask)) return undefined;
  const o = bodyOverhang(params);
  const unitX = params.gridUnitMm;
  const unitY = params.gridUnitMmY ?? unitX;
  const shift: MaskShift = {
    left: o.left / unitX,
    right: o.right / unitX,
    front: o.front / unitY,
    back: o.back / unitY,
  };
  const { cols, rows, cells } = mask;
  if (Object.values(shift).every((side) => side === 0)) {
    return maskShift(mask) ? { cols, rows, cells } : mask;
  }
  if (sameShift(maskShift(mask), shift)) return mask;
  // The outline caches key on the mask object, so one shift keeps one object.
  const held = shifted.get(mask);
  if (held && sameShift(held.shift, shift)) return held;
  const next: ShiftedMask = { cols, rows, cells, shift };
  shifted.set(mask, next);
  return next;
}

/** The params with the body's outline in place of the painted cells. */
export function withBodyMask<T extends BodyMaskParams>(params: T): T {
  const mask = bodyMask(params);
  return mask === undefined || mask === params.cellMask ? params : { ...params, cellMask: mask };
}

/**
 * Marks an overhang as set for a custom shape, when this edit is what set it:
 * the overhang changed on a custom shape, or a rectangle that had one on became
 * a custom shape.
 */
export function withShapeOverhang<T extends ShapeParams>(before: ShapeParams, after: T): T {
  const overhang: OverhangConfig | undefined = after.overhang;
  if (!overhang || overhang.customShape === true || !isPartialMask(after.cellMask)) return after;
  const setHere = isPartialMask(before.cellMask)
    ? overhang !== before.overhang
    : overhangEnabled(overhang);
  return setHere ? { ...after, overhang: { ...overhang, customShape: true } } : after;
}
