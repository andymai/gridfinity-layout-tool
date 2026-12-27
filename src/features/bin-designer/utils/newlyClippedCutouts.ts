import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { lidCutoutWindow } from '@/shared/utils/lidCutoutPlan';
import {
  getOffBoardCutoutIds,
  type CutoutBoard,
} from '../components/panel/CutoutsSection/offBoardCutouts';
import { binBoard } from '../components/panel/CutoutsSection/packIntoBin';

function clippedIds(params: BinParams): Set<string> {
  const past = (cutouts: readonly Cutout[] | undefined, board: CutoutBoard): string[] => [
    ...getOffBoardCutoutIds(
      (cutouts ?? []).filter((cutout) => cutout.hidden !== true),
      board
    ),
  ];
  const board = binBoard(params);
  const lidWindow = lidCutoutWindow(params);
  const lidBoard = { ...board, mask: undefined, lidWindow: lidWindow ?? undefined };
  return new Set([
    ...past(params.cutouts, board),
    ...past(params.raisedShapes, board),
    ...(lidWindow ? past(params.lid.cutouts, lidBoard) : []),
  ]);
}

/** How many visible cutouts `after` cuts off at the edge that `before` did not. */
export function newlyClippedCutouts(before: BinParams, after: BinParams): number {
  const was = clippedIds(before);
  return [...clippedIds(after)].filter((id) => !was.has(id)).length;
}
