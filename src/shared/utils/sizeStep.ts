import type { TextStyleDefaults } from '@/shared/types/bin';

export interface SizeStepSizes {
  readonly fixedSize: number;
  readonly minFontSize: number;
}

/**
 * Whether the size step can grow the type with no caption dropped. A caption in
 * a room under the smallest size prints only at a fixed size under it: a larger
 * fixed size drops it, and a lower smallest size would shrink the captions that
 * their own style caps at it.
 */
export function sizeStepFits(minFontSize: number, minRoomMm: number | undefined): boolean {
  return minRoomMm === undefined || minRoomMm >= minFontSize;
}

/**
 * The sizes that the size step writes with the type grown to `grownMm`. The
 * smallest size follows the growth, or a fit could still settle below it, and
 * stops at the tightest caption room, past which that caption would drop.
 */
export function sizeStepSizes(
  style: Pick<TextStyleDefaults, 'minFontSize'>,
  grownMm: number,
  minRoomMm: number | undefined
): SizeStepSizes {
  const minFontSize =
    minRoomMm === undefined
      ? style.minFontSize
      : Math.max(style.minFontSize, Math.min(grownMm, Math.floor(minRoomMm * 10) / 10));
  return { fixedSize: grownMm, minFontSize };
}
