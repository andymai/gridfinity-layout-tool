import { CUTOUT_CHANGE_LIMITS, type SmoothOp } from '@/agent/contract';
import type { PocketSmooth } from '@/agent/reader/cutoutSmooth';
import {
  drawnRegion,
  storedPatch,
  type OutlinePatch,
} from '../components/OutlineCleanup/cleanupFrame';
import { binBoard } from '../components/panel/CutoutsSection/packIntoBin';
import { isSelfIntersecting } from '../components/panel/CutoutsSection/pathGeometrySegments';
import { checkPockets, MIN_MATERIAL_MM } from '../components/panel/CutoutsSection/pocketChecks';
import { getPathBounds } from '../components/panel/CutoutsSection/pathGeometry';
import type { PathPoint } from '../types';
import type { BinParams, Cutout } from '../types';
import { minAreaRect } from '@/shared/scanTrace/minAreaRect';
import {
  cleanOutline,
  GaugeOverworked,
  islandsApart,
  NO_CLEANUP,
  type GaugeWork,
  type Pt,
  type Region,
} from '@/shared/outlineCleanup';
import {
  cutsCavityTool,
  hasCutSize,
  planCutoutCuts,
  subtractFront,
} from '@/shared/utils/cutoutCutPlan';
import { clearedProfile, entryChamferWidth } from '@/shared/utils/cutoutFit';
import { cuttablePolyline, pathHoleCuts } from '@/shared/utils/pathCutoutOutline';
import { withoutIslands } from './cutoutArrangeRules';

type Settings = Record<string, unknown>;
type Update = (params: Settings, id: string, patch: Readonly<Partial<Cutout>>) => Settings;

const listOf = (params: Settings): Cutout[] =>
  Array.isArray(params.cutouts) ? (params.cutouts as Cutout[]) : [];

/**
 * Gauge work that a cleanup may spend for each unit of its cost. The cost of
 * one call has a limit, so this bounds the time of all its cleanups together.
 */
const WORK_PER_COST = 100_000;

/** `slow`: the cleanup passed its work limit before it found an outline that holds. */
type Cleaned = OutlinePatch | 'tangled' | 'slow' | 'none';

// The card, the preview and Apply each prepare the same call: each cleanup runs once.
const cleaned = new Map<string, Cleaned>();
const CLEANED_KEPT = 16;

/** The editor's Outline cleanup of a pocket, held so that it never moves inside the original. */
function cleanedPatch(cutout: Cutout, region: Region, op: SmoothOp, cost: number): Cleaned {
  const settings = {
    ...NO_CLEANUP,
    simplify: op.simplify,
    curves: op.curves ?? false,
    straighten: op.straighten ?? false,
    roundInside: op.roundInside ?? 0,
    neverInward: true,
  };
  const key = JSON.stringify([cutout.path, cutout.holes ?? null, cutout.rotation, settings]);
  const known = cleaned.get(key);
  if (known !== undefined) return known;
  const work: GaugeWork = { spent: 0, most: cost * WORK_PER_COST };
  let result: Cleaned;
  try {
    // The hold reads islands that cross or stray as more pocket to cover, and pushes far out.
    if (!islandsApart(region, work)) result = 'tangled';
    else {
      const outline = cleanOutline(region, settings, 0, undefined, work);
      result =
        outline && !isSelfIntersecting(outline.path)
          ? storedPatch(outline, cutout.rotation)
          : 'none';
    }
  } catch (error) {
    if (!(error instanceof GaugeOverworked)) throw error;
    result = 'slow';
  }
  if (cleaned.size >= CLEANED_KEPT) cleaned.delete(cleaned.keys().next().value ?? '');
  cleaned.set(key, result);
  return result;
}

const corner = (p: Pt): PathPoint => ({
  x: p.x,
  y: p.y,
  handleIn: null,
  handleOut: null,
  symmetric: false,
});

/**
 * The pocket's rings as the builder cuts them, turned as drawn: each curve as
 * its chords, which reach past it where it bows into the pocket. Held to
 * these, the cleaned pocket holds the original as cut.
 */
function cutRegion(cutout: Cutout, path: readonly PathPoint[]): Region | null {
  const asCut = (ring: readonly PathPoint[]) => (cuttablePolyline(ring) ?? []).map(corner);
  const b = getPathBounds(path);
  const pivot = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  return drawnRegion({ ...cutout, path: asCut(path), holes: cutout.holes?.map(asCut) }, pivot);
}

const ringLength = (ring: readonly Pt[]): number =>
  ring.reduce((sum, p, i) => {
    const q = ring[(i + 1) % ring.length];
    return sum + Math.hypot(q.x - p.x, q.y - p.y);
  }, 0);

/**
 * The group op under which a looser outline of the pocket makes the group's
 * pocket tighter: the front shape of a subtract, or any shape of an exclude.
 */
function cutsAway(params: Settings, id: string): 'subtract' | 'exclude' | null {
  const bin = params as unknown as BinParams;
  for (const unit of planCutoutCuts(listOf(params), bin, { through: true })) {
    if (unit.kind !== 'group' || !unit.members.some((member) => member.id === id)) continue;
    if (subtractFront(unit)?.id === id) return 'subtract';
    if (unit.op === 'exclude' && unit.members.filter(hasCutSize).length > 1) return 'exclude';
  }
  return null;
}

/** How far the pocket's cut reaches under the stacking lip, as its own group places it. */
function underLip(params: Settings, id: string): number | undefined {
  const bin = params as unknown as BinParams;
  const list = listOf(params);
  const group = list.find((c) => c.id === id)?.groupId;
  const unit = list.filter(
    (c) => c.id === id || (group !== null && group !== undefined && c.groupId === group)
  );
  return checkPockets(withoutIslands(unit), bin, binBoard(bin)).find(
    (issue) => issue.kind === 'lip' && issue.ids.includes(id)
  )?.mm;
}

/** Each island of the pocket, as drawn, with what the island check reads across its top. */
function islands(cutout: Cutout): { readonly ring: readonly Pt[]; readonly mm: number }[] {
  const rings = drawnRegion(cutout)?.holes ?? [];
  const { clearance } = clearedProfile(cutout);
  return pathHoleCuts(cutout, clearance, entryChamferWidth(cutout)).flatMap((cut) => {
    const ring = rings.at(cut.index);
    return ring ? [{ ring, mm: minAreaRect(cut.rim)?.height ?? 0 }] : [];
  });
}

type Box = { minX: number; minY: number; maxX: number; maxY: number };
const boxOf = (ring: readonly Pt[]): Box =>
  ring.reduce(
    (b, p) => ({
      minX: Math.min(b.minX, p.x),
      minY: Math.min(b.minY, p.y),
      maxX: Math.max(b.maxX, p.x),
      maxY: Math.max(b.maxY, p.y),
    }),
    { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
  );
// Flattening each outline for the drawn frame moves its points by less than this.
const DRAWN_MM = 0.01;
const holds = (outer: Box, inner: Box): boolean =>
  inner.minX >= outer.minX - DRAWN_MM &&
  inner.minY >= outer.minY - DRAWN_MM &&
  inner.maxX <= outer.maxX + DRAWN_MM &&
  inner.maxY <= outer.maxY + DRAWN_MM;

const area = (b: Box): number => (b.maxX - b.minX) * (b.maxY - b.minY);

/**
 * The thinnest island that the cleanup leaves too thin to print and thinner
 * than the island it comes from. Held, each cleaned island lies inside the
 * island it comes from, so that one is the smallest original that holds its box.
 */
function thinnerIsland(before: Cutout, after: Cutout): number | null {
  const thin = islands(after).filter((island) => island.mm < MIN_MATERIAL_MM - 1e-6);
  if (thin.length === 0) return null;
  const was = islands(before).map((island) => ({ box: boxOf(island.ring), mm: island.mm }));
  const thinner = thin.filter((island) => {
    const box = boxOf(island.ring);
    const from = was
      .filter((original) => holds(original.box, box))
      .reduce<(typeof was)[number] | null>(
        (best, original) =>
          best === null || area(original.box) < area(best.box) ? original : best,
        null
      );
    return from === null || island.mm < from.mm - 1e-6;
  });
  return thinner.length > 0 ? Math.min(...thinner.map((island) => island.mm)) : null;
}

/**
 * The editor's Outline cleanup of one pocket, as its Outline section runs it,
 * never inward of the original. It refuses what a looser outline still makes
 * worse inside the pocket: a thinner island, or a cut further under the lip.
 */
export function smoothRule(update: Update): PocketSmooth {
  return (params, op, room = Infinity) => {
    const cutout = listOf(params).find((c) => c.id === op.id);
    if (cutout?.shape !== 'path' || !cutout.path) return { outcome: 'notPath' };
    if (cutout.toolSetPart !== undefined) return { outcome: 'toolSetPart' };
    // The builder cuts such an outline as its box, and leaves out such an island.
    if ([cutout.path, ...(cutout.holes ?? [])].some((ring) => cuttablePolyline(ring) === null)) {
      return { outcome: 'uncut' };
    }
    const away = cutsAway(params, op.id);
    if (away !== null) return { outcome: 'cutsAway', op: away };
    const region = cutRegion(cutout, cutout.path);
    if (!region) return { outcome: 'notPath' };
    const rings = [region.outline, ...region.holes];
    const mm = rings.reduce((sum, ring) => sum + ringLength(ring), 0);
    const points = rings.reduce((sum, ring) => sum + ring.length, 0);
    const cost = mm + points * CUTOUT_CHANGE_LIMITS.SMOOTH_POINT_COST;
    // Too large for any call, so refused before the gauge's grid is built for it.
    if (cost > CUTOUT_CHANGE_LIMITS.SMOOTH_COST) return { outcome: 'tooLarge', cost, mm, points };
    if (cost > room) return { outcome: 'tooLarge', cost, mm, points };
    const patch = cleanedPatch(cutout, region, op, cost);
    if (typeof patch === 'string') return { outcome: patch };
    const next = update(params, op.id, patch);
    const after = listOf(next).find((c) => c.id === op.id);
    // A pocket that the builder does not cut prints no island.
    const island = after && cutsCavityTool(cutout) ? thinnerIsland(cutout, after) : null;
    if (island !== null) return { outcome: 'worse', kind: 'island', mm: island };
    const lipNow = underLip(next, op.id);
    const lipWas = underLip(params, op.id);
    if (lipNow !== undefined && (lipWas === undefined || lipNow > lipWas + 1e-6)) {
      return { outcome: 'worse', kind: 'lip', mm: lipNow };
    }
    return { outcome: 'smoothed', params: next, cost };
  };
}
