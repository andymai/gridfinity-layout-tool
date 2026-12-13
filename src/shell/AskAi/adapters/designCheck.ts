import { addedFindings } from '@/agent/changes/findingDiff';
import { CHECK_LIMITS } from '@/agent/contract';
import type { ChangeFinding, CheckFinding, MemberedFinding } from '@/agent/contract';
import { useLayoutStore } from '@/core/store';
import type { BinParams } from '@/features/bin-designer/types';
import { checkBinDesignMembers } from '@/features/bin-designer/utils/binDesignChecks';
import { holdPocketOutlines } from './pocketFindings';

/**
 * The bin designer's /check of a design on the open layout's print bed, once
 * the outlines of its model pockets load. `current` gives the design to check
 * after that wait, which for the live design can have changed.
 */
export async function checkDesignMembers(
  params: BinParams,
  current: () => BinParams = () => params
): Promise<MemberedFinding[]> {
  const release = await holdPocketOutlines(params);
  try {
    const { layout } = useLayoutStore.getState();
    return checkBinDesignMembers(
      current(),
      layout.printBedSize,
      layout.printBedDepth ?? layout.printBedSize
    );
  } finally {
    release();
  }
}

export async function checkDesignFindings(
  params: BinParams,
  current: () => BinParams = () => params
): Promise<CheckFinding[]> {
  const found = await checkDesignMembers(params, current);
  return found.slice(0, CHECK_LIMITS.FINDINGS).map((one) => one.finding);
}

/**
 * The findings of `after`, each marked when it is not on `before`. A design
 * with no `before`, such as a new one, adds each of its findings. A check
 * that throws gives `checksFailed`, so it never reads as a clean run.
 */
export async function changeChecksOf(
  after: BinParams,
  before: BinParams | null
): Promise<{ findings: ChangeFinding[] } | { checksFailed: true }> {
  try {
    const found = await checkDesignMembers(after);
    const had = before === null ? [] : await checkDesignMembers(before);
    const added = new Set(addedFindings(had, found));
    return {
      findings: found
        .slice(0, CHECK_LIMITS.FINDINGS)
        .map((one) => ({ ...one.finding, added: added.has(one) })),
    };
  } catch {
    return { checksFailed: true };
  }
}
