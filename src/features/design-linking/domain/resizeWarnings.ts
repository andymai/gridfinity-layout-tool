import type { ToastType } from '@/core/store/toast';
import { DESIGNER_CONSTRAINTS } from '@/features/bin-designer';
import type { TFunction } from '@/i18n';
import type { ResizeEffects } from '../types';
import type { ResizeLimit } from './resizeLimits';

/** What to tell the person about the inside of a design that took a new size. */
export function resizeWarnings(
  { clippedCutouts = 0, compartmentsTooSmall = false }: ResizeEffects,
  t: TFunction
): string[] {
  return [
    ...(clippedCutouts > 0
      ? [t('binDesigner.cutoutEditor.offBoardWarning', { count: clippedCutouts })]
      : []),
    ...(compartmentsTooSmall ? [t('binDesigner.batchExport.skip.compartments')] : []),
  ];
}

export interface ResizeNotice {
  readonly message: string;
  readonly type: ToastType;
  readonly duration: number;
}

/** For a size that the designer cannot hold. */
export function limitNotice(limit: ResizeLimit, name: string, t: TFunction): ResizeNotice {
  const { MAX_DIMENSION, MAX_FOOTPRINT, MAX_PATTERN_DIMENSION } = DESIGNER_CONSTRAINTS;
  const message =
    limit === 'pattern'
      ? t('designLinking.toast.resizePastPatternLimit', { name, max: MAX_PATTERN_DIMENSION })
      : t('designLinking.toast.resizePastSizeLimit', {
          name,
          max: MAX_DIMENSION,
          area: MAX_FOOTPRINT,
        });
  return { message, type: 'info', duration: 4000 };
}

/** For the other bins of a resized design. */
export function cascadeNotice(
  { resized, refused, locked }: { resized: number; refused: number; locked: number },
  t: TFunction
): ResizeNotice {
  const result = t('designLinking.toast.cascadedResize', { count: resized });
  if (refused > 0) {
    const exceptions = t('designLinking.toast.refusedNoRoom', { count: refused });
    const message = t('designLinking.toast.withExceptions', { result, exceptions });
    return { message, type: 'info', duration: 4000 };
  }
  const message =
    locked > 0
      ? t('designLinking.toast.withExceptions', {
          result,
          exceptions: t('designLinking.toast.syncSkippedLocked', { count: locked }),
        })
      : result;
  return { message, type: 'success', duration: 2000 };
}
