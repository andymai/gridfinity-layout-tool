/**
 * Equal spacing for a moving selection. On each axis, the shapes that overlap
 * the selection across that axis form its row, and the bin walls close the
 * row at both ends. The selection pulls to where the space on one side of it
 * matches the space on its other side, or a space between two neighbours in
 * the row, and brackets mark the spaces that match.
 */

import type { Cutout } from '@/features/bin-designer/types';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import { type Bounds, getRotatedBounds } from './geometryCore';

/** A space the same size as another space in the selection's row. */
export interface GapGuide {
  readonly axis: 'x' | 'y';
  readonly state: 'gap';
  /** Where the space starts and ends along `axis`, in mm. */
  readonly from: number;
  readonly to: number;
  /** Where the bracket sits across `axis`, in mm. */
  readonly at: number;
}

export interface Spacing {
  readonly boxes: readonly Bounds[];
  readonly binWidth: number;
  readonly binDepth: number;
}

/** Spaces closer than this in size are equal (mm): float noise, not a difference anyone could print. */
export const SAME_MM = 1e-3;

/** A neighbour's extent along an axis and across it. A wall runs endlessly across. */
interface Span {
  readonly lo: number;
  readonly hi: number;
  readonly crossLo: number;
  readonly crossHi: number;
}

interface Row {
  readonly self: Span;
  /** Every shape in the row and both walls. */
  readonly members: readonly Span[];
  /** The closest neighbour on each side, a wall at worst. */
  readonly before: Span;
  readonly after: Span;
  /** Spaces between neighbours next to each other, except the one the selection sits in. */
  readonly pairs: readonly (readonly [Span, Span])[];
}

/** Hidden shapes cut nothing, so they are no one's neighbour. */
export function spacingOf(
  stationary: readonly Cutout[],
  binWidth: number,
  binDepth: number
): Spacing {
  const boxes: Bounds[] = [];
  for (const cutout of stationary) {
    if (cutout.hidden === true) continue;
    for (const copy of cutout.array ? expandCutoutArray(cutout) : [cutout]) {
      boxes.push(getRotatedBounds(copy));
    }
  }
  return { boxes, binWidth, binDepth };
}

function spanOf(b: Bounds, axis: 'x' | 'y'): Span {
  return axis === 'x'
    ? { lo: b.minX, hi: b.maxX, crossLo: b.minY, crossHi: b.maxY }
    : { lo: b.minY, hi: b.maxY, crossLo: b.minX, crossHi: b.maxX };
}

function rowOf(moving: Bounds, spacing: Spacing, axis: 'x' | 'y'): Row {
  const self = spanOf(moving, axis);
  const length = axis === 'x' ? spacing.binWidth : spacing.binDepth;
  const start: Span = { lo: -Infinity, hi: 0, crossLo: -Infinity, crossHi: Infinity };
  const end: Span = { lo: length, hi: Infinity, crossLo: -Infinity, crossHi: Infinity };
  const row = [
    start,
    end,
    ...spacing.boxes.map((b) => spanOf(b, axis)).filter((s) => lane(s, self)),
  ];

  let before = start;
  let after = end;
  for (const s of row) {
    if (s.hi <= self.lo + SAME_MM && s.hi > before.hi) before = s;
    if (s.lo >= self.hi - SAME_MM && s.lo < after.lo) after = s;
  }

  // A space lies between two shapes that share a lane, and a shape in that
  // lane between them splits it.
  const pairs: (readonly [Span, Span])[] = [];
  for (const a of row) {
    let b: Span | null = null;
    for (const s of row) {
      if (s.lo > a.hi + SAME_MM && lane(a, s) && (b === null || s.lo < b.lo)) b = s;
    }
    if (b === null) continue;
    const next = b;
    const band = {
      crossLo: Math.max(a.crossLo, next.crossLo),
      crossHi: Math.min(a.crossHi, next.crossHi),
    };
    const blocked = row.some(
      (c) => c !== a && c !== next && c.lo < next.lo && c.hi > a.hi && lane(c, band)
    );
    const holdsSelf = self.lo < next.lo && self.hi > a.hi;
    if (!blocked && !holdsSelf) pairs.push([a, next]);
  }
  return { self, members: row, before, after, pairs };
}

/** Whether two spans overlap across the axis, so a space between them is visible. */
function lane(a: Pick<Span, 'crossLo' | 'crossHi'>, b: Pick<Span, 'crossLo' | 'crossHi'>): boolean {
  return Math.min(a.crossHi, b.crossHi) - Math.max(a.crossLo, b.crossLo) > SAME_MM;
}

/** Whether a selection from `lo` to `hi` along the axis would overlap a shape or a wall of its row. */
function covers(members: readonly Span[], lo: number, hi: number): boolean {
  return members.some((s) => s.lo < hi - SAME_MM && s.hi > lo + SAME_MM);
}

/**
 * How far to move the selection along `axis` so a space beside it matches the
 * space on its other side or a space in its row, if such a spot is within
 * `reachMm`. A spot that would push the selection into a neighbour does not count.
 */
export function gapPull(
  moving: Bounds,
  spacing: Spacing,
  axis: 'x' | 'y',
  reachMm: number
): number | null {
  const { self, members, before, after, pairs } = rowOf(moving, spacing, axis);
  const size = self.hi - self.lo;
  const spots = [(before.hi + after.lo - size) / 2];
  for (const [a, b] of pairs) {
    const gap = b.lo - a.hi;
    spots.push(before.hi + gap, after.lo - gap - size);
  }
  let best: number | null = null;
  for (const spot of spots) {
    if (covers(members, spot, spot + size)) continue;
    const pull = spot - self.lo;
    if (Math.abs(pull) <= reachMm && (best === null || Math.abs(pull) < Math.abs(best))) {
      best = pull;
    }
  }
  return best;
}

function axisGaps(moving: Bounds, spacing: Spacing, axis: 'x' | 'y'): GapGuide[] {
  const { self, members, before, after, pairs } = rowOf(moving, spacing, axis);
  if (covers(members, self.lo, self.hi)) return [];
  const lead = self.lo - before.hi;
  const trail = after.lo - self.hi;
  const marks = new Map<string, GapGuide>();
  const mark = (a: Span, b: Span): void => {
    const lo = Math.max(a.crossLo, b.crossLo);
    const hi = Math.min(a.crossHi, b.crossHi);
    const guide: GapGuide = { axis, state: 'gap', from: a.hi, to: b.lo, at: (lo + hi) / 2 };
    marks.set(`${guide.from.toFixed(3)}:${guide.to.toFixed(3)}:${guide.at.toFixed(3)}`, guide);
  };
  const same = (gap: number, other: number): boolean =>
    gap > SAME_MM && Math.abs(gap - other) <= SAME_MM;

  if (same(lead, trail)) {
    mark(before, self);
    mark(self, after);
  }
  for (const [a, b] of pairs) {
    const gap = b.lo - a.hi;
    if (same(lead, gap)) {
      mark(before, self);
      mark(a, b);
    }
    if (same(trail, gap)) {
      mark(self, after);
      mark(a, b);
    }
  }
  return [...marks.values()];
}

export function findGapGuides(moving: Bounds, spacing: Spacing): GapGuide[] {
  return [...axisGaps(moving, spacing, 'x'), ...axisGaps(moving, spacing, 'y')];
}
