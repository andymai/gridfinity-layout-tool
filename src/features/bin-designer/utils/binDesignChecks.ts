import { CHECK_LIMITS } from '@/agent/contract';
import type { MemberedFinding } from '@/agent/contract';
import { arrayInstanceCount } from '@/shared/utils/cutoutArray';
import type { BinParams, Cutout } from '../types';
import { checkDesignOnBedMembers } from './designChecks';
import { pocketFindingMembers } from './pocketFindings';

/**
 * The designer's checks of a design on a print bed, then the cutout editor's
 * checks of the pockets on a solid floor, with the members of each finding.
 * /check in the app and the MCP server both run this.
 */
export function checkBinDesignMembers(
  params: BinParams,
  bedWidthMm: number,
  bedDepthMm: number
): MemberedFinding[] {
  return [
    ...checkDesignOnBedMembers(params, bedWidthMm, bedDepthMm),
    ...(pocketCopies(params) > CHECK_LIMITS.POCKET_COPIES
      ? [
          {
            finding: { code: 'pocketsTooMany' as const, severity: 'warning' as const },
            members: [],
          },
        ]
      : pocketFindingMembers(params)),
  ];
}

export function pocketCopies(params: BinParams): number {
  return params.base.solid ? cutoutCopies(params.cutouts) : 0;
}

// A link is input from anyone, and the pair check grows with the square of the copies.
/** An upper bound of the copies that the pocket checks place: a group repeats each member. */
export function cutoutCopies(cutouts: readonly Cutout[]): number {
  const groups = new Map<string, { members: number; repeat: number }>();
  let copies = 0;
  for (const cutout of cutouts) {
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
