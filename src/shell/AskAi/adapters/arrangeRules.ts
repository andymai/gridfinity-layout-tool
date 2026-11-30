import type { ArrangeOp } from '@/agent/contract';
import type { ArrangeRules, PlaceIssue } from '@/agent/reader/cutoutArrange';
import { autoArrangeCutouts } from '@/features/bin-designer/components/panel/CutoutsSection/autoArrange';
import { expandSelectionToGroups } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutGroups';
import { alignSelection } from '@/features/bin-designer/components/panel/CutoutsSection/geometryAlign';
import {
  centerInBin,
  distributeHorizontally,
  distributeVertically,
} from '@/features/bin-designer/components/panel/CutoutsSection/geometryAlignment';
import { computeGrowToFit } from '@/features/bin-designer/components/panel/CutoutsSection/growBinToFit';
import {
  binBoard,
  maskNotches,
  offFloorIds,
} from '@/features/bin-designer/components/panel/CutoutsSection/packIntoBin';
import { checkPockets } from '@/features/bin-designer/components/panel/CutoutsSection/pocketChecks';
import { useDesignerStore } from '@/features/bin-designer';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { cutoutInterior } from '@/features/bin-designer/utils/binDimensions';
import { isPartialMask } from '@/shared/utils/cellMask';

type Settings = Record<string, unknown>;

/** Auto-arrange's gap when its control is left as it opens. */
const ARRANGE_GAP_MM = 2;
const PLACE_KINDS: ReadonlySet<string> = new Set(['merge', 'wall', 'thin']);

/** Where one arrange tool moves the pockets, as its control in the workspace header does. */
function placements(
  params: BinParams,
  op: ArrangeOp
): ReadonlyMap<string, Partial<Pick<Cutout, 'x' | 'y' | 'rotation'>>> {
  const all = params.cutouts;
  const chosen = op.ids ? all.filter((c) => op.ids?.includes(c.id) === true) : all;
  // Arrange works on whole groups, so a pocket of a group brings the group.
  const targets = expandSelectionToGroups(all, chosen);
  const { innerW, innerD } = cutoutInterior(params);
  switch (op.kind) {
    case 'arrange': {
      const keepOut = isPartialMask(params.cellMask)
        ? maskNotches(params.cellMask, innerW, innerD)
        : [];
      const options = {
        binWidth: innerW,
        binDepth: innerD,
        gap: op.gap ?? ARRANGE_GAP_MM,
        staggered: op.staggered ?? false,
        turn: op.turn ?? false,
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

/** The cutout editor's arrange tools and the checks that their result meets. */
export function arrangeRules(
  update: (params: Settings, id: string, patch: Readonly<Partial<Cutout>>) => Settings
): ArrangeRules {
  return {
    // One batch, as the header's updateCutoutsBatch writes the positions.
    arrange: (params, op) =>
      [...placements(params as unknown as BinParams, op)].reduce(
        (design, [id, patch]) => update(design, id, patch),
        params
      ),
    offFloor: (params) => {
      const design = params as unknown as BinParams;
      const ids = [...offFloorIds(design)];
      if (ids.length === 0) return { ids, room: null };
      const halfGrid = useDesignerStore.getState().ui.halfGridMode;
      return { ids, room: computeGrowToFit(design, design.cutouts, halfGrid) };
    },
    issues: (params) => {
      const design = params as unknown as BinParams;
      return checkPockets(design.cutouts, design, binBoard(design))
        .filter((issue) => PLACE_KINDS.has(issue.kind))
        .map((issue) => ({ kind: issue.kind, ids: issue.ids, mm: issue.mm }) as PlaceIssue);
    },
  };
}
