import type { BinParams } from '@/features/bin-designer/types';
import { labelTabInteriorDims } from '@/shared/utils/labelTabPlan';
import type { TypeMeasurer } from '@/shared/utils/typePlan';
import { computeWallTextLayouts } from '@/shared/utils/wallTextPlan';
import type { WallTextLayout } from '@/shared/utils/wallTextPlan';

export function designWallTextLayouts(params: BinParams, measurer: TypeMeasurer): WallTextLayout[] {
  const interior = labelTabInteriorDims(params);
  if (!interior) return [];
  return computeWallTextLayouts(
    params,
    { ...interior, solid: params.base.solid, isSlotted: params.style === 'slotted' },
    measurer
  );
}
