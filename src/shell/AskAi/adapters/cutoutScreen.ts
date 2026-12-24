import type { CutoutScreen } from '@/agent/contract/cutoutScreen';
import type { OnScreen } from '@/agent/contract/onScreen';
import { getOffBoardCutoutIds } from '@/features/bin-designer/components/panel/CutoutsSection/offBoardCutouts';
import {
  binBoard,
  offFloorIds,
} from '@/features/bin-designer/components/panel/CutoutsSection/packIntoBin';
import type { BinParams } from '@/features/bin-designer/types';
import { pocketFindings } from '@/features/bin-designer/utils/pocketFindings';

export function cutoutScreenOf(params: BinParams, place: string): CutoutScreen | undefined {
  if (place !== 'app/designer/cutouts') return undefined;
  // The hint runs as each question goes, so a throw here would stop the question.
  try {
    // No bound on the copies, unlike /check: the board runs these checks on each edit,
    // so a read costs about one edit.
    const shown = getOffBoardCutoutIds(params.cutouts, binBoard(params)).size;
    return {
      findings: pocketFindings(params),
      hiddenOffBoard: Math.max(0, shown - offFloorIds(params).size),
    };
  } catch {
    return undefined;
  }
}

export function cutoutOnScreen(screen: CutoutScreen | undefined): OnScreen | undefined {
  if (screen === undefined) return undefined;
  return screen.findings.length > 0 || screen.hiddenOffBoard > 0 ? 'warnings' : undefined;
}
