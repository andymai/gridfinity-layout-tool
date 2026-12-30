import { CHECK_LIMITS } from '@/agent/contract';
import type { MemberedFinding } from '@/agent/contract';
import { isErr } from '@/core/result';
import { arrayInstanceCount } from '@/shared/utils/cutoutArray';
import { withinWork } from '@/shared/utils/workBudget';
import type { WorkBudget } from '@/shared/utils/workBudget';
import type { BinParams } from '../types';
import { checkDesignOnBedMembers } from './designChecks';
import { pocketFindingMembers } from './pocketFindings';

/**
 * The designer's checks of a design on a print bed, then the cutout editor's
 * checks of the pockets on a solid floor, with the members of each finding.
 * /check in the app and the MCP server both run this, the server on a budget.
 */
export function checkBinDesignMembers(
  params: BinParams,
  bedWidthMm: number,
  bedDepthMm: number,
  work?: WorkBudget
): MemberedFinding[] {
  const overCopies = pocketCopies(params) > CHECK_LIMITS.POCKET_COPIES;
  const pockets = withinWork(work, () => (overCopies ? [] : pocketFindingMembers(params)));
  const tooMany = { code: 'pocketsTooMany', severity: 'warning' } as const;
  return [
    ...checkDesignOnBedMembers(params, bedWidthMm, bedDepthMm),
    ...(overCopies ? [{ finding: tooMany, members: [] }] : []),
    ...(isErr(pockets)
      ? [{ finding: { ...tooMany, key: 'outline' }, members: [] }]
      : pockets.value),
  ];
}

// A link is input from anyone, and the pair check grows with the square of the copies.
/** An upper bound of the copies that the pocket checks place: a group repeats each member. */
export function pocketCopies(params: BinParams): number {
  if (!params.base.solid) return 0;
  const groups = new Map<string, { members: number; repeat: number }>();
  let copies = 0;
  for (const cutout of params.cutouts) {
    if (cutout.hidden === true) continue;
    const repeat = cutout.array ? arrayInstanceCount(cutout.array) : 1;
    if (cutout.groupId === null) {
      copies += repeat;
      continue;
    }
    const group = groups.get(cutout.groupId) ?? { members: 0, repeat: 1 };
    groups.set(cutout.groupId, {
      members: group.members + 1,
      repeat: Math.max(group.repeat, repeat),
    });
  }
  for (const group of groups.values()) copies += group.members * group.repeat;
  return copies;
}
