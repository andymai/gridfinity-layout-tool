import type { StoredBaseplateParams } from '@/core/types';
import type { TFunction } from '@/i18n';
import type { PlatePart } from '../../utils/plateParts';
import { DEFAULT_STACK_PRINT, mountMagnetsWith, screwHolesWith } from '../../utils/plateSwitches';
import { wantsOuterSlots } from '@/features/baseplate/utils/plateWarnings';
import { PLATE_CONTROL, sizeControl } from '../BaseplatePanel/plateControls';

export interface PlateFacts {
  readonly isSplit: boolean;
  readonly shaped: boolean;
  /** The plates print in a stack, which takes no holes and no floor. */
  readonly stacking: boolean;
}

interface Entry {
  readonly name: string;
  readonly controlId: string | ((params: StoredBaseplateParams) => string);
  /** It is there when it has a part. */
  readonly kind?: PlatePart['kind'];
  readonly isOn?: (params: StoredBaseplateParams, facts: PlateFacts) => boolean;
  readonly add?: (params: StoredBaseplateParams) => Partial<StoredBaseplateParams>;
  /** Whether the panel has a place for it. */
  readonly fits?: (facts: PlateFacts, params: StoredBaseplateParams) => boolean;
}

const lies = ({ stacking }: PlateFacts): boolean => !stacking;

/** In the order of the panel. */
const ENTRIES: readonly Entry[] = [
  { name: 'baseplate.part.grid', controlId: sizeControl, kind: 'grid' },
  { name: 'previewBar.pieces', controlId: PLATE_CONTROL.pieces, kind: 'piece' },
  { name: 'baseplate.padding', controlId: PLATE_CONTROL.padding, kind: 'padding' },
  {
    name: 'baseplate.connectors.label',
    controlId: PLATE_CONTROL.connectors,
    isOn: ({ connectorNubs, connectorStyle }, { stacking }) =>
      connectorNubs === true && !(stacking && connectorStyle === 'snapClip'),
    // The default style, which fits any seam and a stack.
    add: () => ({ connectorNubs: true, connectorStyle: undefined }),
    fits: ({ isSplit, shaped, stacking }, params) =>
      isSplit || (!shaped && wantsOuterSlots(params, stacking)),
  },
  {
    name: 'baseplate.ecoPlate',
    controlId: PLATE_CONTROL.eco,
    isOn: ({ ecoPlate }) => ecoPlate === true,
    add: () => ({ ecoPlate: true }),
    fits: ({ stacking }, { stackPrint }) => !stacking || stackPrint?.mixedSizes === true,
  },
  {
    name: 'baseplate.magnetHoles',
    controlId: PLATE_CONTROL.magnets,
    isOn: ({ magnetHoles }) => magnetHoles,
    add: () => ({ magnetHoles: true }),
    fits: lies,
  },
  {
    name: 'baseplate.solidFloor',
    controlId: PLATE_CONTROL.floor,
    isOn: ({ solidFloor }) => solidFloor === true,
    add: () => ({ solidFloor: true }),
    fits: lies,
  },
  {
    name: 'baseplate.screwHoles.label',
    controlId: PLATE_CONTROL.screws,
    isOn: ({ screwHoles }) => screwHoles?.enabled === true,
    add: ({ screwHoles }) => ({ screwHoles: screwHolesWith(screwHoles, { enabled: true }) }),
    fits: lies,
  },
  {
    name: 'baseplate.mountMagnets.label',
    controlId: PLATE_CONTROL.mountMagnets,
    isOn: ({ mountMagnets }) => mountMagnets?.enabled === true,
    add: ({ mountMagnets }) => ({
      mountMagnets: mountMagnetsWith(mountMagnets, { enabled: true }),
    }),
    fits: lies,
  },
  {
    name: 'baseplate.stackPrint.enable',
    controlId: PLATE_CONTROL.stack,
    isOn: ({ stackPrint }) => stackPrint?.enabled === true,
    add: () => ({ stackPrint: DEFAULT_STACK_PRINT }),
  },
];

interface Listed {
  /** Stays the same while the list changes. */
  readonly id: string;
  readonly name: string;
  readonly controlId: string;
}

export interface PlateFeature extends Listed {
  /** Its parts in the 3D view. Empty for one that can't be told from what is around it. */
  readonly parts: readonly PlatePart[];
}

export interface MissingPlateFeature extends Listed {
  /** What to change in the settings to have it. */
  readonly patch: Partial<StoredBaseplateParams>;
}

export function plateFeatures(
  params: StoredBaseplateParams,
  parts: readonly PlatePart[],
  t: TFunction,
  facts: PlateFacts
): { readonly on: readonly PlateFeature[]; readonly off: readonly MissingPlateFeature[] } {
  const on: PlateFeature[] = [];
  const off: MissingPlateFeature[] = [];
  for (const { name, controlId, kind, isOn, add, fits } of ENTRIES) {
    if (fits?.(facts, params) === false) continue;
    const own = parts.filter((part) => part.kind === kind);
    const listed = {
      id: name,
      name: t(name),
      controlId: typeof controlId === 'string' ? controlId : controlId(params),
    };
    if (isOn ? isOn(params, facts) : own.length > 0) on.push({ ...listed, parts: own });
    else if (add) off.push({ ...listed, patch: add(params) });
  }
  return { on, off };
}
