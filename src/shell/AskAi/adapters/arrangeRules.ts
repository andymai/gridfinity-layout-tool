import type { ArrangeOp } from '@/agent/contract';
import type { ArrangeRules, PlaceIssue } from '@/agent/reader/cutoutArrange';
import { autoArrangeCutouts } from '@/features/bin-designer/components/panel/CutoutsSection/autoArrange';
import {
  cutoutPatternBounds,
  expandSelectionToGroups,
  toArrangeUnits,
} from '@/features/bin-designer/components/panel/CutoutsSection/cutoutGroups';
import type { Bounds } from '@/features/bin-designer/components/panel/CutoutsSection/geometryCore';
import { translateCutoutPreview } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutHelpers';
import { alignSelection } from '@/features/bin-designer/components/panel/CutoutsSection/geometryAlign';
import {
  centerInBin,
  distributeHorizontally,
  distributeVertically,
} from '@/features/bin-designer/components/panel/CutoutsSection/geometryAlignment';
import { computeGrowToFit } from '@/features/bin-designer/components/panel/CutoutsSection/growBinToFit';
import {
  PACK_GAP_MM,
  binBoard,
  maskNotches,
  offFloorIds,
} from '@/features/bin-designer/components/panel/CutoutsSection/packIntoBin';
import {
  checkPockets,
  drawnOverlaps,
  MIN_MATERIAL_MM,
} from '@/features/bin-designer/components/panel/CutoutsSection/pocketChecks';
import { DEFAULT_GROUP_OP } from '@/features/bin-designer/types';
import { useDesignerStore } from '@/features/bin-designer';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { cutoutInterior } from '@/features/bin-designer/utils/binDimensions';
import { isPartialMask } from '@/shared/utils/cellMask';

type Settings = Record<string, unknown>;

const PLACE_KINDS: ReadonlySet<string> = new Set(['merge', 'wall', 'thin']);

/** Where one arrange tool moves the pockets, as its control in the workspace header does. */
/** The pockets that the ids name, with the rest of each group, as the header selects them. */
function targetsOf(params: BinParams, ids: readonly string[] | undefined): readonly Cutout[] {
  const all = params.cutouts;
  const chosen = ids ? all.filter((c) => ids.includes(c.id)) : all;
  return expandSelectionToGroups(all, chosen);
}

function placements(
  params: BinParams,
  op: ArrangeOp
): ReadonlyMap<string, Partial<Pick<Cutout, 'x' | 'y' | 'rotation'>>> {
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
  return cutouts.map((c) => translateCutoutPreview(c, { x: c.x + dx, y: c.y + dy }));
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

const gapBetween = (a: Bounds, b: Bounds): number =>
  Math.max(a.minX - b.maxX, b.minX - a.maxX, a.minY - b.maxY, b.minY - a.maxY);

const boxOf = (members: readonly Cutout[]): Bounds =>
  members
    .map((c) => cutoutPatternBounds(c))
    .reduce((a, b) => ({
      minX: Math.min(a.minX, b.minX),
      minY: Math.min(a.minY, b.minY),
      maxX: Math.max(a.maxX, b.maxX),
      maxY: Math.max(a.maxY, b.maxY),
    }));

/**
 * The pocket checks leave out a group that subtracts, intersects or excludes,
 * since its cut is not the shapes as drawn. Its box holds that cut, so a
 * pocket within the plastic floor of the box counts as too close.
 */
function nearBooleanGroups(cutouts: readonly Cutout[]): PlaceIssue[] {
  const shown = cutouts.filter((c) => c.hidden !== true && c.shape !== 'text');
  const units = new Map<string, Cutout[]>();
  for (const c of shown) {
    const unit = c.groupId ?? `#${c.id}`;
    units.set(unit, [...(units.get(unit) ?? []), c]);
  }
  const boolean = (members: readonly Cutout[]): boolean =>
    members[0].groupId !== null && (members[0].groupOp ?? DEFAULT_GROUP_OP) !== 'union';
  const all = [...units.values()].map((members) => ({ members, box: boxOf(members) }));
  const near: PlaceIssue[] = [];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const [a, b] = [all[i], all[j]];
      if (!boolean(a.members) && !boolean(b.members)) continue;
      const mm = gapBetween(a.box, b.box);
      if (mm >= MIN_MATERIAL_MM) continue;
      const ids = [...a.members, ...b.members].map((c) => c.id).sort();
      near.push({ kind: 'near', ids, mm: Math.max(0, mm) });
    }
  }
  return near;
}

/** The cutout editor's arrange tools and the checks that their result meets. */
export function arrangeRules(
  update: (params: Settings, id: string, patch: Readonly<Partial<Cutout>>) => Settings
): ArrangeRules {
  return {
    // Each position as updateCutoutsBatch merges it; the clean-up after each one leaves positions alone.
    arrange: (params, op) =>
      [...placements(params as unknown as BinParams, op)].reduce(
        (design, [id, patch]) => update(design, id, patch),
        params
      ),
    units: (params, ids) =>
      toArrangeUnits(targetsOf(params as unknown as BinParams, ids), []).length,
    offFloor: (params) => {
      const design = params as unknown as BinParams;
      const ids = [...offFloorIds(design)];
      const grows = !isPartialMask(design.cellMask);
      if (ids.length === 0 || !grows) return { ids, room: null, grows, fits: false };
      const halfGrid = useDesignerStore.getState().ui.halfGridMode;
      // The pockets that the floor check sees, so a hidden one far out sizes nothing.
      const shown = fromOrigin(design.cutouts.filter((c) => c.hidden !== true));
      const room = computeGrowToFit(design, shown, halfGrid);
      // Grow bin to fit gives no size for a span that the floor already holds.
      const fits = room === null && spanFits(design, shown);
      return { ids, room, grows, fits };
    },
    issues: (params) => {
      const design = params as unknown as BinParams;
      const board = binBoard(design);
      const checks = checkPockets(design.cutouts, design, board)
        .filter((issue) => PLACE_KINDS.has(issue.kind))
        .map((issue) => ({ kind: issue.kind, ids: issue.ids, mm: issue.mm }) as PlaceIssue);
      const overlaps = drawnOverlaps(design.cutouts, board).map((ids): PlaceIssue => ({
        kind: 'merge',
        ids,
        mm: 0,
      }));
      return [...checks, ...overlaps, ...nearBooleanGroups(design.cutouts)];
    },
  };
}
