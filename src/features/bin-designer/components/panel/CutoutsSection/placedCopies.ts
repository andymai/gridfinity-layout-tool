import type { Cutout, GroupOp } from '@/features/bin-designer/types';
import { DEFAULT_GROUP_OP } from '@/features/bin-designer/types';
import { expandCutoutArray, expandCutoutGroup } from '@/shared/utils/cutoutArray';

export interface PlacedCopy {
  readonly cutout: Cutout;
  /** The stored cutout the copy comes from. */
  readonly owner: string;
  /** One pocket: an ungrouped copy, or one copy of a union group. */
  readonly unit: string;
}

/**
 * Every pocket the cutouts cut, one entry per placed copy, with repeats and
 * union groups expanded the way the generator cuts them: a legacy group can
 * hold its repeat on one member, and the others are copied on it.
 */
export function placedCopies(cutouts: readonly Cutout[]): PlacedCopy[] {
  const copies: PlacedCopy[] = [];
  const groups = new Map<string, Cutout[]>();
  for (const c of cutouts) {
    if (c.hidden === true || c.shape === 'text') continue;
    if (c.groupId === null) {
      for (const inst of expandCutoutArray(c))
        copies.push({ cutout: inst, owner: c.id, unit: inst.id });
      continue;
    }
    const members = groups.get(c.groupId);
    if (members) members.push(c);
    else groups.set(c.groupId, [c]);
  }
  for (const [groupId, members] of groups) {
    if ((members[0].groupOp ?? DEFAULT_GROUP_OP) !== 'union') continue;
    expandCutoutGroup(members).forEach((copy, k) => {
      copy.forEach((m, i) =>
        copies.push({ cutout: m, owner: members[i].id, unit: `${groupId}#${k}` })
      );
    });
  }
  return copies;
}

export interface ShapedGroupCopy {
  readonly op: Exclude<GroupOp, 'union'>;
  /** Each member as this copy places it, in the stored order. */
  readonly members: PlacedCopy[];
}

/**
 * Each copy of each subtract, intersect or exclude group, which
 * {@link placedCopies} leaves out: its members cut one opening together, so
 * no member's own outline is in the print.
 */
export function shapedGroups(cutouts: readonly Cutout[]): ShapedGroupCopy[] {
  const groups = new Map<string, Cutout[]>();
  for (const c of cutouts) {
    if (c.groupId === null || c.hidden === true || c.shape === 'text') continue;
    groups.set(c.groupId, [...(groups.get(c.groupId) ?? []), c]);
  }
  return [...groups].flatMap(([groupId, members]) => {
    const op = members[0].groupOp ?? DEFAULT_GROUP_OP;
    if (op === 'union') return [];
    return expandCutoutGroup(members).map((copy, k) => ({
      op,
      members: copy.map((cutout, i) => ({
        cutout,
        owner: members[i].id,
        unit: `${groupId}#${k}`,
      })),
    }));
  });
}
