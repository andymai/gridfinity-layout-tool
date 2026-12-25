import {
  DETACHABLE_FEET_TARGET,
  EXACT_SIZES_TARGET,
  cutoutTarget,
  exactSizeTarget,
  wallCutoutTarget,
} from '@/features/bin-designer/search/controlAvailability';
import { DISABLED_WALL_CUTOUT } from '@/features/bin-designer/constants/defaults';
import type { DesignerState } from '@/features/bin-designer/types/designerState';
import type { BinParams, CompartmentConfig, WallSide } from '@/shared/types/bin';
import {
  compartmentsAreAdjacent,
  isRectangularCompartment,
  isRectangularSelection,
} from '@/shared/utils/compartmentGrid';
import { pullTabCenterDivider } from '@/shared/utils/pullTabCenterPlan';
import { SLOT_FIELDS } from '@/shared/utils/compartmentRemap';
import { resolvePullTabWalls } from '@/shared/utils/pullTabPlan';
import { compartmentSizeBlocker, compartmentSizeTable } from './compartmentSizePlan';
import { mergeCells } from './compartments';
import type { BinPart } from './partRegions';
import { SIDES } from './partGround';
import { binParts } from './partRegions';
import { turnOffFeet } from './turnOn';

export interface PartControl {
  /** Its section in the panel, by `data-help-target`. */
  readonly controlId: string;
  /** The control in that section that holds its size. */
  readonly target: string | undefined;
}

const CONTROLS: Readonly<Record<BinPart['kind'], string>> = {
  labelTab: 'bd-label-tabs',
  labelSlot: 'bd-label-slots',
  scoop: 'bd-scoop',
  pullTab: 'bd-pull-tab',
  handle: 'bd-handles',
  wallCutout: 'bd-wall-cutouts',
  cutout: 'bd-interior',
  lip: 'bd-top-rim',
  base: 'bd-base',
  body: 'bd-walls',
  wall: 'bd-walls',
  inside: 'bd-interior',
  divider: 'bd-interior',
  compartment: 'bd-interior',
  lid: 'bd-lid',
  feet: 'bd-base',
  tray: 'bd-slide-tray',
  rest: 'bd-knife-rest',
};

/** The size that moves the divider or the walls of the compartment. Without a list, the note that says why. */
function sizeTarget(part: BinPart, params: BinParams): string | undefined {
  if (part.kind !== 'divider' && part.kind !== 'compartment') return undefined;
  const table = compartmentSizeBlocker(params) ? null : compartmentSizeTable(params);
  if (!table) return EXACT_SIZES_TARGET;
  const count = table.columns.length;
  const placeOf = (id: number): { readonly column: number; readonly row: number } => {
    const at = table.ids.indexOf(id);
    return { column: at % count, row: Math.floor(at / count) };
  };
  if (part.kind === 'compartment') {
    const { column, row } = placeOf(part.id);
    return count > 1 ? exactSizeTarget('columns', column) : exactSizeTarget('rows', row);
  }
  const [before, after] = part.between.map(placeOf);
  return before.row === after.row
    ? exactSizeTarget('columns', before.column)
    : exactSizeTarget('rows', before.row);
}

export interface PanelView {
  /** The user's setting that one size goes for the cutouts of all walls. */
  readonly wallCutoutsLinked: boolean;
  /** Without room for the cutout editor, the panel lists the cutouts. */
  readonly listsCutouts: boolean;
}

export function partControl(part: BinPart, params: BinParams, view: PanelView): PartControl {
  const controlId = CONTROLS[part.kind];
  switch (part.kind) {
    case 'wallCutout': {
      const own = view.wallCutoutsLinked ? 'linked' : part.side;
      return { controlId, target: own ? wallCutoutTarget(own) : undefined };
    }
    case 'cutout':
      return { controlId, target: view.listsCutouts ? cutoutTarget(part.ids[0]) : undefined };
    case 'feet':
      return { controlId, target: DETACHABLE_FEET_TARGET };
    default:
      return { controlId, target: sizeTarget(part, params) };
  }
}

/** The compartments of a column or a row in the list of exact sizes. */
function compartmentsOfSize(
  target: string,
  parts: readonly BinPart[],
  params: BinParams
): readonly BinPart[] {
  const table = compartmentSizeBlocker(params) ? null : compartmentSizeTable(params);
  if (!table) return [];
  const count = table.columns.length;
  const sized = table.ids.filter((_, at) =>
    [
      exactSizeTarget('columns', at % count),
      exactSizeTarget('rows', Math.floor(at / count)),
    ].includes(target)
  );
  return parts.filter((part) => part.kind === 'compartment' && sized.includes(part.id));
}

const WALL_CUTOUT_TARGETS: ReadonlySet<string> = new Set(
  ([...SIDES, 'interior', 'linked'] as const).map(wallCutoutTarget)
);

/** The parts that a section or a control of the panel is for. Null for one that has no say on that. */
function partsOfSetting(
  target: string,
  parts: readonly BinPart[],
  params: BinParams
): readonly BinPart[] | null {
  if (WALL_CUTOUT_TARGETS.has(target)) {
    return parts.filter(
      (part) =>
        part.kind === 'wallCutout' &&
        // On a custom shape, one part has the cutouts of all walls.
        (part.side === null ||
          target === wallCutoutTarget('linked') ||
          target === wallCutoutTarget(part.side))
    );
  }
  if (target === DETACHABLE_FEET_TARGET) return parts.filter(({ kind }) => kind === 'feet');
  const sized = compartmentsOfSize(target, parts, params);
  if (sized.length > 0) return sized;
  // A hidden cutout is in the list and not on the bin.
  if (target.startsWith(cutoutTarget(''))) {
    return parts.filter(
      (part) => part.kind === 'cutout' && part.ids.some((id) => cutoutTarget(id) === target)
    );
  }
  const made = parts.filter(({ kind }) => CONTROLS[kind] === target);
  if (made.length === 0) return null;
  // Compartments are what the dividers leave, and with cutouts the inside is the rest of the block.
  const solid = made.filter(({ kind }) => kind !== 'compartment' && kind !== 'inside');
  return solid.length > 0 ? solid : made;
}

const NO_PARTS: readonly BinPart[] = [];

/**
 * What to light up for a place in the panel, given from the control out to its
 * section. `cellId` is the compartment under the mouse, in the grid of the panel
 * or in the 3D view.
 */
export function partsOfSettings(
  path: readonly string[],
  parts: readonly BinPart[],
  params: BinParams,
  cellId: number | null = null
): readonly BinPart[] {
  if (cellId !== null && path.includes(CONTROLS.compartment)) {
    // With all of them merged into one, the bin has no compartments, only its inside.
    return parts.filter((part) =>
      part.kind === 'compartment' ? part.id === cellId : part.kind === 'inside'
    );
  }
  for (const target of path) {
    const own = partsOfSetting(target, parts, params);
    if (own) return own;
  }
  return NO_PARTS;
}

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

/** The dividers are cut along the openings of the walls, so their cuts go with the last of those. */
const otherWallOpens = (params: BinParams, side: WallSide): boolean =>
  binParts(params).some(
    (part) => part.kind === 'wallCutout' && part.side !== side && part.side !== 'interior'
  );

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
    case 'wallCutout': {
      const { side } = part;
      return side && otherWallOpens(params, side)
        ? (store) => store.updateWallSide(side, DISABLED_WALL_CUTOUT)
        : (store) => store.updateWalls({ enabled: false });
    }
    case 'cutout': {
      const { ids } = part;
      const locked = params.cutouts.some((cutout) => cutout.locked && ids.includes(cutout.id));
      return locked ? null : (store) => store.removeCutoutsBatch(ids);
    }
    case 'lip':
      return (store) => store.updateBase({ stackingLip: false });
    case 'pullTab': {
      const { pullTab } = params;
      return pullTab ? (store) => store.setParam('pullTab', { ...pullTab, enabled: false }) : null;
    }
    case 'lid':
      return (store) => store.updateLid({ enabled: false });
    case 'feet':
      return turnOffFeet;
    case 'tray':
      return (store) => store.updateSlide({ enabled: false });
    case 'rest': {
      const { knifeRest } = params;
      return knifeRest
        ? (store) => store.setParam('knifeRest', { ...knifeRest, enabled: false })
        : null;
    }
    case 'divider': {
      const cells = mergedCells(params, part.between);
      return cells && ((store) => store.mergeCells(cells));
    }
    default:
      return null;
  }
}
