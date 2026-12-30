import type { ArrangeOp } from '@/agent/contract';
import type { ArrangeRules, PlaceIssue } from '@/agent/reader/cutoutArrange';
import { autoArrangeCutouts } from '../components/panel/CutoutsSection/autoArrange';
import {
  cutoutPatternBounds,
  expandSelectionToGroups,
  toArrangeUnits,
  unitDepth,
  unitWidth,
} from '../components/panel/CutoutsSection/cutoutGroups';
import type { Bounds } from '../components/panel/CutoutsSection/geometryCore';
import { applyCutoutPreview } from '../components/panel/CutoutsSection/cutoutHelpers';
import { alignSelection } from '../components/panel/CutoutsSection/geometryAlign';
import {
  centerInBin,
  distributeHorizontally,
  distributeVertically,
} from '../components/panel/CutoutsSection/geometryAlignment';
import {
  flipSelectionHorizontal,
  flipSelectionVertical,
} from '../components/panel/CutoutsSection/geometryFlips';
import { computeGrowToFit } from '../components/panel/CutoutsSection/growBinToFit';
import {
  PACK_GAP_MM,
  binBoard,
  maskNotches,
  packIntoBin,
} from '../components/panel/CutoutsSection/packIntoBin';
import { DESIGNER_CONSTRAINTS } from '../constants/gridfinity';
import { isCutoutOffBoard } from '../components/panel/CutoutsSection/offBoardCutouts';
import { expandCutoutArray, expandCutoutGroup } from '@/shared/utils/cutoutArray';
import {
  checkPockets,
  drawnOverlaps,
  MIN_MATERIAL_MM,
} from '../components/panel/CutoutsSection/pocketChecks';
import { DEFAULT_GROUP_OP } from '../types';
import type { BinParams, Cutout } from '../types';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { isPartialMask } from '@/shared/utils/cellMask';
import { clearedProfile, entryChamferWidth } from '@/shared/utils/cutoutFit';
import { cutoutOutlineRing } from '@/shared/utils/cutoutOutline';
import { isWorkCounted, spendWork } from '@/shared/utils/workBudget';

type Settings = Record<string, unknown>;

const PLACE_KINDS: ReadonlySet<string> = new Set(['merge', 'wall', 'thin']);

/**
 * The pockets with their islands left out, for the pocket checks that read no
 * island: only the island check reads them, and it is the costliest part.
 */
export const withoutIslands = (cutouts: readonly Cutout[]): Cutout[] =>
  cutouts.map((c) => (c.holes ? { ...c, holes: undefined } : c));

/** The pockets that the ids name, with the rest of each group, as the header selects them. */
function targetsOf(params: BinParams, ids: readonly string[] | undefined): readonly Cutout[] {
  const all = params.cutouts;
  const chosen = ids ? all.filter((c) => ids.includes(c.id)) : all;
  return expandSelectionToGroups(all, chosen);
}

type Size = { readonly width: number; readonly depth: number };
type Placed = Readonly<Record<string, Partial<Pick<Cutout, 'x' | 'y' | 'rotation'>>>>;

/** Whether every copy that shows stands on the floor of the bin at `size`, packed as placed. */
function standsIn(params: BinParams, size: Size, placed: Placed): boolean {
  const cutouts = params.cutouts.map((c) =>
    c.id in placed ? applyCutoutPreview(c, placed[c.id]) : c
  );
  const board = binBoard({ ...params, ...size, cutouts });
  return !copiesOf(cutouts, true).some((copy) => isCutoutOffBoard(copy.cutout, board));
}

interface Packing {
  readonly size: Size;
  readonly placements: Placed;
}

const area = (size: Size): number => size.width * size.depth;

const PACK_POINT_WORK = 36;
const COPY_POINT_WORK = 4;
/** What a pack reads: each pocket, and then each point of its outline. */
const packPoints = (cutouts: readonly Cutout[]): number =>
  cutouts.reduce((sum, c) => sum + 12 + (cutoutOutlineRing(c)?.length ?? 0), 0);

function packWork(cutouts: readonly Cutout[]): number {
  const copies = copiesOf(cutouts, true).map((copy) => copy.cutout);
  return packPoints(cutouts) * PACK_POINT_WORK + packPoints(copies) * COPY_POINT_WORK;
}

/**
 * The `count` smallest bins, no larger than this one on either side, that the
 * editor's packing holds every pocket in. The packing makes its rows as wide as
 * the floor, and turns a shape only where it fits the floor it starts from, so
 * each width and depth that this bin allows gets a try.
 */
function packings(
  params: BinParams,
  turn: boolean | undefined,
  halfGrid: boolean,
  count: number
): readonly Packing[] {
  const step = halfGrid ? DESIGNER_CONSTRAINTS.MIN_DIMENSION : 1;
  let best: readonly Packing[] = [];
  const work = isWorkCounted() ? packWork(params.cutouts) : 0;
  const isFull = (cells: number): boolean =>
    best.length === count && cells >= area(best[count - 1].size);
  for (let width = step; width <= params.width + 1e-9; width += step) {
    for (let depth = step; depth <= params.depth + 1e-9; depth += step) {
      if (isFull(width * depth)) break;
      spendWork(work);
      const { size: grown, placements } = packIntoBin({ ...params, width, depth }, halfGrid, {
        turn: turn ?? true,
      });
      const size = grown ?? { width, depth };
      if (size.width > params.width + 1e-9 || size.depth > params.depth + 1e-9) continue;
      // A deeper start can turn shapes and pack them tighter, so the search goes on.
      if (isFull(area(size))) continue;
      if (best.some((b) => b.size.width === size.width && b.size.depth === size.depth)) continue;
      if (!standsIn(params, size, placements)) continue;
      const at = best.findIndex((b) => area(b.size) > area(size));
      best = best.toSpliced(at < 0 ? best.length : at, 0, { size, placements }).slice(0, count);
    }
  }
  return best;
}

/** The smallest of {@link packings}. With none, the pockets pack on this bin as it is. */
function smallestPacking(params: BinParams, turn: boolean | undefined, halfGrid: boolean): Packing {
  const best = packings(params, turn, halfGrid, 1).at(0);
  if (best !== undefined) return best;
  const { width, depth } = params;
  const { placements } = packIntoBin(params, halfGrid, { turn: turn ?? true });
  return { size: { width, depth }, placements };
}

/** The sides that the units of a pack need at least: what a locked one reaches, and the length of each other. */
function packSide(params: BinParams): number {
  const { gridUnitMm: x, gridUnitMmY: y = x } = params;
  const units = toArrangeUnits(params.cutouts);
  const cells = units.reduce((sum, unit) => sum + (unitWidth(unit) * unitDepth(unit)) / (x * y), 0);
  const reach = units.map((unit) =>
    unit.locked
      ? Math.max(unit.bounds.maxX / x, unit.bounds.maxY / y)
      : Math.max(unitWidth(unit), unitDepth(unit)) / Math.min(x, y)
  );
  return Math.ceil(Math.max(1, Math.sqrt(cells), ...reach));
}

/** Where one arrange tool moves the pockets, as its control in the workspace header does. */
function placements(
  params: BinParams,
  op: ArrangeOp,
  halfGrid: boolean
): ReadonlyMap<string, Partial<Cutout>> {
  if (op.kind === 'fit')
    return new Map(Object.entries(smallestPacking(params, op.turn, halfGrid).placements));
  const targets = targetsOf(params, op.ids);
  const { innerW, innerD } = cutoutInterior(params);
  switch (op.kind) {
    case 'arrange': {
      const keepOut = isPartialMask(params.cellMask)
        ? maskNotches(params.cellMask, innerW, innerD)
        : [];
      const options = {
        binWidth: innerW,
        binDepth: innerD,
        gap: op.gap ?? PACK_GAP_MM,
        staggered: op.staggered ?? false,
        // The Arrange popover opens with Turn shapes to fit on.
        turn: op.turn ?? true,
        keepOut,
      };
      return new Map(Object.entries(autoArrangeCutouts(targets, options)));
    }
    case 'align':
      return alignSelection(targets, op.mode);
    case 'distribute':
      return new Map(
        Object.entries(
          op.axis === 'horizontal'
            ? distributeHorizontally(targets, innerW)
            : distributeVertically(targets, innerD)
        )
      );
    case 'center':
      return new Map(Object.entries(centerInBin(targets, innerW, innerD, op.axis)));
    case 'flip':
      return op.axis === 'horizontal'
        ? flipSelectionHorizontal(targets)
        : flipSelectionVertical(targets);
  }
}

/**
 * The pockets moved so the lowest one starts at the floor's corner. Grow bin to
 * fit grows only up and right, so a centered row past both walls is measured by
 * its span.
 */
function fromOrigin(cutouts: readonly Cutout[]): readonly Cutout[] {
  // With every copy of a repeat, as Grow bin to fit measures them.
  const bounds = cutouts.map((c) => cutoutPatternBounds(c));
  if (bounds.length === 0) return cutouts;
  const dx = Math.max(0, -Math.min(...bounds.map((b) => b.minX)));
  const dy = Math.max(0, -Math.min(...bounds.map((b) => b.minY)));
  if (dx === 0 && dy === 0) return cutouts;
  return cutouts.map((c) => applyCutoutPreview(c, { x: c.x + dx, y: c.y + dy }));
}

function grownOnStep(design: BinParams, shown: readonly Cutout[], halfGrid: boolean): Size | null {
  const grown = computeGrowToFit(design, shown, halfGrid);
  if (grown === null) return null;
  const { DIMENSION_STEP } = DESIGNER_CONSTRAINTS;
  const onStep = (to: number, from: number): number =>
    to === from ? to : Math.ceil(to / DIMENSION_STEP - 1e-9) * DIMENSION_STEP;
  return {
    width: onStep(grown.width, design.width),
    depth: onStep(grown.depth, design.depth),
  };
}

/** Whether the floor holds the pockets' span, every copy of a repeat with them. */
function spanFits(params: BinParams, cutouts: readonly Cutout[]): boolean {
  const { innerW, innerD } = cutoutInterior(params);
  const bounds = cutouts.map((c) => cutoutPatternBounds(c));
  const span = (lo: (b: Bounds) => number, hi: (b: Bounds) => number): number =>
    Math.max(...bounds.map(hi)) - Math.min(...bounds.map(lo));
  const eps = 1e-6;
  return (
    span(
      (b) => b.minX,
      (b) => b.maxX
    ) <=
      innerW + eps &&
    span(
      (b) => b.minY,
      (b) => b.maxY
    ) <=
      innerD + eps
  );
}

/** One cut copy as the worker places it, by the stored pocket it comes from. */
interface Copy {
  readonly owner: string;
  readonly unit: string;
  readonly cutout: Cutout;
}

/**
 * Every copy that the pockets cut, with no repeat left on it. A group's copies
 * come from expandCutoutGroup, so a member with no repeat of its own takes
 * the group's, as a legacy group is cut.
 */
export function copiesOf(cutouts: readonly Cutout[], captions = false): Copy[] {
  const shown = cutouts.filter((c) => c.hidden !== true && (captions || c.shape !== 'text'));
  const groups = new Map<string, Cutout[]>();
  const copies: Copy[] = [];
  for (const c of shown) {
    if (c.groupId === null) {
      for (const inst of expandCutoutArray(c)) {
        copies.push({ owner: c.id, unit: `#${c.id}`, cutout: { ...inst, array: undefined } });
      }
      continue;
    }
    groups.set(c.groupId, [...(groups.get(c.groupId) ?? []), c]);
  }
  for (const [groupId, members] of groups) {
    for (const copy of expandCutoutGroup(members)) {
      copy.forEach((m, i) =>
        copies.push({ owner: members[i].id, unit: groupId, cutout: { ...m, array: undefined } })
      );
    }
  }
  return copies;
}

const gapBetween = (a: Bounds, b: Bounds): number =>
  Math.max(a.minX - b.maxX, b.minX - a.maxX, a.minY - b.maxY, b.minY - a.maxY);

/** A copy's box as cut, grown by its clearance and its entry edge, on the side of caution. */
function cutBox(c: Cutout): Bounds {
  const b = cutoutPatternBounds(c);
  const pad = clearedProfile(c).clearance + entryChamferWidth(c);
  return { minX: b.minX - pad, minY: b.minY - pad, maxX: b.maxX + pad, maxY: b.maxY + pad };
}

const boxOf = (members: readonly Cutout[]): Bounds =>
  members
    .map((c) => cutBox(c))
    .reduce((a, b) => ({
      minX: Math.min(a.minX, b.minX),
      minY: Math.min(a.minY, b.minY),
      maxX: Math.max(a.maxX, b.maxX),
      maxY: Math.max(a.maxY, b.maxY),
    }));

/**
 * The pocket checks leave out a group that subtracts, intersects or excludes,
 * since its cut is not the shapes as drawn. The box of its copies holds that
 * cut, so a pocket within the plastic floor of the box counts as too close.
 */
function nearBooleanGroups(cutouts: readonly Cutout[]): PlaceIssue[] {
  const ops = new Map(cutouts.map((c) => [c.groupId, c.groupOp ?? DEFAULT_GROUP_OP]));
  const units = new Map<string, Copy[]>();
  for (const copy of copiesOf(cutouts)) {
    units.set(copy.unit, [...(units.get(copy.unit) ?? []), copy]);
  }
  const boolean = (unit: string): boolean =>
    !unit.startsWith('#') && ops.get(unit) !== undefined && ops.get(unit) !== 'union';
  const all = [...units].map(([unit, copies]) => ({
    unit,
    owners: [...new Set(copies.map((c) => c.owner))],
    box: boxOf(copies.map((c) => c.cutout)),
  }));
  const near: PlaceIssue[] = [];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const [a, b] = [all[i], all[j]];
      if (!boolean(a.unit) && !boolean(b.unit)) continue;
      const mm = gapBetween(a.box, b.box);
      if (mm >= MIN_MATERIAL_MM) continue;
      near.push({ kind: 'near', ids: [...a.owners, ...b.owners].sort(), mm: Math.max(0, mm) });
    }
  }
  return near;
}

/**
 * The pocket checks measure no wall on a custom footprint. So there each cut
 * keeps the plastic floor from the floor's edge and from each missing cell.
 */
function nearMaskEdges(design: BinParams): PlaceIssue[] {
  if (!design.cellMask) return [];
  const { innerW, innerD } = cutoutInterior(design);
  const notches = isPartialMask(design.cellMask)
    ? maskNotches(design.cellMask, innerW, innerD)
    : [];
  const issues: PlaceIssue[] = [];
  for (const copy of copiesOf(design.cutouts)) {
    const b = cutBox(copy.cutout);
    const mm = Math.min(
      b.minX,
      b.minY,
      innerW - b.maxX,
      innerD - b.maxY,
      ...notches.map((n) => gapBetween(b, n))
    );
    if (mm < MIN_MATERIAL_MM) issues.push({ kind: 'edge', ids: [copy.owner], mm: Math.max(0, mm) });
  }
  return issues;
}

/** The cutout editor's arrange tools and the checks that their result meets. */
export function arrangeRules(
  update: (params: Settings, id: string, patch: Readonly<Partial<Cutout>>) => Settings,
  halfGridMode: () => boolean
): Omit<ArrangeRules, 'nozzleMm'> {
  return {
    // Each position as updateCutoutsBatch merges it; the clean-up after each one leaves positions alone.
    arrange: (params, op) =>
      [...placements(params as unknown as BinParams, op, halfGridMode())].reduce(
        (design, [id, patch]) => update(design, id, patch),
        params
      ),
    smallestBin: (params, op) => {
      const design = params as unknown as BinParams;
      return isPartialMask(design.cellMask)
        ? null
        : smallestPacking(design, op.turn, halfGridMode()).size;
    },
    packSizes: (params, op, count) => {
      const design = params as unknown as BinParams;
      const halfGrid = halfGridMode();
      // The search tries each smaller floor, which takes seconds for many pockets that none holds.
      const { placements: whole } = packIntoBin(design, halfGrid, { turn: op.turn ?? true });
      return standsIn(design, design, whole)
        ? packings(design, op.turn, halfGrid, count).map(({ size }) => size)
        : [];
    },
    packSide: (params) => packSide(params as unknown as BinParams),
    members: (params, ids) => targetsOf(params as unknown as BinParams, ids),
    units: (params, ids) =>
      toArrangeUnits(targetsOf(params as unknown as BinParams, ids), []).length,
    offFloor: (params) => {
      const design = params as unknown as BinParams;
      const board = binBoard(design);
      // A caption cuts no cavity, but an op moves it, and it must stay on the floor.
      const copies = copiesOf(design.cutouts, true);
      const ids = [
        ...new Set(copies.filter((c) => isCutoutOffBoard(c.cutout, board)).map((c) => c.owner)),
      ];
      const grows = !isPartialMask(design.cellMask);
      if (ids.length === 0 || !grows) return { ids, room: null, grows, fits: false, movable: [] };
      // The copies that the floor check sees, so a hidden one far out sizes nothing.
      const shown = fromOrigin(copies.map((c) => c.cutout));
      const room = grownOnStep(design, shown, halfGridMode());
      // Grow bin to fit gives no size for a span that the floor already holds.
      const fits = room === null && spanFits(design, shown);
      const own = (id: string): Cutout[] =>
        copies.filter((c) => c.owner === id).map((c) => c.cutout);
      return { ids, room, grows, fits, movable: ids.filter((id) => spanFits(design, own(id))) };
    },
    issues: (params) => {
      const design = params as unknown as BinParams;
      const board = binBoard(design);
      const checks = checkPockets(withoutIslands(design.cutouts), design, board)
        .filter((issue) => PLACE_KINDS.has(issue.kind))
        .map((issue) => ({ kind: issue.kind, ids: issue.ids, mm: issue.mm }) as PlaceIssue);
      const overlaps = drawnOverlaps(design.cutouts, board).map(({ ids, copies }): PlaceIssue => ({
        kind: 'overlap',
        ids,
        mm: 0,
        copies,
      }));
      return [
        ...checks,
        ...overlaps,
        ...nearBooleanGroups(design.cutouts),
        ...nearMaskEdges(design),
      ];
    },
  };
}
