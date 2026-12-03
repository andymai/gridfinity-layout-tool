/**
 * Smart guides and the snap that goes with them: while a selection moves, its
 * edges and centre pull onto the edges and centres of the other shapes and of
 * the bin, and lines show where they line up.
 */

import type { Cutout } from '@/features/bin-designer/types';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import type { GapGuide } from './equalGaps';
import { type Bounds, getRotatedBounds } from './geometryCore';

/** `near`: within reach, not on it. `aligned`: exactly on it. */
export type GuideState = 'near' | 'aligned';

/** A line across the board where an edge or centre of the selection meets a target. */
export interface LineGuide {
  /** `x` is a vertical line at an X position, `y` a horizontal one at a Y position. */
  readonly axis: 'x' | 'y';
  /** Position of the line in mm. */
  readonly position: number;
  readonly state: GuideState;
}

export type AlignmentGuide = LineGuide | GapGuide;

export const GUIDE_NEAR_PX = 12;
export const GUIDE_SNAP_PX = 6;
/** Closer than this counts as on the line (mm): float noise, not a gap anyone could print. */
export const ALIGNED_EPSILON_MM = 1e-3;

export interface AlignmentTargets {
  readonly x: readonly number[];
  readonly y: readonly number[];
}

const keyPositions = (min: number, max: number): readonly number[] => [min, (min + max) / 2, max];

/**
 * The edges and centres of every shape that stays put, each copy of a repeat
 * included, and the bin's walls and centre lines. Hidden shapes cut nothing,
 * so they offer nothing to line up with.
 */
export function alignmentTargets(
  stationary: readonly Cutout[],
  binWidth: number,
  binDepth: number
): AlignmentTargets {
  const x = [...keyPositions(0, binWidth)];
  const y = [...keyPositions(0, binDepth)];
  for (const cutout of stationary) {
    if (cutout.hidden === true) continue;
    for (const copy of cutout.array ? expandCutoutArray(cutout) : [cutout]) {
      const b = getRotatedBounds(copy);
      x.push(...keyPositions(b.minX, b.maxX));
      y.push(...keyPositions(b.minY, b.maxY));
    }
  }
  return { x, y };
}

export function nearestTarget(
  v: number,
  targets: readonly number[],
  reachMm: number
): number | null {
  let best: number | null = null;
  for (const t of targets) {
    if (Math.abs(t - v) <= reachMm && (best === null || Math.abs(t - v) < Math.abs(best - v))) {
      best = t;
    }
  }
  return best;
}

function nearestPull(
  min: number,
  max: number,
  targets: readonly number[],
  reach: number
): number | null {
  let best: number | null = null;
  for (const m of keyPositions(min, max)) {
    const t = nearestTarget(m, targets, reach);
    if (t !== null && (best === null || Math.abs(t - m) < Math.abs(best))) best = t - m;
  }
  return best;
}

/**
 * How far to move the selection so the closest edge or centre within `reachMm`
 * lands on its target, per axis: null where none is in reach, and on an axis
 * in `locked`, so a Shift-constrained drag never slides off its line.
 */
export function snapToTargets(
  moving: Bounds,
  targets: AlignmentTargets,
  reachMm: number,
  locked: { readonly x: boolean; readonly y: boolean } = { x: false, y: false }
): { readonly dx: number | null; readonly dy: number | null } {
  return {
    dx: locked.x ? null : nearestPull(moving.minX, moving.maxX, targets.x, reachMm),
    dy: locked.y ? null : nearestPull(moving.minY, moving.maxY, targets.y, reachMm),
  };
}

function axisGuides(
  axis: 'x' | 'y',
  positions: readonly number[],
  targets: readonly number[],
  reachMm: number
): LineGuide[] {
  const guides: LineGuide[] = [];
  for (const m of positions) {
    let onLine = false;
    let nearest: number | null = null;
    for (const t of targets) {
      const gap = Math.abs(t - m);
      if (gap <= ALIGNED_EPSILON_MM) {
        guides.push({ axis, position: t, state: 'aligned' });
        onLine = true;
      } else if (gap <= reachMm && (nearest === null || gap < Math.abs(nearest - m))) {
        nearest = t;
      }
    }
    if (!onLine && nearest !== null) guides.push({ axis, position: nearest, state: 'near' });
  }
  return guides;
}

/**
 * The lines to draw for edges and centres at `positions`: every target one of
 * them sits on, and for each one not on a target, the closest target within
 * `reachMm`. One line per position, and `aligned` wins.
 */
export function guidesAt(
  positions: { readonly x: readonly number[]; readonly y: readonly number[] },
  targets: AlignmentTargets,
  reachMm: number
): LineGuide[] {
  const all = [
    ...axisGuides('x', positions.x, targets.x, reachMm),
    ...axisGuides('y', positions.y, targets.y, reachMm),
  ];
  const byLine = new Map<string, LineGuide>();
  for (const guide of all) {
    const key = `${guide.axis}:${guide.position.toFixed(3)}`;
    const held = byLine.get(key);
    if (!held || (held.state === 'near' && guide.state === 'aligned')) byLine.set(key, guide);
  }
  return [...byLine.values()];
}

export function findAlignmentGuides(
  moving: Bounds,
  targets: AlignmentTargets,
  reachMm: number
): LineGuide[] {
  return guidesAt(
    { x: keyPositions(moving.minX, moving.maxX), y: keyPositions(moving.minY, moving.maxY) },
    targets,
    reachMm
  );
}
