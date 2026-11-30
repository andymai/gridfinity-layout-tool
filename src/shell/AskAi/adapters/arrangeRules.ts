import type { ArrangeOp } from '@/agent/contract';
import type { ArrangeRules, PlaceIssue } from '@/agent/reader/cutoutArrange';
import { autoArrangeCutouts } from '@/features/bin-designer/components/panel/CutoutsSection/autoArrange';
import {
  expandSelectionToGroups,
  toArrangeUnits,
} from '@/features/bin-designer/components/panel/CutoutsSection/cutoutGroups';
import { getRotatedBounds } from '@/features/bin-designer/components/panel/CutoutsSection/geometryCore';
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
} from '@/features/bin-designer/components/panel/CutoutsSection/pocketChecks';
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
  const bounds = cutouts.filter((c) => c.hidden !== true).map((c) => getRotatedBounds(c));
  if (bounds.length === 0) return cutouts;
  const dx = Math.max(0, -Math.min(...bounds.map((b) => b.minX)));
  const dy = Math.max(0, -Math.min(...bounds.map((b) => b.minY)));
  if (dx === 0 && dy === 0) return cutouts;
  return cutouts.map((c) => translateCutoutPreview(c, { x: c.x + dx, y: c.y + dy }));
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
      if (ids.length === 0 || !grows) return { ids, room: null, grows };
      const halfGrid = useDesignerStore.getState().ui.halfGridMode;
      return { ids, room: computeGrowToFit(design, fromOrigin(design.cutouts), halfGrid), grows };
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
      return [...checks, ...overlaps];
    },
  };
}
