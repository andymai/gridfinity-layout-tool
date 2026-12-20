import type { BinParams } from '@/features/bin-designer/types';
import { binDimensions } from '@/shared/utils/binDimensions';
import { dividersRiseIntoLip } from '@/shared/utils/compartmentCavities';
import {
  calculateDividerHeight,
  compartmentDividerCeiling,
  MIN_COMPARTMENT_DIVIDER_HEIGHT,
} from '@/shared/utils/slotMath';

export interface DividerHeightRange {
  readonly min: number;
  readonly auto: number;
  readonly max: number;
  readonly aboveAuto: boolean;
}

const tenth = (value: number): number => Math.round(value * 10) / 10;

export function dividerHeightRange(params: BinParams): DividerHeightRange {
  const auto = calculateDividerHeight(
    { height: 'auto' },
    binDimensions(params).wallHeight,
    params.base.stackingLip
  );
  const ceiling = compartmentDividerCeiling(auto, dividersRiseIntoLip(params));
  const aboveAuto = ceiling > auto;
  return {
    min: MIN_COMPARTMENT_DIVIDER_HEIGHT,
    auto,
    max: aboveAuto ? Math.floor(ceiling * 10 + 1e-6) / 10 : tenth(auto),
    aboveAuto,
  };
}

export function commitDividerHeight(value: number, range: DividerHeightRange): number | 'auto' {
  const rounded = tenth(value);
  if (!range.aboveAuto && rounded >= tenth(range.auto)) return 'auto';
  return Math.min(range.max, Math.max(range.min, rounded));
}
