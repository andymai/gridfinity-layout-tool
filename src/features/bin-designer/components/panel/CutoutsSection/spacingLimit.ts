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
import { applyCutoutPreview, translateCutout } from './cutoutHelpers';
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

// A step of d moves an edge by at most d, so it changes a gap by at most d, and
// an overlap's width by at most 2d: a step hides no breach deeper than itself. With a gap of zero or more,
// such a breach only clips a corner. A negative gap lets a cutout reach into a
// neighbour, where a hidden breach lets it pass through one about as wide as
// the overlap allowed, so the step there is finer.
const STEP_MM = 0.5;
const OVERLAP_STEP_MM = 0.1;
// Halving a step this many times places the stop to well under a micron.
const BISECTIONS = 12;

// A move or a resize is a point in a few numbers: an offset, or a rect.
type Vec = readonly number[];
type Clears = (at: Vec, slack?: number) => boolean;

const lerp = (a: Vec, b: Vec, t: number): number[] => a.map((v, i) => v + (b[i] - v) * t);

const stepFor = (spacing: CutoutSpacing): number => (spacing.gapMm < 0 ? OVERLAP_STEP_MM : STEP_MM);

function walk(clears: Clears, from: Vec, to: Vec, step: number, slack: number | undefined): Vec {
  const length = Math.hypot(...from.map((v, i) => to[i] - v));
  if (length === 0) return from;
  const steps = Math.ceil(length / step);
  let clear = 0;
  for (let i = 1; i <= steps; i++) {
    let blocked = i / steps;
    if (clears(lerp(from, to, blocked), slack)) {
      clear = blocked;
      continue;
    }
    for (let j = 0; j < BISECTIONS; j++) {
      const mid = (clear + blocked) / 2;
      if (clears(lerp(from, to, mid), slack)) clear = mid;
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
 * Where a change from `from` toward `to` ends under the rule: it stops at the
 * gap, then slides along each axis toward `to`, an axis being the numbers
 * that move together. From a spot that already breaks the gap, as after a
 * free drag, it goes only where the gap is clear, or stays.
 */
function limitPath(
  clears: Clears,
  from: Vec,
  to: Vec,
  axes: readonly (readonly number[])[],
  step: number
): Vec {
  if (!clears(from)) return clears(to, AT_GAP) ? to : from;
  // A start inside the checks' slack, as a typed position can be, breaks the
  // gap itself at every step, so it walks with the slack.
  const slack = clears(from, AT_GAP) ? AT_GAP : undefined;
  let at = walk(clears, from, to, step, slack);
  for (let round = 0; round < SLIDE_ROUNDS && axes.length > 1; round++) {
    for (const axis of axes) {
      at = walk(
        clears,
        at,
        at.map((v, i) => (axis.includes(i) ? to[i] : v)),
        step,
        slack
      );
    }
  }
  return at;
}

export function limitMove(field: SpacingField, from: Offset, to: Offset): Offset {
  const [dx, dy] = limitPath(
    (at, slack) => clearsSpacing(field, { dx: at[0], dy: at[1] }, slack),
    [from.dx, from.dy],
    [to.dx, to.dy],
    [[0], [1]],
    stepFor(field.spacing)
  );
  return { dx, dy };
}

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly depth: number;
}

/** What limits one cutout as a handle resizes it. */
export interface ResizeField {
  readonly rule: SpacingRule;
  readonly id: string;
  /**
   * The cutout and the rest of its group, measured again at each size: a
   * shaped group cuts one opening, which the cutout's size changes.
   */
  readonly measured: readonly Cutout[];
  readonly fixed: readonly MeasuredCopy[];
  /** The cutout's box where the resize starts. */
  readonly start: Rect;
  /** The pairs and walls that already break the gap where the resize starts. */
  readonly exempt: ReadonlySet<string>;
}

function resizedCopies(
  field: Pick<ResizeField, 'rule' | 'id' | 'measured'>,
  rect: Partial<Rect>
): MeasuredCopy[] {
  const { spacing, frame, meshAssets } = field.rule;
  const cutouts = field.measured.map((c) => (c.id === field.id ? applyCutoutPreview(c, rect) : c));
  return measureCopies(cutouts, spacing, frame, meshAssets);
}

export function resizeField(
  cutouts: readonly Cutout[],
  id: string,
  rule: SpacingRule
): ResizeField | null {
  const cutout = cutouts.find((c) => c.id === id);
  if (!cutout || !cutouts.some((c) => keepsApart(c, rule.spacing))) return null;
  const measured =
    cutout.groupId === null ? [cutout] : cutouts.filter((c) => c.groupId === cutout.groupId);
  const ids = new Set(measured.map((c) => c.id));
  const fixed = measureCopies(cutouts, rule.spacing, rule.frame, rule.meshAssets).filter(
    (c) => !ids.has(c.owner)
  );
  const field = { rule, id, measured, fixed };
  const start = { x: cutout.x, y: cutout.y, width: cutout.width, depth: cutout.depth };
  return { ...field, start, exempt: new Set(breaches(rule, resizedCopies(field, {}), fixed)) };
}

const SIDES = [[0], [1]];
const ON_PATH_MM = 1e-6;

const sameRatio = (a: Rect, b: Rect): boolean =>
  Math.abs(a.width * b.depth - a.depth * b.width) <= 1e-6 * a.width * b.depth;

/**
 * Where a resize from `from` toward `to` ends under the rule. It walks the
 * size alone, and `place` puts each size where the handle would, so the edges
 * that do not move stay still, on a turned cutout too. Each side slides on
 * alone once the other stops, unless `keepAspect` holds the two together.
 */
export function limitResize(
  field: ResizeField,
  last: Rect,
  to: Rect,
  place: (width: number, depth: number) => Rect,
  keepAspect = false
): Rect {
  // Each size is placed relative to `to`, so a target that the handler
  // snapped or kept in the bin comes back as it is when nothing stops it.
  const anchor = place(to.width, to.depth);
  const rectAt = ([width, depth]: Vec): Rect => {
    const at = place(width, depth);
    return { x: to.x + at.x - anchor.x, y: to.y + at.y - anchor.y, width, depth };
  };
  const clears: Clears = (at, slack) =>
    breaches(field.rule, resizedCopies(field, rectAt(at)), field.fixed, slack).every((k) =>
      field.exempt.has(k)
    );
  const size = (r: Rect): Vec => [r.width, r.depth];
  const onPath = (r: Rect): boolean => {
    const at = rectAt(size(r));
    return (
      Math.abs(at.x - r.x) <= ON_PATH_MM &&
      Math.abs(at.y - r.y) <= ON_PATH_MM &&
      (!keepAspect || sameRatio(r, field.start))
    );
  };
  // `last` is where the handle put the cutout on an earlier move. Alt moves
  // the anchor and Shift sets the ratio, so once either changes, `last` is off
  // the path that `place` gives, and its size placed there could break the gap.
  const from = onPath(last) ? last : field.start;
  const step = stepFor(field.rule.spacing);
  const end = limitPath(clears, size(from), size(to), keepAspect ? [] : SIDES, step);
  if (end[0] === to.width && end[1] === to.depth) return to;
  return rectAt(end);
}
