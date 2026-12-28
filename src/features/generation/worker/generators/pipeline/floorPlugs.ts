/**
 * Moves the floor under a pattern window from the body to the socket.
 *
 * OCCT's cut gets slower per hole as the hole count grows, and the body takes
 * every hole of the floor in one cut. So where a window is plain floor, the body
 * takes one opening instead, and the box that fills it (the plug) is fused onto
 * the socket cell below. One cut then carves plug and cell, once per kind of cell.
 */

import {
  box,
  compound,
  cutAll,
  fuse,
  getBounds,
  getFaces,
  getSolids,
  intersect,
  measureVolume,
  unwrap,
} from 'brepjs';
import type { Bounds3D, Shape3D, ValidSolid } from 'brepjs';
import type { BooleanOpts } from '@/features/generation/worker/generators/meshUtils';
import type { DeferredCut } from '@/features/generation/worker/generators/pipeline/types';
import { FLOOR_PATTERN_BORDER } from '@/features/generation/worker/generators/floorPatternWindow';
import { COPLANAR_MARGIN } from '@/features/generation/worker/generators/generatorConstants';
import { FeatureTag } from '@/features/generation/worker/generators/featureTags';
import { collectOrigins } from '@/features/generation/worker/generators/pipeline/collectOrigins';

/** Inside the border that the pattern keeps clear, so the opening meets no wall. */
const PLUG_BORDER_MM = FLOOR_PATTERN_BORDER / 2;
const FIT_MM = 1e-4;
const VOLUME_FIT = 1e-6;
const SEAM_FIT_MM = 1e-3;

function boxOf(b: Bounds3D): Shape3D {
  return box(b.xMax - b.xMin, b.yMax - b.yMin, b.zMax - b.zMin, {
    at: [(b.xMin + b.xMax) / 2, (b.yMin + b.yMax) / 2, (b.zMin + b.zMax) / 2],
  });
}

/** Whether the middle of `inner` is over or under `outer`. */
export function isOver(outer: Bounds3D, inner: Bounds3D): boolean {
  const x = (inner.xMin + inner.xMax) / 2;
  const y = (inner.yMin + inner.yMax) / 2;
  return x > outer.xMin && x < outer.xMax && y > outer.yMin && y < outer.yMax;
}

function isPlainBox(piece: Shape3D, want: Bounds3D): boolean {
  if (getFaces(piece).length !== 6) return false;
  const got = getBounds(piece);
  const sides = ['xMin', 'xMax', 'yMin', 'yMax', 'zMin', 'zMax'] as const;
  if (sides.some((side) => Math.abs(got[side] - want[side]) > FIT_MM)) return false;
  const full = (want.xMax - want.xMin) * (want.yMax - want.yMin) * (want.zMax - want.zMin);
  return Math.abs(unwrap(measureVolume(piece)) - full) <= full * VOLUME_FIT;
}

/**
 * The body with one opening for each window that is plain floor, and the cuts
 * with the plug that each opening needs. Null when no window is plain: a divider
 * root, a floor text, a ramp or a fillet in the window keeps the body's own floor.
 */
export function openFloorWindows(
  body: Shape3D,
  cuts: readonly DeferredCut[],
  floorThickness: number,
  opts: BooleanOpts
): { body: Shape3D; cuts: DeferredCut[] } | null {
  if (cuts.length === 0) return null;
  const slabs = cuts.map(({ tool }) => {
    const b = getBounds(tool);
    return {
      xMin: b.xMin - PLUG_BORDER_MM,
      xMax: b.xMax + PLUG_BORDER_MM,
      yMin: b.yMin - PLUG_BORDER_MM,
      yMax: b.yMax + PLUG_BORDER_MM,
      zMin: 0,
      zMax: floorThickness,
    };
  });
  // Taller than the floor, so anything that stands on it makes the piece taller too.
  const probes = slabs.map((slab) =>
    boxOf({ ...slab, zMin: -COPLANAR_MARGIN, zMax: floorThickness + COPLANAR_MARGIN })
  );
  const scratch: Shape3D[] = [...probes];
  try {
    const group = compound(probes) as Shape3D;
    scratch.push(group);
    const inside = unwrap(intersect(body, group, { ...opts, unsafe: true }));
    scratch.push(inside);
    const pieces = getSolids(inside).map((solid) => ({ solid, bounds: getBounds(solid) }));
    const plugged = cuts.map((cut, i) => {
      const own = pieces.filter((piece) => isOver(slabs[i], piece.bounds));
      return own.length === 1 && isPlainBox(own[0].solid, slabs[i])
        ? { ...cut, plug: slabs[i] }
        : cut;
    });
    const openings = probes.filter((_, i) => plugged[i].plug);
    if (openings.length === 0) return null;
    return { body: unwrap(cutAll(body, openings as ValidSolid[], opts)), cuts: plugged };
  } finally {
    for (const s of scratch) s.delete();
  }
}

/** `cell` with its plugs on top, as one solid. Each step goes into `scratch`. */
export function fusePlugs(
  cell: Shape3D,
  plugs: readonly Bounds3D[],
  scratch: Shape3D[],
  opts: BooleanOpts
): Shape3D {
  let joined = cell;
  for (const plug of plugs) {
    const blank = boxOf(plug);
    scratch.push(blank);
    collectOrigins(blank, FeatureTag.BASE, new Map());
    joined = unwrap(fuse(joined as ValidSolid, blank as ValidSolid, opts));
    scratch.push(joined);
  }
  if (getSolids(joined).length !== 1) throw new Error('a floor plug does not rest on its cell');
  return joined;
}

/** The plugs in an export solid, for the lines of the pieces that a split cuts from it. */
export const plugsInExport = new WeakMap<Shape3D, readonly Bounds3D[]>();

/**
 * Drops the edge lines on the sides of the plugs, which stand at `origin`. A plug is
 * flush with the floor around it, so its outline would draw a joint on a flat floor.
 */
export function dropPlugSeams(
  lines: ArrayLike<number>,
  plugs: readonly Bounds3D[],
  [ox, oy, oz]: readonly [number, number, number]
): ArrayLike<number> {
  if (plugs.length === 0) return lines;
  const within = (lo: number, hi: number, a: number, b: number): boolean =>
    Math.min(a, b) >= lo - SEAM_FIT_MM && Math.max(a, b) <= hi + SEAM_FIT_MM;
  const on = (side: number, a: number, b: number): boolean => within(side, side, a, b);
  const kept: number[] = [];
  for (let i = 0; i < lines.length; i += 6) {
    const line = [0, 1, 2, 3, 4, 5].map((k) => lines[i + k]);
    const [x0, x1] = [line[0] - ox, line[3] - ox];
    const [y0, y1] = [line[1] - oy, line[4] - oy];
    const isSeam = plugs.some(
      (p) =>
        within(p.zMin, p.zMax, line[2] - oz, line[5] - oz) &&
        within(p.xMin, p.xMax, x0, x1) &&
        within(p.yMin, p.yMax, y0, y1) &&
        (on(p.xMin, x0, x1) || on(p.xMax, x0, x1) || on(p.yMin, y0, y1) || on(p.yMax, y0, y1))
    );
    if (!isSeam) kept.push(...line);
  }
  return kept;
}
