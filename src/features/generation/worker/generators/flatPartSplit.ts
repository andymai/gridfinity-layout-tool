/**
 * Cuts a part with a flat plate (a lid, a glue-on stack plate) at vertical
 * seams into parts that fit the print bed, joined by the baseplate's puzzle
 * tongue where the plate is solid.
 *
 * A seam is a plane of constant X or constant Y. The part on the low side of
 * a seam carries the tongues. A tongue is the part's own section inside the
 * puzzle outline, so it keeps whatever the part has there.
 */

import {
  box,
  clone,
  cut,
  fuse,
  getBounds,
  intersect,
  measureVolume,
  translate,
  unwrap,
} from 'brepjs';
import type { Bounds3D, Shape3D } from 'brepjs';
import { err, isOk, ok } from '@/core/result';
import type { Result } from '@/core/result';
import { isWasmTrap } from '@/shared/generation/wasmTrap';
import { makePuzzleGroove, makePuzzleTongue } from './connectorShapes';
import { dividerJointClearance, dividerJointSpan, tongueBandHalf } from './dividerSeamPlan';
import type { DividerBedFit, JointSpan } from './dividerSeamPlan';
import { planFlatPartSeams } from '@/shared/utils/flatPartSeams';
import type { FlatPartSeams } from '@/shared/utils/flatPartSeams';

const SOLID_BAND_RATIO = 0.999;

/** Tongues along a seam sit about this far apart. */
const ROW_PITCH_MM = 30;

const ROW_SEARCH_STEP_MM = 1;

const CUT_MARGIN_MM = 2;

type Axis = 'x' | 'y';

export interface FlatSplitPlan {
  /** Seams of constant X and of constant Y, in the part's own frame. */
  readonly seamsX: readonly number[];
  readonly seamsY: readonly number[];
  /** The Z range of plate that a joint needs solid. */
  readonly plateZ: readonly [number, number];
  /** Distance from the part's outline that a tongue keeps, clear of a skirt. */
  readonly edgeInsetMm: number;
  readonly nozzleSizeMm?: number;
}

interface Range {
  readonly lo: number;
  readonly hi: number;
}

interface Frame {
  readonly axis: Axis;
  readonly bounds: Bounds3D;
  readonly cl: number;
  readonly span: JointSpan;
}

function volumeOf(shape: Shape3D): number {
  const v = measureVolume(shape);
  return isOk(v) ? v.value : 0;
}

/** A box given along the seam's normal (`wall`) and along the seam (`along`). */
function frameBox(axis: Axis, wall: Range, along: Range, z: Range): Shape3D {
  const x = axis === 'x' ? wall : along;
  const y = axis === 'x' ? along : wall;
  return box(x.hi - x.lo, y.hi - y.lo, z.hi - z.lo, {
    at: [(x.lo + x.hi) / 2, (y.lo + y.hi) / 2, (z.lo + z.hi) / 2],
  });
}

function wallRange(axis: Axis, b: Bounds3D): Range {
  return axis === 'x' ? { lo: b.xMin, hi: b.xMax } : { lo: b.yMin, hi: b.yMax };
}

function alongRange(axis: Axis, b: Bounds3D): Range {
  return axis === 'x' ? { lo: b.yMin, hi: b.yMax } : { lo: b.xMin, hi: b.xMax };
}

function zRange(b: Bounds3D): Range {
  return { lo: b.zMin - CUT_MARGIN_MM, hi: b.zMax + CUT_MARGIN_MM };
}

function clip(piece: Shape3D, region: Shape3D): Shape3D {
  try {
    return unwrap(intersect(piece, region));
  } finally {
    region.delete();
  }
}

/**
 * Tongue positions along a seam: one near each evenly spaced target, moved to
 * the nearest spot where `isSolid` holds, and dropped when its share of the
 * seam has none.
 */
export function chooseSeamRows(
  range: Range,
  halfBandMm: number,
  isSolid: (along: number) => boolean
): number[] {
  const lo = range.lo + halfBandMm;
  const hi = range.hi - halfBandMm;
  if (hi < lo) return [];
  const length = range.hi - range.lo;
  const count = Math.max(1, Math.round(length / ROW_PITCH_MM));
  const share = length / count;
  const reach = share / 2 - halfBandMm;
  const rows: number[] = [];
  for (let i = 0; i < count; i++) {
    const target = Math.min(hi, Math.max(lo, range.lo + share * (i + 0.5)));
    for (let d = 0; d <= Math.max(0, reach); d += ROW_SEARCH_STEP_MM) {
      const found = (d === 0 ? [target] : [target + d, target - d]).find(
        (y) => y >= lo && y <= hi && isSolid(y)
      );
      if (found !== undefined) {
        rows.push(found);
        break;
      }
    }
  }
  return rows;
}

interface Joint {
  readonly at: number;
  readonly rows: readonly number[];
  /** The part's section around the seam, which the tongues are cut from. */
  readonly section: Shape3D;
}

function planJoint(
  piece: Shape3D,
  at: number,
  frame: Frame,
  plan: FlatSplitPlan,
  rowRange: Range,
  crossSeams: readonly number[]
): Joint {
  const { axis, bounds, cl, span } = frame;
  const wall = { lo: at - span.behind, hi: at + span.ahead };
  const section = clip(piece, frameBox(axis, wall, alongRange(axis, bounds), zRange(bounds)));
  const half = tongueBandHalf(cl);
  const keepOut = half + span.ahead;
  const plate = { lo: plan.plateZ[0], hi: plan.plateZ[1] };
  const bandVolume = (wall.hi - wall.lo) * 2 * half * (plate.hi - plate.lo);
  const rows = chooseSeamRows(rowRange, half, (along) => {
    if (crossSeams.some((seam) => Math.abs(along - seam) < keepOut)) return false;
    const band = frameBox(axis, wall, { lo: along - half, hi: along + half }, plate);
    try {
      const hit = intersect(section, band);
      if (!isOk(hit)) return false;
      const solid = volumeOf(hit.value) >= SOLID_BAND_RATIO * bandVolume;
      hit.value.delete();
      return solid;
    } finally {
      band.delete();
    }
  });
  return { at, rows, section };
}

function puzzlePrism(frame: Frame, at: number, along: number, kind: 'tongue' | 'groove'): Shape3D {
  const { axis, bounds, cl } = frame;
  const pt = (wall: number, bp: number): [number, number] =>
    axis === 'x' ? [wall, bp] : [bp, wall];
  const z = zRange(bounds);
  const depth = z.hi - z.lo;
  const prism =
    kind === 'tongue'
      ? makePuzzleTongue(pt, at, along, 1, depth)
      : makePuzzleGroove(pt, at, along, -1, cl, 1, depth);
  try {
    return translate(prism, [0, 0, z.hi]);
  } finally {
    prism.delete();
  }
}

function replace(current: Shape3D, next: Shape3D): Shape3D {
  current.delete();
  return next;
}

function cutAlong(
  piece: Shape3D,
  seams: readonly number[],
  frame: Frame,
  plan: FlatSplitPlan,
  rowRange: Range,
  crossSeams: readonly number[]
): Shape3D[] {
  if (seams.length === 0) return [piece];
  const { axis, bounds } = frame;
  const outer = wallRange(axis, bounds);
  const along = alongRange(axis, bounds);
  const wide = { lo: along.lo - CUT_MARGIN_MM, hi: along.hi + CUT_MARGIN_MM };
  const joints: Joint[] = [];
  const parts: Shape3D[] = [];
  let current: Shape3D | null = null;
  try {
    for (const at of seams) joints.push(planJoint(piece, at, frame, plan, rowRange, crossSeams));
    for (let i = 0; i <= joints.length; i++) {
      const from = i === 0 ? outer.lo - CUT_MARGIN_MM : joints[i - 1].at;
      const to = i === joints.length ? outer.hi + CUT_MARGIN_MM : joints[i].at;
      current = clip(piece, frameBox(axis, { lo: from, hi: to }, wide, zRange(bounds)));
      for (const row of i > 0 ? joints[i - 1].rows : []) {
        const groove = puzzlePrism(frame, from, row, 'groove');
        try {
          current = replace(current, unwrap(cut(current, groove)));
        } finally {
          groove.delete();
        }
      }
      for (const row of i < joints.length ? joints[i].rows : []) {
        const tongue = clip(joints[i].section, puzzlePrism(frame, to, row, 'tongue'));
        try {
          current = replace(current, unwrap(fuse(current, tongue)));
        } finally {
          tongue.delete();
        }
      }
      parts.push(current);
      current = null;
    }
    piece.delete();
    return parts;
  } catch (e) {
    current?.delete();
    for (const p of parts) p.delete();
    throw e;
  } finally {
    for (const j of joints) j.section.delete();
  }
}

function rowRangeBetween(
  outer: Range,
  seams: readonly number[],
  i: number,
  edgeInsetMm: number,
  span: JointSpan
): Range {
  return {
    lo: i === 0 ? outer.lo + edgeInsetMm : seams[i - 1] + span.ahead,
    hi: i === seams.length ? outer.hi - edgeInsetMm : seams[i] - span.ahead,
  };
}

/**
 * Split `piece` at the plan's seams, in X order then Y order. With no seams
 * the piece comes back alone. On success the piece is consumed; on failure it
 * is left whole for the caller, and nothing else stays live.
 */
export function splitFlatPart(piece: Shape3D, plan: FlatSplitPlan): Result<Shape3D[]> {
  if (plan.seamsX.length === 0 && plan.seamsY.length === 0) return ok([piece]);
  const columns: Shape3D[] = [];
  const parts: Shape3D[] = [];
  try {
    const cl = dividerJointClearance(plan.nozzleSizeMm);
    const span = dividerJointSpan(cl);
    const bounds = getBounds(piece);
    const inset = plan.edgeInsetMm;
    const outerX = wallRange('x', bounds);
    const outerY = wallRange('y', bounds);
    // `cutAlong` consumes its input only on success, so the copy stays tracked
    // until then and the caller's piece stays whole when a cut throws.
    const copy = unwrap(clone(piece));
    columns.push(copy);
    const cutColumns = cutAlong(
      copy,
      plan.seamsX,
      { axis: 'x', bounds, cl, span },
      plan,
      { lo: outerY.lo + inset, hi: outerY.hi - inset },
      plan.seamsY
    );
    columns.length = 0;
    columns.push(...cutColumns);
    const count = columns.length;
    while (columns.length > 0) {
      const rows = rowRangeBetween(outerX, plan.seamsX, count - columns.length, inset, span);
      parts.push(
        ...cutAlong(columns[0], plan.seamsY, { axis: 'y', bounds, cl, span }, plan, rows, [])
      );
      columns.shift();
    }
    piece.delete();
    return ok(parts);
  } catch (e) {
    for (const shape of [...columns, ...parts]) shape.delete();
    if (isWasmTrap(e)) throw e;
    return err(e instanceof Error ? e : new Error(String(e)));
  }
}

/**
 * Seams for `solid` on `fit`'s bed, in the solid's own frame. They come from
 * its bounds, so a pull tab or a hinge barrel past the footprint counts.
 */
export function planSeamsForSolid(solid: Shape3D, fit: DividerBedFit): FlatPartSeams {
  const b = getBounds(solid);
  const seams = planFlatPartSeams(b.xMax - b.xMin, b.yMax - b.yMin, fit);
  const centreX = (b.xMin + b.xMax) / 2;
  const centreY = (b.yMin + b.yMax) / 2;
  return { x: seams.x.map((x) => x + centreX), y: seams.y.map((y) => y + centreY) };
}
