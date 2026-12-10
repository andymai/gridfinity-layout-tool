import type { BinParams } from '@/features/bin-designer';
import {
  DESIGNER_CONSTRAINTS,
  fitsFootprint,
  fitsPatternSize,
  hasPatternSizeLimit,
} from '@/features/bin-designer';

export type ResizeLimit = 'size' | 'pattern';

/**
 * The designer limit a layout resize would take a linked design past, or null
 * when it fits. The layout grid allows larger bins than a design may hold, and
 * cloud sync refuses a design past these limits.
 */
export function resizeLimitBreached(
  params: Pick<BinParams, 'wallPattern' | 'floorPattern' | 'cellMask'>,
  size: { readonly width: number; readonly depth: number }
): ResizeLimit | null {
  const { MIN_DIMENSION, MAX_DIMENSION } = DESIGNER_CONSTRAINTS;
  const inRange = (side: number): boolean => side >= MIN_DIMENSION && side <= MAX_DIMENSION;
  if (!inRange(size.width) || !inRange(size.depth) || !fitsFootprint(size.width, size.depth)) {
    return 'size';
  }
  if (hasPatternSizeLimit(params) && !fitsPatternSize(size.width, size.depth)) return 'pattern';
  return null;
}
