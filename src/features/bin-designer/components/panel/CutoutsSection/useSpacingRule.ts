import { useMemo } from 'react';
import type { BinParams } from '@/features/bin-designer/types';
import type { CutoutBoard } from './offBoardCutouts';
import { spacingRule, type SpacingRule } from './spacingLimit';

/**
 * The keep-apart rule a cutout editor limits moves by, or undefined on a lid.
 * Built from the board's plain values, so a board object made fresh on each
 * render does not rebuild it.
 */
export function useSpacingRule(
  params: BinParams,
  { width, depth, meshAssets }: Pick<CutoutBoard, 'width' | 'depth' | 'meshAssets'>,
  onLid: boolean
): SpacingRule | undefined {
  return useMemo(
    () =>
      onLid ? undefined : spacingRule(params, { width, depth, mask: params.cellMask, meshAssets }),
    [onLid, params, width, depth, meshAssets]
  );
}
