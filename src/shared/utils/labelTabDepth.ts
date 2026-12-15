import type { BinParams } from '@/shared/types/bin';
import { defaultLabelShelfTopMm } from '@/shared/constants/labelPlates';
import { labelShelfCollarRoomMm } from '@/shared/utils/labelTabPlan';

/**
 * The label change that sets a tab depth. An explicit shelf height must stay
 * above the depth, so it is lifted with it, and a written height follows the
 * wall height as `updateLabel` makes it. The lift stops at that wall's default
 * shelf top, past which the planner drops every tab. The worker plans a deeper
 * tab with this patch, and the panels write the same one.
 *
 * `interiorHeightMm` is the pipeline's `interiorHeight`, before the collar.
 */
export function tabDepthPatch(
  params: BinParams,
  interiorHeightMm: number,
  depth: number
): Partial<BinParams['label']> {
  const { label } = params;
  if (label.height === undefined || label.height > depth) return { depth };
  const shelfTopMm = defaultLabelShelfTopMm(
    interiorHeightMm + labelShelfCollarRoomMm(params),
    params.base.stackingLip,
    label
  );
  return { depth, height: Math.min(depth + 1, shelfTopMm), followsExtraWallHeight: true };
}
