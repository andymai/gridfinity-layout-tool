import type { TFunction } from '@/i18n';
import type { PlatePart, PlateSide } from '../../utils/plateParts';

const PADDING_NAMES: Readonly<Record<PlateSide, string>> = {
  left: 'baseplate.part.paddingLeft',
  right: 'baseplate.part.paddingRight',
  front: 'baseplate.part.paddingFront',
  back: 'baseplate.part.paddingBack',
};

export function platePartName(part: PlatePart, t: TFunction): string {
  if (part.kind === 'grid') return t('baseplate.part.grid');
  if (part.kind === 'piece') return t('baseplate.pieceLabel', { label: part.label });
  return t(PADDING_NAMES[part.side]);
}
