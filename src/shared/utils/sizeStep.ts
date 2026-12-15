import type { TextStyleDefaults } from '@/shared/types/bin';

export interface SizeStepSizes {
  readonly fixedSize: number;
  readonly minFontSize: number;
}

/**
 * The sizes that the size step writes with the type grown to `grownMm`. The
 * smallest size follows the growth, or a fit could still settle below it, and
 * stops at the tightest caption room, past which that caption would drop.
 */
export function sizeStepSizes(
  style: Pick<TextStyleDefaults, 'sizeMode' | 'fixedSize' | 'minFontSize'>,
  grownMm: number,
  minRoomMm: number | undefined
): SizeStepSizes {
  if (minRoomMm === undefined) return { fixedSize: grownMm, minFontSize: style.minFontSize };
  const roomFloor = Math.floor(minRoomMm * 10) / 10;
  // A fixed size under the smallest size prints there, so a caption can fit a
  // room under the smallest size. Grown past that room, it could shrink no
  // lower than the smallest size and would drop. Lowering the smallest size
  // instead shrinks captions whose own style caps them at it.
  if (
    style.sizeMode === 'fixed' &&
    style.fixedSize < style.minFontSize &&
    roomFloor < style.minFontSize
  ) {
    return {
      fixedSize: Math.max(style.fixedSize, Math.min(grownMm, roomFloor)),
      minFontSize: style.minFontSize,
    };
  }
  return {
    fixedSize: grownMm,
    minFontSize: Math.max(style.minFontSize, Math.min(grownMm, roomFloor)),
  };
}
