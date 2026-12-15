import type { TextStyleDefaults } from '@/shared/types/bin';

/**
 * The smallest size that the size step writes with the type grown to `grownMm`.
 * It follows the growth, or a fit could still settle below it, and stops at the
 * tightest caption room, past which that caption would drop.
 */
export function sizeStepMinFontSize(
  style: Pick<TextStyleDefaults, 'fixedSize' | 'minFontSize'>,
  grownMm: number,
  minRoomMm: number | undefined
): number {
  if (minRoomMm === undefined) return style.minFontSize;
  const roomFloor = Math.floor(minRoomMm * 10) / 10;
  // A fixed size under the smallest size prints at the fixed size, so that
  // smallest size holds no caption, and kept past the room it drops one.
  const kept =
    style.fixedSize < style.minFontSize
      ? Math.min(style.minFontSize, roomFloor)
      : style.minFontSize;
  return Math.max(kept, Math.min(grownMm, roomFloor));
}
