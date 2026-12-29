import type { BinParams } from '@/features/bin-designer/types';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { labelTabInteriorDims } from '@/shared/utils/labelTabPlan';
import type { TypeMeasurer } from '@/shared/utils/typePlan';
import { computeWallTextLayouts } from '@/shared/utils/wallTextPlan';
import type { WallTextLayout } from '@/shared/utils/wallTextPlan';

export function designWallTextLayouts(params: BinParams, measurer: TypeMeasurer): WallTextLayout[] {
  const interior = labelTabInteriorDims(params);
  if (!interior) return [];
  const { innerW, innerD } = cutoutInterior(params);
  return computeWallTextLayouts(
    params,
    {
      ...interior,
      innerW,
      innerD,
      solid: params.base.solid,
      isSlotted: params.style === 'slotted',
    },
    measurer
  );
}
