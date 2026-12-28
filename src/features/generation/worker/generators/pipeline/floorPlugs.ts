/**
 * The floor pattern without one boolean over every hole in the floor.
 *
 * OCCT's cost for a cut grows faster than its count of holes, and a 5 x 5 bin
 * carries more than a thousand. The body therefore takes each window's slab as
 * one plain opening, and a perforated plug that fills the opening rides with the
 * base socket. `body - holes = (body - slab) + (body & slab - holes)`, so the
 * model is the same; only the plug's seam is new. Windows that share a
 * `localKey` hold the same holes, so one plug is carved and the rest are copies.
 *
 * A window takes a plug only when the body inside its slab is a plain box of
 * floor. Anything else there (a divider root, floor text, a fillet) keeps the
 * old cut for that window.
 */

import {
  box,
  compound,
  cutAll,
  cutAllBisect,
  fuse,
  getBounds,
  getFaces,
  getSolids,
  intersect,
  measureVolume,
  translate,
  unwrap,
} from 'brepjs';
import type { Bounds3D, Shape3D, ValidSolid } from 'brepjs';
import type { BooleanOpts } from '@/features/generation/worker/generators/meshUtils';
import type { FloorCut } from '@/features/generation/worker/generators/floorPatternBuilder';
import { FLOOR_PATTERN_BORDER } from '@/features/generation/worker/generators/floorPatternWindow';
import { FeatureTag } from '@/features/generation/worker/generators/featureTags';
import { quantize } from '@/features/generation/worker/generators/cacheKeyUtils';
import {
  collectOrigins,
  copyFaceOrigins,
} from '@/features/generation/worker/generators/pipeline/collectOrigins';
import { checkCancelled } from '@/features/generation/worker/generators/utils/abort';
import { isWasmTrap } from '@/shared/generation/wasmTrap';

const SLAB_PAD_MM = FLOOR_PATTERN_BORDER / 2;
const FIT_MM = 1e-4;
const VOLUME_FIT = 1e-6;

export interface PlugBox {
  readonly xMin: number;
  readonly xMax: number;
  readonly yMin: number;
  readonly yMax: number;
  readonly zMin: number;
  readonly zMax: number;
}

/** One entry per floor cut: the plug that replaces its holes in the body, or null. */
export type FloorPlugPlan = readonly (PlugBox | null)[];

function slabFor(cut: FloorCut, local: Map<string, Bounds3D>): Bounds3D {
  let rel = local.get(cut.localKey);
  if (!rel) {
    const b = getBounds(cut.tool);
    rel = {
      xMin: b.xMin - cut.x - SLAB_PAD_MM,
      xMax: b.xMax - cut.x + SLAB_PAD_MM,
      yMin: b.yMin - cut.y - SLAB_PAD_MM,
      yMax: b.yMax - cut.y + SLAB_PAD_MM,
      zMin: b.zMin,
      zMax: b.zMax,
    };
    local.set(cut.localKey, rel);
  }
  return {
    xMin: cut.x + rel.xMin,
    xMax: cut.x + rel.xMax,
    yMin: cut.y + rel.yMin,
    yMax: cut.y + rel.yMax,
    zMin: rel.zMin,
    zMax: rel.zMax,
  };
}

function boxOf(b: PlugBox): Shape3D {
  return translate(box(b.xMax - b.xMin, b.yMax - b.yMin, b.zMax - b.zMin), [
    b.xMin,
    b.yMin,
    b.zMin,
  ]);
}

function near(a: number, b: number): boolean {
  return Math.abs(a - b) <= FIT_MM;
}

function isPlainFloor(piece: Shape3D, slab: Bounds3D, floor: FloorSpan): PlugBox | null {
  if (getFaces(piece).length !== 6) return null;
  const b = getBounds(piece);
  if (
    !near(b.xMin, slab.xMin) ||
    !near(b.xMax, slab.xMax) ||
    !near(b.yMin, slab.yMin) ||
    !near(b.yMax, slab.yMax) ||
    !near(b.zMin, floor.zMin) ||
    !near(b.zMax, floor.zMax) ||
    floor.zMin <= slab.zMin ||
    floor.zMax >= slab.zMax
  ) {
    return null;
  }
  const plug = { ...slab, zMin: floor.zMin, zMax: floor.zMax };
  const full = (plug.xMax - plug.xMin) * (plug.yMax - plug.yMin) * (plug.zMax - plug.zMin);
  const volume = unwrap(measureVolume(piece));
  if (Math.abs(volume - full) > full * VOLUME_FIT) return null;
  return plug;
}

/** The body's floor slab, bottom and top, in the frame of the floor cuts. */
export interface FloorSpan {
  readonly zMin: number;
  readonly zMax: number;
}

function contains(slab: Bounds3D, b: Bounds3D): boolean {
  const cx = (b.xMin + b.xMax) / 2;
  const cy = (b.yMin + b.yMax) / 2;
  return cx > slab.xMin && cx < slab.xMax && cy > slab.yMin && cy < slab.yMax;
}

/**
 * Which windows of `body` can take a plug. Every window gets null when the
 * check itself fails, which keeps the old cut for all of them.
 */
export function planFloorPlugs(
  body: Shape3D,
  cuts: readonly FloorCut[],
  floor: FloorSpan
): FloorPlugPlan {
  const none = cuts.map(() => null);
  if (cuts.length === 0) return none;
  const local = new Map<string, Bounds3D>();
  const slabs = cuts.map((c) => slabFor(c, local));
  const tools = slabs.map(boxOf);
  const group = compound(tools) as Shape3D;
  let common: Shape3D | null = null;
  try {
    common = unwrap(intersect(body, group, { unsafe: true }));
    const pieces = getSolids(common);
    return slabs.map((slab) => {
      const inside = pieces.filter((p) => contains(slab, getBounds(p)));
      return inside.length === 1 ? isPlainFloor(inside[0], slab, floor) : null;
    });
  } catch (e) {
    if (isWasmTrap(e)) throw e;
    return none;
  } finally {
    common?.delete();
    group.delete();
    for (const t of tools) t.delete();
  }
}

/** A key for the plan, so a cache of the carved socket can tell plans apart. */
export function floorPlugPlanKey(plan: FloorPlugPlan): string {
  return plan
    .map((p) =>
      p ? [p.xMin, p.xMax, p.yMin, p.yMax, p.zMin, p.zMax].map((v) => quantize(v)).join(':') : '-'
    )
    .join(',');
}

/** The body with a plain opening where each plug goes. Leaves `body` alive. */
export function openFloorWindows(
  body: Shape3D,
  cuts: readonly FloorCut[],
  plan: FloorPlugPlan,
  opts: BooleanOpts
): Shape3D | null {
  const local = new Map<string, Bounds3D>();
  const slabs: Shape3D[] = [];
  cuts.forEach((cut, i) => {
    const slab = slabFor(cut, local);
    if (plan[i]) slabs.push(boxOf(slab));
  });
  if (slabs.length === 0) return null;
  try {
    const opened = unwrap(cutAll(body, slabs as ValidSolid[], opts));
    return opened === body ? null : opened;
  } catch (e) {
    if (isWasmTrap(e)) throw e;
    return null;
  } finally {
    for (const s of slabs) s.delete();
  }
}

function relativeKey(cut: FloorCut, p: PlugBox): string {
  return [
    cut.localKey,
    quantize(p.xMin - cut.x),
    quantize(p.xMax - cut.x),
    quantize(p.yMin - cut.y),
    quantize(p.yMax - cut.y),
    quantize(p.zMin),
    quantize(p.zMax),
  ].join('|');
}

/**
 * The perforated plugs of `plan`, owned by the caller, or null when a carve
 * dropped a hole: the openings are then wrong, and the caller has to fall back.
 */
export function buildFloorPlugs(
  cuts: readonly FloorCut[],
  plan: FloorPlugPlan,
  opts: BooleanOpts
): Shape3D[] | null {
  const carved = new Map<string, { shape: Shape3D; x: number; y: number }>();
  const plugs: Shape3D[] = [];
  try {
    cuts.forEach((cut, i) => {
      const p = plan[i];
      if (!p) return;
      checkCancelled(opts.signal);
      const key = relativeKey(cut, p);
      let rep = carved.get(key);
      if (!rep) {
        const blank = boxOf(p);
        collectOrigins(blank, FeatureTag.BASE, new Map());
        const { shape, telemetry } = unwrap(
          cutAllBisect(blank as ValidSolid, [cut.tool] as ValidSolid[], opts)
        );
        if (shape !== blank) blank.delete();
        if (telemetry.failedInputs.length > 0 || shape === blank) {
          shape.delete();
          throw new PlugCarveFailed();
        }
        rep = { shape, x: cut.x, y: cut.y };
        carved.set(key, rep);
        plugs.push(rep.shape);
        return;
      }
      plugs.push(translate(rep.shape, [cut.x - rep.x, cut.y - rep.y, 0]));
    });
    return plugs;
  } catch (e) {
    for (const p of plugs) p.delete();
    if (e instanceof PlugCarveFailed) return null;
    throw e;
  }
}

class PlugCarveFailed extends Error {}

function cellSignature(cell: Shape3D, b: Bounds3D): string {
  const faces = getFaces(cell)
    .map((f) => {
      const fb = getBounds(f);
      return [
        fb.xMin - b.xMin,
        fb.xMax - b.xMin,
        fb.yMin - b.yMin,
        fb.yMax - b.yMin,
        fb.zMin - b.zMin,
        fb.zMax - b.zMin,
      ]
        .map((v) => quantize(v))
        .join(':');
    })
    .sort();
  return [quantize(unwrap(measureVolume(cell))), ...faces].join(';');
}

function plugsOver(
  bounds: Bounds3D,
  over: readonly Shape3D[],
  cuts: readonly FloorCut[],
  plan: FloorPlugPlan | null
): { cut: FloorCut; plug: PlugBox; index: number }[] {
  if (!plan) return [];
  const found: { cut: FloorCut; plug: PlugBox; index: number }[] = [];
  cuts.forEach((cut, index) => {
    const plug = plan[index];
    if (plug && over.includes(cut.tool) && contains(bounds, plug)) {
      found.push({ cut, plug, index });
    }
  });
  return found;
}

/**
 * The cell with its plugs fused on top, or the cell itself when it has none.
 * A plug has to join its cell before the export fuse: solids inside one
 * argument of a boolean are never intersected with each other, so a plug
 * beside its cell in the socket compound would keep their shared faces.
 */
function withPlugsFused(
  cell: Shape3D,
  plugs: readonly { plug: PlugBox }[],
  opts: BooleanOpts
): Shape3D {
  let joined = cell;
  for (const { plug } of plugs) {
    const blank = boxOf(plug);
    collectOrigins(blank, FeatureTag.BASE, new Map());
    try {
      const next = unwrap(fuse(joined as ValidSolid, blank as ValidSolid, opts));
      if (joined !== cell) joined.delete();
      joined = next;
    } finally {
      blank.delete();
    }
  }
  return joined;
}

/**
 * Cut each cell with the floor cuts over it, carving a cell once when another
 * with the same shape and the same cuts in the same places came before. A cell
 * under a window of `plan` takes that window's plug first, so one cut carves
 * both. Cells with a tool that is not a floor cut are carved on their own.
 * Returns the carved cells in order, whether every carve kept all of its
 * tools, and the plan without the plugs that went into a cell.
 */
export function carveCellsOnce(
  cells: readonly Shape3D[],
  tools: readonly Shape3D[],
  cuts: readonly FloorCut[],
  plan: FloorPlugPlan | null,
  socket: Shape3D,
  opts: BooleanOpts
): { parts: Shape3D[]; carved: Shape3D[]; complete: boolean; unplaced: FloorPlugPlan } {
  const cutOf = new Map(cuts.map((c) => [c.tool, c]));
  const toolBounds = tools.map((t) => getBounds(t));
  const reps = new Map<string, { shape: Shape3D; bounds: Bounds3D }>();
  const parts: Shape3D[] = [];
  const carved: Shape3D[] = [];
  let complete = true;
  const placedPlugs = new Set<number>();
  for (const cell of cells) {
    const bounds = getBounds(cell);
    const over = tools.filter((_, i) => touches(bounds, toolBounds[i]));
    if (over.length === 0) {
      parts.push(cell);
      continue;
    }
    const plugs = plugsOver(bounds, over, cuts, plan);
    for (const p of plugs) placedPlugs.add(p.index);
    const placed = over.map((t) => cutOf.get(t));
    const key = placed.every((c) => c !== undefined)
      ? [
          cellSignature(cell, bounds),
          ...placed
            .map(
              (c) => `${c.localKey}@${quantize(c.x - bounds.xMin)},${quantize(c.y - bounds.yMin)}`
            )
            .sort(),
          ...plugs.map(({ cut, plug }) => relativeKey(cut, plug)).sort(),
        ].join('#')
      : null;
    const rep = key !== null ? reps.get(key) : undefined;
    if (rep) {
      const copy = translate(rep.shape, [
        bounds.xMin - rep.bounds.xMin,
        bounds.yMin - rep.bounds.yMin,
        bounds.zMin - rep.bounds.zMin,
      ]);
      carved.push(copy);
      parts.push(copy);
      continue;
    }
    copyFaceOrigins(cell, [socket]);
    const base = withPlugsFused(cell, plugs, opts);
    const { shape, telemetry } = unwrap(
      cutAllBisect(base as ValidSolid, over as ValidSolid[], opts)
    );
    if (base !== cell && base !== shape) base.delete();
    if (shape !== cell) carved.push(shape);
    if (telemetry.failedInputs.length > 0) complete = false;
    else if (key !== null) reps.set(key, { shape, bounds });
    parts.push(shape);
  }
  const unplaced = (plan ?? []).map((p, i) => (placedPlugs.has(i) ? null : p));
  return { parts, carved, complete, unplaced };
}

export function touches(a: Bounds3D, b: Bounds3D): boolean {
  return (
    a.xMin <= b.xMax &&
    b.xMin <= a.xMax &&
    a.yMin <= b.yMax &&
    b.yMin <= a.yMax &&
    a.zMin <= b.zMax &&
    b.zMin <= a.zMax
  );
}
