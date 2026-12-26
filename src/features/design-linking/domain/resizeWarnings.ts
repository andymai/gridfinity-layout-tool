import type { TFunction } from '@/i18n';
import type { ResizeEffects } from '../types';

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
