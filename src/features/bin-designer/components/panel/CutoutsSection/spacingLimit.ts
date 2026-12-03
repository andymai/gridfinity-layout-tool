/**
 * How far a selection can move before it breaks the keep-apart gap: a drag or
 * a nudge stops at the gap and slides along the edge that blocks it.
 */

import type { BinParams, Cutout, CutoutSpacing } from '@/features/bin-designer/types';
import { DEFAULT_GROUP_OP } from '@/features/bin-designer/types';
import type { MeshAssetEntry } from '@/shared/generation/meshAsset';
import { isPartialMask } from '@/shared/utils/cellMask';
import { cutoutDepthFrame, type CutoutDepthFrame } from '@/shared/utils/cutoutDepth';
import {
  boxesClear,
  breaksGap,
  cutoutSpacing,
  keepsApart,
  limitsPair,
  measureCopies,
  wallGap,
  type MeasuredCopy,
} from './cutoutSpacing';
import { translateCutout } from './cutoutHelpers';
import type { CutoutBoard } from './offBoardCutouts';
import { interiorCornerRadius } from './pocketChecks';
import { enclosed, overlapDepth, ringsGap, type Box, type Pt } from './ringDistance';

export interface SpacingRule {
  readonly spacing: CutoutSpacing;
  readonly frame: CutoutDepthFrame;
  /** The interior to keep clear of, or null on a shaped board, which has no wall limit. */
  readonly walls: {
    readonly width: number;
    readonly depth: number;
    readonly radius: number;
  } | null;
  readonly meshAssets?: Readonly<Record<string, MeshAssetEntry>>;
}

export function spacingRule(params: BinParams, board: CutoutBoard): SpacingRule {
  return {
    spacing: cutoutSpacing(params),
    frame: cutoutDepthFrame(params),
    walls: isPartialMask(board.mask)
      ? null
      : { width: board.width, depth: board.depth, radius: interiorCornerRadius(params, board) },
    meshAssets: board.meshAssets,
  };
}

export interface Offset {
  readonly dx: number;
  readonly dy: number;
}

export interface SpacingField {
  readonly spacing: CutoutSpacing;
  readonly pairs: readonly (readonly [MeasuredCopy, MeasuredCopy])[];
  readonly walled: readonly MeasuredCopy[];
  readonly walls: SpacingRule['walls'];
  readonly reshaped: Reshaped | null;
}

/**
 * The shaped groups that only some of the moving cutouts belong to. A group
 * cuts one opening, which changes shape as those members move, so it is
 * measured again at each offset rather than moved.
 */
interface Reshaped {
  readonly rule: SpacingRule;
  readonly members: readonly Cutout[];
  readonly moving: ReadonlySet<string>;
  /** The copies that move whole with the selection. */
  readonly movers: readonly MeasuredCopy[];
  readonly fixed: readonly MeasuredCopy[];
  /** The pairs and walls that already break the gap where the move starts. */
  readonly exempt: ReadonlySet<string>;
}

const shiftBox = (box: Box, { dx, dy }: Offset): Box => ({
  minX: box.minX + dx,
  minY: box.minY + dy,
  maxX: box.maxX + dx,
  maxY: box.maxY + dy,
});

const shiftRings = (rings: readonly (readonly Pt[])[], { dx, dy }: Offset): Pt[][] =>
  rings.map((ring) => ring.map((p) => ({ x: p.x + dx, y: p.y + dy })));

/**
 * The test `signedGap` feeds, without its overlap search where the answer is
 * known: when even touching breaks the gap, so does any overlap.
 */
function pairBreaks(
  m: MeasuredCopy,
  f: MeasuredCopy,
  spacing: CutoutSpacing,
  by: Offset,
  slack?: number
): boolean {
  const box = shiftBox(m.box, by);
  if (boxesClear(box, f.box, spacing)) return false;
  const rings = shiftRings(m.rings, by);
  const apart = ringsGap(rings, box, f.rings, f.box, Math.max(0, spacing.gapMm));
  if (apart > 0 && !enclosed(rings, f.rings)) return breaksGap(apart, spacing, slack);
  return breaksGap(0, spacing, slack) || breaksGap(-overlapDepth(rings, f.rings), spacing, slack);
}

function wallBreaks(
  m: MeasuredCopy,
  { walls, spacing }: Pick<SpacingField, 'walls' | 'spacing'>,
  by: Offset,
  slack?: number
): boolean {
  if (!walls) return false;
  const gap = wallGap(shiftRings(m.rings, by), walls.width, walls.depth, walls.radius);
  return breaksGap(gap, spacing, slack);
}

const STILL: Offset = { dx: 0, dy: 0 };

function splitGroups(cutouts: readonly Cutout[], moving: ReadonlySet<string>): Set<string> {
  const groups = new Map<string, Cutout[]>();
  for (const c of cutouts) {
    if (c.groupId !== null) groups.set(c.groupId, [...(groups.get(c.groupId) ?? []), c]);
  }
  const split = new Set<string>();
  for (const [id, members] of groups) {
    if ((members[0].groupOp ?? DEFAULT_GROUP_OP) === 'union') continue;
    const moved = members.filter((m) => moving.has(m.id)).length;
    if (moved > 0 && moved < members.length) split.add(id);
  }
  return split;
}

/**
 * The pairs and walls that break the gap, as keys: each copy in `changed`
 * against `others`, against the rest of `changed`, and against the walls.
 */
function breaches(
  rule: SpacingRule,
  changed: readonly MeasuredCopy[],
  others: readonly MeasuredCopy[],
  slack?: number
): string[] {
  const { spacing, walls } = rule;
  // The members of a union group share a unit, so the owner tells them apart.
  const key = (c: MeasuredCopy): string => `${c.owner}#${c.unit}`;
  const found: string[] = [];
  const pair = (m: MeasuredCopy, f: MeasuredCopy): void => {
    if (m.owner === f.owner || m.unit === f.unit || !limitsPair(m.cutout, f.cutout, spacing))
      return;
    if (pairBreaks(m, f, spacing, STILL, slack)) found.push(`${key(m)}|${key(f)}`);
  };
  changed.forEach((m, i) => {
    for (const f of others) pair(m, f);
    for (const f of changed.slice(i + 1)) pair(m, f);
    if (keepsApart(m.cutout, spacing) && wallBreaks(m, { walls, spacing }, STILL, slack)) {
      found.push(`${key(m)}|wall`);
    }
  });
  return found;
}

function reshapedBreaches(r: Omit<Reshaped, 'exempt'>, by: Offset, slack?: number): string[] {
  const { spacing, frame, meshAssets } = r.rule;
  const members = r.members.map((c) => (r.moving.has(c.id) ? translateCutout(c, by.dx, by.dy) : c));
  const moved = r.movers.map((m) => ({
    ...m,
    rings: shiftRings(m.rings, by),
    box: shiftBox(m.box, by),
  }));
  const changed = measureCopies(members, spacing, frame, meshAssets);
  return breaches(r.rule, changed, [...r.fixed, ...moved], slack);
}

/**
 * What limits the cutouts in `moving` as they move together, or null when
 * nothing does. A pair or a wall that already breaks the gap where they start
 * does not limit them, so a drag can always leave where it began.
 */
export function spacingField(
  cutouts: readonly Cutout[],
  moving: ReadonlySet<string>,
  rule: SpacingRule
): SpacingField | null {
  const { spacing } = rule;
  if (!cutouts.some((c) => keepsApart(c, spacing))) return null;
  const split = splitGroups(cutouts, moving);
  const copies = measureCopies(cutouts, spacing, rule.frame, rule.meshAssets).filter(
    (c) => c.cutout.groupId === null || !split.has(c.cutout.groupId)
  );
  const movers = copies.filter((c) => moving.has(c.owner));
  const fixed = copies.filter((c) => !moving.has(c.owner));
  const field: SpacingField = { spacing, pairs: [], walled: [], walls: rule.walls, reshaped: null };
  const pairs = movers.flatMap((m) =>
    fixed
      .filter((f) => limitsPair(m.cutout, f.cutout, spacing) && !pairBreaks(m, f, spacing, STILL))
      .map((f) => [m, f] as const)
  );
  const walled = movers.filter(
    (m) => keepsApart(m.cutout, spacing) && !wallBreaks(m, field, STILL)
  );
  const members = cutouts.filter((c) => c.groupId !== null && split.has(c.groupId));
  const base = { rule, members, moving, movers, fixed };
  const reshaped =
    members.length === 0 ? null : { ...base, exempt: new Set(reshapedBreaches(base, STILL)) };
  return pairs.length === 0 && walled.length === 0 && !reshaped
    ? null
    : { ...field, pairs, walled, reshaped };
}

function reshapedClears(r: Reshaped | null, by: Offset, slack?: number): boolean {
  return !r || reshapedBreaches(r, by, slack).every((k) => r.exempt.has(k));
}

/**
 * Whether the selection clears the gap at `by`. With no slack the edge must
 * sit at the gap or beyond; by default it may sit within the checks' slack,
 * so a cutout a move stopped at the gap never reads as too close.
 */
export function clearsSpacing(field: SpacingField, by: Offset, slack?: number): boolean {
  return (
    field.pairs.every(([m, f]) => !pairBreaks(m, f, field.spacing, by, slack)) &&
    field.walled.every((m) => !wallBreaks(m, field, by, slack)) &&
    reshapedClears(field.reshaped, by, slack)
  );
}

// A move stops at the gap itself, not inside the checks' slack, so a nudge at
// the gap moves nothing rather than a few microns each time.
const AT_GAP = 0;

// A move of d changes a gap by at most d, and an overlap's width by at most 2d,
// so a step hides no breach deeper than the step. With a gap of zero or more,
// such a breach only clips a corner. A negative gap lets a cutout reach into a
// neighbour, where a hidden breach lets it pass through one about as wide as
// the overlap allowed, so the step there is finer.
const STEP_MM = 0.5;
const OVERLAP_STEP_MM = 0.1;
// Halving a step this many times places the stop to well under a micron.
const BISECTIONS = 12;

const lerp = (a: Offset, b: Offset, t: number): Offset => ({
  dx: a.dx + (b.dx - a.dx) * t,
  dy: a.dy + (b.dy - a.dy) * t,
});

function walk(field: SpacingField, from: Offset, to: Offset): Offset {
  const length = Math.hypot(to.dx - from.dx, to.dy - from.dy);
  if (length === 0) return from;
  const steps = Math.ceil(length / (field.spacing.gapMm < 0 ? OVERLAP_STEP_MM : STEP_MM));
  let clear = 0;
  for (let i = 1; i <= steps; i++) {
    let blocked = i / steps;
    if (clearsSpacing(field, lerp(from, to, blocked), AT_GAP)) {
      clear = blocked;
      continue;
    }
    for (let j = 0; j < BISECTIONS; j++) {
      const mid = (clear + blocked) / 2;
      if (clearsSpacing(field, lerp(from, to, mid), AT_GAP)) clear = mid;
      else blocked = mid;
    }
    return lerp(from, to, clear);
  }
  return to;
}

// Past a corner of a neighbour, the axis that was blocked opens again, so the
// slide tries each axis more than once.
const SLIDE_ROUNDS = 2;

/**
 * Where a move from `from` toward `to` ends under the rule: it stops at the
 * gap, then slides along each axis toward `to`. From a spot that already
 * breaks the gap, as after a free drag, the move goes only where the gap is
 * clear, or stays.
 */
export function limitMove(field: SpacingField, from: Offset, to: Offset): Offset {
  if (!clearsSpacing(field, from)) return clearsSpacing(field, to, AT_GAP) ? to : from;
  let at = walk(field, from, to);
  for (let round = 0; round < SLIDE_ROUNDS; round++) {
    at = walk(field, at, { dx: to.dx, dy: at.dy });
    at = walk(field, at, { dx: at.dx, dy: to.dy });
  }
  return at;
}
