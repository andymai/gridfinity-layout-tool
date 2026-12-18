/**
 * The cavity tools the generator cuts from a design's cutouts, decided before
 * any kernel call: which cutouts cut, which go through the floor, how groups
 * combine, and where each copy of a repeat lands. `buildCutoutCuts` builds
 * from this plan, so any reader that reports what the print will have calls
 * it instead of re-deriving the worker's rules.
 */
import type { BinParams, Cutout, GroupOp } from '@/shared/types/bin';
import { DEFAULT_GROUP_OP } from '@/shared/types/bin';
import {
  arrayCopyId,
  arrayInstances,
  expandCutoutArray,
  groupRepeatConfig,
  instanceLabel,
} from './cutoutArray';
import { cutterDepth, isThroughCut } from './cutoutDepth';
import { effectiveSplit } from './cutoutSplit';
import { effectiveOpenSides } from './cutoutOpenSides';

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
 * A through cut has no floor, so a fillet at its bottom edge would leave a
 * rounded lip around the opening where it leaves the body.
 */
function withThroughScoopsOff(cutout: Cutout, params: BinParams): Cutout {
  if (!isThroughCut(cutout, params)) return cutout;
  const { scoopRadiusW: _w, scoopRadiusD: _d, scoopEdges: _e, finger: _f, ...rest } = cutout;
  return rest;
}

/**
 * A pocket that opens a wall loses its scoop: the channel carries the floor
 * out flat from the shape's centre, so a fillet on any edge would leave a hump
 * where the flat floor meets the curve. Every member of an open group loses
 * it too, since the group's cavity is one fused solid.
 */
function withOpenSideScoopsOff(cutout: Cutout, params: BinParams): Cutout {
  const open =
    cutout.groupId === null
      ? effectiveOpenSides(cutout, params).length > 0
      : params.cutouts.some(
          (c) => c.groupId === cutout.groupId && effectiveOpenSides(c, params).length > 0
        );
  if (!open) return cutout;
  const { scoopRadiusW: _w, scoopRadiusD: _d, scoopEdges: _e, finger: _f, ...rest } = cutout;
  return rest;
}

/**
 * The cutouts the cavity builder cuts, as it cuts them. `hidden` means absent,
 * as in the imprint path and the lid builder, so a hidden subtract member
 * stops subtracting and a hidden tray is no floor for the pockets in it. A
 * mesh imprint subtracts in the mesh domain, after tessellation.
 */
export function buildableCutouts(params: BinParams): Cutout[] {
  return params.cutouts
    .filter((c) => c.hidden !== true && c.shape !== 'mesh')
    .map((c) => withThroughScoopsOff(withOpenSideScoopsOff(c, params), params));
}

/**
 * The units in the order the worker pushes their tools: single cutouts in list
 * order, then each group in the order of its first member. Tool indices, color
 * tags and floor labels all key off that order. A unit whose cutout has no
 * size ({@link hasCutSize}) stays in the plan and builds nothing.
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
    // The first member's, as `buildGroupSolid` reads it, also when a stored
    // group's members disagree.
    units.push({ kind: 'group', groupId, members, op: members[0].groupOp ?? DEFAULT_GROUP_OP });
  }
  return units;
}

export interface GroupCopyOffset {
  /** Offset from the master copy, in mm. */
  readonly dx: number;
  /** Offset from the master copy, in mm. */
  readonly dy: number;
  readonly isMaster: boolean;
  /** The copy's place in a label list, as `arrayInstances` gives it. */
  readonly labelIndex: number;
}

/**
 * Where each copy of a group's result lands, the master first. A group repeats
 * as one solid: each copy is a translation of the boolean result, with no turn,
 * only when every member agrees on the placement (`groupRepeatConfig`).
 */
export function groupCopyOffsets(members: readonly Pick<Cutout, 'array'>[]): GroupCopyOffset[] {
  const config = groupRepeatConfig(members);
  if (!config) return [{ dx: 0, dy: 0, isMaster: true, labelIndex: 0 }];
  return arrayInstances(config).map(({ dx, dy, isMaster, labelIndex }) => ({
    dx,
    dy,
    isMaster,
    labelIndex,
  }));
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

/** Whether a cutout has the size that its tool needs. Without it, the worker builds no shape. */
export function hasCutSize(cutout: Pick<Cutout, 'cutDepth' | 'width' | 'depth'>): boolean {
  return !(cutout.cutDepth <= 0 || cutout.width <= 0 || cutout.depth <= 0);
}

/**
 * The member that a subtract group carves away, or null when nothing is
 * carved. The worker picks it from the members that built a shape, which are
 * the ones with {@link hasCutSize} unless the kernel fails on one.
 */
export function subtractFront(unit: Extract<CutoutCutUnit, { kind: 'group' }>): Cutout | null {
  if (unit.op !== 'subtract') return null;
  const built = unit.members.filter(hasCutSize);
  if (built.length < 2) return null;
  return built[subtractOrder(built)[0]];
}

// Path and hole points are absolute, so they move with the copy, and a
// member's own label list names each copy, as in `expandCutoutArray`.
function placed(cutout: Cutout, index: number, { dx, dy, labelIndex }: GroupCopyOffset): Cutout {
  const { array: _array, ...rest } = cutout;
  const move = <P extends { readonly x: number; readonly y: number }>(p: P): P => ({
    ...p,
    x: p.x + dx,
    y: p.y + dy,
  });
  return {
    ...rest,
    id: arrayCopyId(cutout.id, index),
    label: instanceLabel(cutout.label, cutout.array?.labels, labelIndex),
    x: cutout.x + dx,
    y: cutout.y + dy,
    ...(cutout.path ? { path: cutout.path.map(move) } : {}),
    ...(cutout.holes ? { holes: cutout.holes.map((hole) => hole.map(move)) } : {}),
  };
}

/**
 * Each copy that a unit cuts, as the cutouts placed where that copy cuts them,
 * the master copy first. A single cutout copies by `expandCutoutArray`; a
 * group copies as a whole by {@link groupCopyOffsets}.
 *
 * A copy keeps the stored `cutDepth`. The tool reaches {@link cutToolDepth},
 * the deeper side of a split, and a through unit cuts out of the underside.
 */
export function unitCopies(unit: CutoutCutUnit): Cutout[][] {
  if (unit.kind === 'single') return expandCutoutArray(unit.cutout).map((copy) => [copy]);
  return groupCopyOffsets(unit.members).map((offset, i) =>
    unit.members.map((member) => placed(member, i, offset))
  );
}

/** How deep a cutout's tool reaches below the fill surface: its deeper side, when split. */
export function cutToolDepth(cutout: Cutout, solidSurfaceZ: number): number {
  const split = effectiveSplit(cutout);
  return cutterDepth(cutout, Math.max(cutout.cutDepth, split?.cutDepth ?? 0), solidSurfaceZ);
}
