/**
 * The cavity tools the generator cuts from a design's cutouts, decided before
 * any kernel call: which cutouts cut, which go through the floor, how groups
 * combine, and where each copy of a repeat lands. `buildCutoutCuts` builds
 * from this plan, so any reader that reports what the print will have calls
 * it instead of re-deriving the worker's rules.
 */
import type { BinParams, Cutout, GroupOp } from '@/shared/types/bin';
import { DEFAULT_GROUP_OP } from '@/shared/types/bin';
import { arrayInstances, expandCutoutArray, groupRepeatConfig } from './cutoutArray';
import { isThroughCut } from './cutoutDepth';
import { effectiveSplit } from './cutoutSplit';

export type CutoutCutUnit =
  | { readonly kind: 'single'; readonly cutout: Cutout; readonly through: boolean }
  | {
      readonly kind: 'group';
      readonly groupId: string;
      readonly members: Cutout[];
      readonly op: GroupOp;
    };

export interface CutoutCutPlanOptions {
  /** Whether a through cut can open out of the underside; without it, it cuts as a pocket. */
  readonly through: boolean;
}

/**
 * Hidden cutouts are absent, a mesh imprint cuts in the mesh domain, and a
 * text element is a caption, so none of them is a cavity tool here.
 */
export function cutsCavityTool(cutout: Cutout): boolean {
  return cutout.hidden !== true && cutout.shape !== 'mesh' && cutout.shape !== 'text';
}

/**
 * The units in the order the worker pushes their tools: single cutouts in list
 * order, then each group in the order of its first member. Tool indices, color
 * tags and floor labels all key off that order.
 *
 * A through cut is a single unit even inside a group, because it leaves the
 * group's boolean (`isThroughCut` refuses a grouped cutout, so this is moot
 * for any design the editor makes).
 */
export function planCutoutCuts(
  cutouts: readonly Cutout[],
  params: BinParams,
  options: CutoutCutPlanOptions
): CutoutCutUnit[] {
  const units: CutoutCutUnit[] = [];
  const groups = new Map<string, Cutout[]>();
  for (const cutout of cutouts) {
    if (!cutsCavityTool(cutout)) continue;
    if (options.through && isThroughCut(cutout, params)) {
      units.push({ kind: 'single', cutout, through: true });
      continue;
    }
    if (cutout.groupId === null) {
      units.push({ kind: 'single', cutout, through: false });
      continue;
    }
    const members = groups.get(cutout.groupId);
    if (members) members.push(cutout);
    else groups.set(cutout.groupId, [cutout]);
  }
  for (const [groupId, members] of groups) {
    // Keyed off the first member, so a stored group whose members disagree
    // cuts with the operation the editor shows for it.
    units.push({ kind: 'group', groupId, members, op: members[0].groupOp ?? DEFAULT_GROUP_OP });
  }
  return units;
}

export interface GroupCopyOffset {
  readonly dx: number;
  readonly dy: number;
  readonly isMaster: boolean;
}

/**
 * Where each copy of a group's result lands, the master first. A group repeats
 * as one solid: each copy is a translation of the boolean result, with no turn,
 * only when every member agrees on the placement (`groupRepeatConfig`).
 */
export function groupCopyOffsets(members: readonly Pick<Cutout, 'array'>[]): GroupCopyOffset[] {
  const config = groupRepeatConfig(members);
  if (!config) return [{ dx: 0, dy: 0, isMaster: true }];
  return arrayInstances(config).map(({ dx, dy, isMaster }) => ({ dx, dy, isMaster }));
}

/**
 * A subtract group's members, front first: the highest z-index, and on a tie
 * the later in the list. The front carves the union of the rest.
 */
export function subtractOrder(members: readonly Pick<Cutout, 'zIndex'>[]): number[] {
  return members
    .map((member, i) => ({ z: member.zIndex ?? 0, i }))
    .sort((a, b) => (a.z !== b.z ? b.z - a.z : b.i - a.i))
    .map((entry) => entry.i);
}

/**
 * The member that a subtract group carves away, or null when nothing is
 * carved. The worker picks it from the members that built a shape, which are
 * the ones with depth here unless the kernel fails on one.
 */
export function subtractFront(unit: Extract<CutoutCutUnit, { kind: 'group' }>): Cutout | null {
  if (unit.op !== 'subtract') return null;
  const built = unit.members.filter((m) => m.cutDepth > 0);
  if (built.length < 2) return null;
  return built[subtractOrder(built)[0]];
}

function placed(cutout: Cutout, dx: number, dy: number): Cutout {
  const { array: _array, ...rest } = cutout;
  return { ...rest, x: cutout.x + dx, y: cutout.y + dy };
}

/**
 * Each copy that a unit cuts, as the cutouts placed where that copy cuts them,
 * the master copy first. A single cutout copies by `expandCutoutArray`; a
 * group copies as a whole by {@link groupCopyOffsets}.
 */
export function unitCopies(unit: CutoutCutUnit): Cutout[][] {
  if (unit.kind === 'single') return expandCutoutArray(unit.cutout).map((copy) => [copy]);
  return groupCopyOffsets(unit.members).map(({ dx, dy }) =>
    unit.members.map((member) => placed(member, dx, dy))
  );
}

/** How deep a cutout's tool reaches below the fill surface: its deeper side, when split. */
export function cutToolDepth(cutout: Cutout, solidSurfaceZ: number): number {
  const split = effectiveSplit(cutout);
  return Math.min(Math.max(cutout.cutDepth, split?.cutDepth ?? 0), solidSurfaceZ);
}
