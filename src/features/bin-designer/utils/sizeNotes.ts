import type { TFunction } from '@/i18n';
import { DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants';
import { formatCompactMm } from '@/features/bin-designer/utils/compartmentDimensions';
import type { ResizeAxis } from '@/features/bin-designer/utils/compartmentResize';
import type { CompartmentSizeRefusal } from '@/features/bin-designer/utils/compartmentSizePlan';
import type { SizeLock } from '@/features/bin-designer/utils/partSize';

const { MIN_COMPARTMENT_SIZE } = DESIGNER_CONSTRAINTS;

const LOCKED_NOTES: Readonly<Record<SizeLock, Readonly<Record<ResizeAxis, string>>>> = {
  noNeighbor: {
    width: 'binDesigner.exactSizes.widthLocked',
    depth: 'binDesigner.exactSizes.depthLocked',
  },
  labelTabs: {
    width: 'binDesigner.exactSizes.labelTabs',
    depth: 'binDesigner.exactSizes.labelTabs',
  },
  dividers: {
    width: 'binDesigner.exactSizes.widthHeld',
    depth: 'binDesigner.exactSizes.depthHeld',
  },
};

export const lockedNote = (lock: SizeLock, axis: ResizeAxis, t: TFunction): string =>
  t(LOCKED_NOTES[lock][axis]);

/** `maxMm` is the largest size that fits, where there is one. */
export function refusalText(
  refusal: CompartmentSizeRefusal,
  maxMm: number | null,
  t: TFunction
): string {
  switch (refusal.kind) {
    case 'noInside':
      return t('binDesigner.exactSizes.noInside');
    case 'tapered':
      return t('binDesigner.exactSizes.tapered');
    case 'noRoom':
      return maxMm === null || maxMm < MIN_COMPARTMENT_SIZE
        ? t('binDesigner.exactSizes.noRoom', { min: MIN_COMPARTMENT_SIZE })
        : t('binDesigner.exactSizes.tooLarge', { max: formatCompactMm(maxMm) });
    case 'tooSmall':
      return t('binDesigner.exactSizes.tooSmall', { min: MIN_COMPARTMENT_SIZE });
    case 'gridLimit':
      return t('binDesigner.exactSizes.gridLimit');
    case 'labelTabs':
      return t('binDesigner.exactSizes.labelTabs');
    case 'spanCaptions':
      return t('binDesigner.exactSizes.spanCaptions');
    case 'notDivided':
    case 'noList':
    case 'captions':
    case 'notBuilt':
      return t('binDesigner.exactSizes.notBuilt');
  }
}
