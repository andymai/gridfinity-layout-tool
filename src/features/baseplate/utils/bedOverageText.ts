import type { TFunction } from '@/i18n';
import type { PieceBedOverage } from '@/features/baseplate/types/tiling';

/**
 * `named` is off for a plate in one piece: nobody has seen the label of that
 * piece, and "A1" is also the name of a popular printer.
 */
export function bedOverageText(
  t: TFunction,
  overages: readonly PieceBedOverage[],
  named: boolean
): string {
  const mm = Math.ceil(Math.max(...overages.map((o) => Math.max(o.overWidthMm, o.overDepthMm))));
  const text = t('baseplate.splitOverBed', { mm });
  if (!named) return text;
  return `${t('baseplate.pieceLabel', { label: overages.map((o) => o.label).join(', ') })}: ${text}`;
}
