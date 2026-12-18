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

/** The toast for one shape that a full board refused. */
export function fullNotice(t: TFunction, target: CutoutTarget): string {
  return target === 'raised'
    ? t('binDesigner.raisedShapes.full', { max: MAX_RAISED_SHAPES })
    : t('binDesigner.lid.editCutoutsFull', { max: MAX_LID_CUTOUTS });
}
