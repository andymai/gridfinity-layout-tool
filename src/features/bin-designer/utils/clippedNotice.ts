import type { TFunction } from '@/i18n';
import { MAX_LID_CUTOUTS, MAX_RAISED_SHAPES } from '@/features/bin-designer/types';
import type { CutoutTarget } from '@/features/bin-designer/types/uiState';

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

/** Copies left out because they would land over a missing part of the bin. */
export function offShapeNotice(t: TFunction, added: number, requested: number): string {
  return added === 0 ? t('toast.copyOffShape') : t('toast.copiesOffShape', { added, requested });
}

export function fullNotice(t: TFunction, target: CutoutTarget): string {
  return target === 'raised'
    ? t('binDesigner.raisedShapes.full', { max: MAX_RAISED_SHAPES })
    : t('binDesigner.lid.editCutoutsFull', { max: MAX_LID_CUTOUTS });
}
