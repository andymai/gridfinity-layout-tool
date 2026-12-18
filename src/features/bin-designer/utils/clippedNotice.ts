import type { TFunction } from '@/i18n';
import { MAX_LID_CUTOUTS, MAX_RAISED_SHAPES } from '@/features/bin-designer/types';
import type { CutoutTarget } from '@/features/bin-designer/types/uiState';

/** The toast for a batch that a capped board took only part of. */
export function clippedNotice(
  t: TFunction,
  target: CutoutTarget,
  added: number,
  requested: number
): string {
  return target === 'raised'
    ? t('toast.raisedClipped', { added, requested, max: MAX_RAISED_SHAPES })
    : t('toast.cutoutsClipped', { added, requested, max: MAX_LID_CUTOUTS });
}
