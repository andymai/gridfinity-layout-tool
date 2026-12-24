/** What a selected part of the bin leads to: its settings, and what takes it away. */

import { EXACT_SIZES_TARGET } from '@/features/bin-designer/search/controlAvailability';
import type { DesignerState } from '@/features/bin-designer/types/designerState';
import type { BinParams, CompartmentConfig } from '@/shared/types/bin';
import {
  compartmentsAreAdjacent,
  isRectangularCompartment,
  isRectangularSelection,
} from '@/shared/utils/compartmentGrid';
import { pullTabCenterDivider } from '@/shared/utils/pullTabCenterPlan';
import { SLOT_FIELDS } from '@/shared/utils/compartmentRemap';
import { resolvePullTabWalls } from '@/shared/utils/pullTabPlan';
import { mergeCells } from './compartments';
import type { BinPart } from './partRegions';

export interface PartControl {
  /** Its section in the panel, by `data-help-target`. */
  readonly controlId: string;
  /** The control in that section that holds its size. */
  readonly target?: string;
}

const CONTROLS: Readonly<Record<BinPart['kind'], PartControl>> = {
  labelTab: { controlId: 'bd-label-tabs' },
  labelSlot: { controlId: 'bd-label-slots' },
  scoop: { controlId: 'bd-scoop' },
  pullTab: { controlId: 'bd-pull-tab' },
  handle: { controlId: 'bd-handles' },
  wallCutout: { controlId: 'bd-wall-cutouts' },
  cutout: { controlId: 'bd-interior' },
  lip: { controlId: 'bd-top-rim' },
  base: { controlId: 'bd-base' },
  body: { controlId: 'bd-walls' },
  wall: { controlId: 'bd-walls' },
  inside: { controlId: 'bd-interior' },
  divider: { controlId: 'bd-interior', target: EXACT_SIZES_TARGET },
  compartment: { controlId: 'bd-interior', target: EXACT_SIZES_TARGET },
};

export const partControl = (part: BinPart): PartControl => CONTROLS[part.kind];

type Removal = (store: DesignerState) => void;

/**
 * Whether the merge would change a wall that was moved off the grid. The higher
 * id goes, and its moved walls with it. A moved wall of the lower id grows along
 * any neighbor that the two have in common.
 */
function changesMovedWall(config: CompartmentConfig, between: readonly [number, number]): boolean {
  const gone = Math.max(...between);
  return (config.dividerOverrides ?? []).some(({ compartmentA, compartmentB }) => {
    const ids = [compartmentA, compartmentB];
    const others = ids.filter((id) => !between.includes(id));
    if (others.length !== 1) return false;
    return ids.includes(gone) || compartmentsAreAdjacent(config, gone, others[0]);
  });
}

/** A label can take over an empty neighbor. A floor or a color would spread to it. */
const LABEL_FIELDS: ReadonlySet<string> = new Set([
  'compartmentTexts',
  'labelPlateWidths',
  'labelIcons',
]);

/** Whether two compartments become one with all that was set for either. The lower id stays. */
function mergesWhole(config: CompartmentConfig, between: readonly [number, number]): boolean {
  return SLOT_FIELDS.every((field) => {
    const kept = config[field]?.[Math.min(...between)] || null;
    const gone = config[field]?.[Math.max(...between)] || null;
    return gone === kept || (gone === null && LABEL_FIELDS.has(field));
  });
}

/** A center pull tab stands on the first divider that runs from wall to wall. */
function movesPullTab({ pullTab, compartments }: BinParams, merged: CompartmentConfig): boolean {
  if (!pullTab?.enabled || !resolvePullTabWalls(pullTab).includes('center')) return false;
  const [before, after] = [compartments, merged].map((config) =>
    pullTabCenterDivider({ pullTab, compartments: config })
  );
  return before?.axis !== after?.axis || before?.at !== after?.at;
}

/** The cells that become one compartment without the divider, when that changes nothing else. */
function mergedCells(
  params: BinParams,
  between: readonly [number, number]
): readonly number[] | null {
  const { compartments } = params;
  if (!between.every((id) => isRectangularCompartment(compartments, id))) return null;
  if (changesMovedWall(compartments, between) || !mergesWhole(compartments, between)) return null;
  const cells = compartments.cells.flatMap((id, i) => (between.includes(id) ? [i] : []));
  if (!isRectangularSelection(compartments.cols, cells)) return null;
  const merged = mergeCells(compartments, cells);
  return merged && !movesPullTab(params, merged) ? cells : null;
}

/** Takes away what is lit up and nothing else, or null for a part that can't go like that. */
export function partRemoval(part: BinPart, params: BinParams): Removal | null {
  switch (part.kind) {
    case 'labelTab':
      return (store) => store.updateLabel({ enabled: false });
    case 'labelSlot':
      return (store) => store.updateWallLabelSlots({ enabled: false });
    case 'scoop':
      return (store) => store.updateScoop({ enabled: false });
    case 'handle':
      return (store) => store.updateHandles({ enabled: false });
    case 'wallCutout':
      return (store) => store.updateWalls({ enabled: false });
    case 'lip':
      return (store) => store.updateBase({ stackingLip: false });
    case 'pullTab': {
      const { pullTab } = params;
      return pullTab ? (store) => store.setParam('pullTab', { ...pullTab, enabled: false }) : null;
    }
    case 'divider': {
      const cells = mergedCells(params, part.between);
      return cells && ((store) => store.mergeCells(cells));
    }
    default:
      return null;
  }
}
