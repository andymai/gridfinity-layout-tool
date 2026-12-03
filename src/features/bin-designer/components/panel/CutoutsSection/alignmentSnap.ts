/**
 * Smart guides and the snap that goes with them: while a selection moves, its
 * edges and centre pull onto the edges and centres of the other shapes and of
 * the bin, and lines show where they line up.
 */

import type { Cutout } from '@/features/bin-designer/types';
import { expandCutoutArray } from '@/shared/utils/cutoutArray';
import { type Bounds, getRotatedBounds } from './geometryCore';

/** `near`: within reach, not on it. `aligned`: exactly on it. */
export type GuideState = 'near' | 'aligned';

/** A line across the board where an edge or centre of the selection meets a target. */
export interface AlignmentGuide {
  /** `x` is a vertical line at an X position, `y` a horizontal one at a Y position. */
  readonly axis: 'x' | 'y';
  /** Position of the line in mm. */
  readonly position: number;
  readonly state: GuideState;
}

/** Screen pixels within which a guide shows. */
export const GUIDE_NEAR_PX = 12;
/** Screen pixels within which the selection pulls onto a target. */
export const GUIDE_SNAP_PX = 6;
/** Closer than this counts as on the line (mm): float noise, not a gap anyone could print. */
export const ALIGNED_EPSILON_MM = 1e-3;

/** Positions on each axis that an edge or centre can line up with. */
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

/** The shortest move along one axis that puts an edge or the centre on a target, if any is in reach. */
function nearestPull(
  min: number,
  max: number,
  targets: readonly number[],
  reach: number
): number | null {
  let best: number | null = null;
  for (const m of keyPositions(min, max)) {
    for (const t of targets) {
      const pull = t - m;
      if (Math.abs(pull) <= reach && (best === null || Math.abs(pull) < Math.abs(best))) {
        best = pull;
      }
    }
  }
  return best;
}

/**
 * How far to move the selection so the closest edge or centre within `reachMm`
 * lands on its target, per axis. An axis in `locked` stays where it is, so a
 * Shift-constrained drag never slides off its line.
 */
export function snapToTargets(
  moving: Bounds,
  targets: AlignmentTargets,
  reachMm: number,
  locked: { readonly x: boolean; readonly y: boolean } = { x: false, y: false }
): { readonly dx: number; readonly dy: number } {
  const dx = locked.x ? null : nearestPull(moving.minX, moving.maxX, targets.x, reachMm);
  const dy = locked.y ? null : nearestPull(moving.minY, moving.maxY, targets.y, reachMm);
  return { dx: dx ?? 0, dy: dy ?? 0 };
}

function axisGuides(
  axis: 'x' | 'y',
  min: number,
  max: number,
  targets: readonly number[],
  reachMm: number
): AlignmentGuide[] {
  const guides: AlignmentGuide[] = [];
  for (const m of keyPositions(min, max)) {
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
 * The lines to draw for a selection at `moving`: every target an edge or the
 * centre sits on, and for each edge or centre not on one, the closest target
 * within `reachMm`. One line per position, and `aligned` wins.
 */
export function findAlignmentGuides(
  moving: Bounds,
  targets: AlignmentTargets,
  reachMm: number
): AlignmentGuide[] {
  const all = [
    ...axisGuides('x', moving.minX, moving.maxX, targets.x, reachMm),
    ...axisGuides('y', moving.minY, moving.maxY, targets.y, reachMm),
  ];
  const byLine = new Map<string, AlignmentGuide>();
  for (const guide of all) {
    const key = `${guide.axis}:${guide.position.toFixed(3)}`;
    const held = byLine.get(key);
    if (!held || (held.state === 'near' && guide.state === 'aligned')) byLine.set(key, guide);
  }
  return [...byLine.values()];
}
