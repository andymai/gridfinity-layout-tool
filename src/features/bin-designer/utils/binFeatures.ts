import type { LockedControl } from '@/agent/contract/lockedControls';
import { DETACHABLE_FEET_TARGET } from '@/features/bin-designer/search/controlAvailability';
import type { BinParams } from '@/features/bin-designer/types';
import {
  hasDetachableFeet,
  hasMountingMagnets,
  isScrewStyle,
  isSocketlessBase,
} from '@/features/bin-designer/types/base';
import type { DesignerState } from '@/features/bin-designer/types/designerState';
import type { TFunction } from '@/i18n';
import { getCompartmentCount, getCompartmentReadingOrder } from '@/shared/utils/compartmentGrid';
import { interiorFilletRadiusMm } from '@/shared/utils/interiorFillet';
import { resolvePullTab } from '@/shared/utils/pullTabPlan';
import { resolveWallLabelSlots } from '@/shared/utils/wallLabelSlotPlan';
import type { LockFacts } from './controlLocks';
import { controlLocks, firstDividerLock } from './controlLocks';
import type { BinPart } from './partRegions';
import { binParts, isDivided } from './partRegions';
import { turnOnDividers, turnOnFeature, turnOnLid, turnOnWallCutouts } from './turnOn';

interface Offer {
  readonly add: (store: DesignerState) => void;
  readonly lock: LockedControl;
  /** Why it can't be added, where its control is not locked. */
  readonly refusal?: (params: BinParams, t: TFunction) => string | undefined;
  /** Whether the panel has a place for it. */
  readonly fits?: (params: BinParams) => boolean;
}

interface Entry {
  readonly name: string;
  readonly controlId: string;
  /** Its control in that section, where the section has more than this. */
  readonly target?: string;
  readonly kinds?: readonly BinPart['kind'][];
  /** Without this, it is there when it has a part. */
  readonly isOn?: (params: BinParams, facts: FeatureFacts) => boolean;
  readonly offer?: Offer;
}

export interface FeatureFacts extends LockFacts {
  /** The panel shows the sliding tray, which is a labs feature of its own. */
  readonly hasTraySettings: boolean;
}

const always = (): boolean => true;
const isWritten = (text: string | undefined): boolean => Boolean(text?.trim());
const isOpen = ({ style }: BinParams): boolean => style === 'standard';

/** From the rim down to the feet, then what the bin comes with. */
const ENTRIES: readonly Entry[] = [
  {
    name: 'assembledHeight.stackingLip',
    controlId: 'bd-top-rim',
    kinds: ['lip'],
    isOn: ({ base }) => base.stackingLip,
    offer: { lock: 'base.stackingLip', add: (s) => s.updateBase({ stackingLip: true }) },
  },
  {
    name: 'help.target.binDesigner.walls.title',
    controlId: 'bd-walls',
    kinds: ['wall', 'body'],
    isOn: ({ base }) => base.tile !== true,
  },
  {
    name: 'binDesigner.wallCutouts',
    controlId: 'bd-wall-cutouts',
    kinds: ['wallCutout'],
    isOn: ({ walls }) => walls.enabled,
    offer: { lock: 'walls.enabled', add: turnOnWallCutouts },
  },
  {
    name: 'help.target.binDesigner.wallStyle.title',
    controlId: 'bd-wall-style',
    isOn: ({ wallPattern }) => wallPattern.enabled,
  },
  {
    name: 'help.target.binDesigner.wallTexture.title',
    controlId: 'bd-wall-texture',
    isOn: ({ wallTexture }) => wallTexture !== undefined,
  },
  {
    name: 'help.target.binDesigner.wallText.title',
    controlId: 'bd-wall-text',
    isOn: ({ surfaceText }) => Object.values(surfaceText?.walls ?? {}).some(isWritten),
  },
  {
    name: 'binDesigner.handles',
    controlId: 'bd-handles',
    kinds: ['handle'],
    isOn: ({ handles }) => handles.enabled,
    offer: { lock: 'handles.enabled', add: (s) => s.updateHandles({ enabled: true }) },
  },
  {
    name: 'binDesigner.pullTab.title',
    controlId: 'bd-pull-tab',
    kinds: ['pullTab'],
    isOn: ({ pullTab }) => pullTab?.enabled === true,
    offer: {
      lock: 'pullTab.enabled',
      add: (s) => s.setParam('pullTab', resolvePullTab({ ...s.params.pullTab, enabled: true })),
    },
  },
  {
    name: 'help.target.binDesigner.labelSlots.title',
    controlId: 'bd-label-slots',
    kinds: ['labelSlot'],
    isOn: (params) => resolveWallLabelSlots(params).enabled,
    offer: {
      lock: 'wallLabelSlots.enabled',
      add: (s) => s.updateWallLabelSlots({ enabled: true }),
    },
  },
  {
    name: 'binDesigner.colors.dividers',
    controlId: 'bd-interior',
    kinds: ['divider'],
    isOn: isDivided,
    offer: {
      lock: 'interior.standard',
      refusal: firstDividerLock,
      fits: (params) => isOpen(params) && getCompartmentCount(params.compartments) === 1,
      add: turnOnDividers,
    },
  },
  {
    name: 'binDesigner.bento.dockTitle',
    controlId: 'bd-interior',
    kinds: ['compartment'],
    isOn: isDivided,
  },
  {
    name: 'binDesigner.interior.slotted.title',
    controlId: 'bd-interior',
    isOn: ({ style }) => style === 'slotted',
  },
  { name: 'binDesigner.interiorDimensions', controlId: 'bd-interior', kinds: ['inside'] },
  {
    name: 'binDesigner.cutoutEditor.boardCutouts',
    controlId: 'bd-interior',
    kinds: ['cutout'],
    isOn: ({ style, cutouts }) => style === 'solid' && cutouts.some(({ hidden }) => !hidden),
  },
  {
    name: 'binDesigner.labelTabs',
    controlId: 'bd-label-tabs',
    kinds: ['labelTab'],
    isOn: (params) => params.label.enabled && isOpen(params),
    offer: {
      lock: 'label.enabled',
      fits: isOpen,
      add: (s) => s.updateLabel({ enabled: true }),
    },
  },
  {
    name: 'binDesigner.fingerScoop',
    controlId: 'bd-scoop',
    kinds: ['scoop'],
    isOn: ({ scoop }) => scoop.enabled,
    offer: { lock: 'scoop.enabled', add: (s) => s.updateScoop({ enabled: true }) },
  },
  {
    name: 'help.target.binDesigner.interiorFillet.title',
    controlId: 'bd-interior-fillet',
    isOn: (params) => interiorFilletRadiusMm(params) > 0,
    offer: { lock: 'interiorFilletMm', add: (s) => turnOnFeature(s, 'interiorFillet') },
  },
  {
    name: 'binDesigner.raisedShapes.title',
    controlId: 'bd-interior',
    isOn: ({ raisedShapes }) => Boolean(raisedShapes?.some(({ hidden }) => !hidden)),
  },
  {
    name: 'binDesigner.slideTray.title',
    controlId: 'bd-slide-tray',
    kinds: ['tray'],
    isOn: ({ slide }, { hasTraySettings }) => slide.enabled && hasTraySettings,
  },
  {
    name: 'binDesigner.knifeRest.title',
    controlId: 'bd-knife-rest',
    kinds: ['rest'],
    isOn: ({ knifeRest }) => knifeRest?.enabled === true,
  },
  {
    name: 'help.target.binDesigner.floorPattern.title',
    controlId: 'bd-floor-pattern',
    isOn: ({ floorPattern }) => floorPattern?.enabled === true,
  },
  {
    name: 'help.target.binDesigner.floorTexture.title',
    controlId: 'bd-floor-texture',
    isOn: ({ floorTexture }) => floorTexture !== undefined,
  },
  {
    name: 'help.target.binDesigner.floorText.title',
    controlId: 'bd-floor-text',
    isOn: ({ surfaceText }) =>
      isWritten(surfaceText?.floorText) || surfaceText?.floorTextFromBin === true,
  },
  { name: 'binDesigner.colors.base', controlId: 'bd-base', kinds: ['base'], isOn: always },
  {
    name: 'binDesigner.base.magnetHoles',
    controlId: 'bd-base',
    isOn: ({ base }) => hasMountingMagnets(base),
    offer: { lock: 'base.magnet', add: (s) => turnOnFeature(s, 'base.magnet') },
  },
  {
    name: 'binDesigner.base.screwHoles',
    controlId: 'bd-base',
    isOn: ({ base }) => isScrewStyle(base.style),
  },
  {
    name: 'binDesigner.detachableFeet',
    controlId: 'bd-base',
    target: DETACHABLE_FEET_TARGET,
    kinds: ['feet'],
    isOn: ({ base }) => hasDetachableFeet(base),
    offer: {
      lock: 'base.feet',
      fits: ({ base }) => !isSocketlessBase(base.style),
      add: (s) => turnOnFeature(s, 'base.detachableFeet'),
    },
  },
  {
    name: 'binDesigner.lid.enable',
    controlId: 'bd-lid',
    kinds: ['lid'],
    isOn: ({ lid }) => lid.enabled,
    offer: { lock: 'lid.enabled', add: turnOnLid },
  },
  {
    name: 'binDesigner.lidTexture.title',
    controlId: 'bd-lid-texture',
    isOn: ({ lid }) => lid.enabled && lid.texture !== undefined,
  },
  {
    name: 'help.target.binDesigner.lidText.title',
    controlId: 'bd-lid-text',
    isOn: ({ lid, surfaceText }) => lid.enabled && isWritten(surfaceText?.lidText),
  },
];

/** Compartments and dividers in the order of the numbers that they have in a list. */
function inReadingOrder(parts: readonly BinPart[], params: BinParams): readonly BinPart[] {
  const order = getCompartmentReadingOrder(params.compartments);
  const placeOf = (part: BinPart): number => {
    if (part.kind === 'compartment') return order.indexOf(part.id);
    if (part.kind !== 'divider') return 0;
    const [first, second] = part.between.map((id) => order.indexOf(id)).sort((a, b) => a - b);
    return first * order.length + second;
  };
  return [...parts].sort((a, b) => placeOf(a) - placeOf(b));
}

interface Listed {
  /** Stays the same while the list changes. */
  readonly id: string;
  readonly name: string;
  readonly controlId: string;
  readonly target: string | undefined;
  /** Why the bin can't have it. With one that is on, why it is not built. */
  readonly lock: string | undefined;
}

export interface BinFeature extends Listed {
  /** Its parts in the 3D view. Empty for one that is not built, or that can't be told from what is around it. */
  readonly parts: readonly BinPart[];
}

export interface MissingFeature extends Listed {
  readonly add: (store: DesignerState) => void;
}

/** What a bin has, and what it could have. */
export function binFeatures(
  params: BinParams,
  t: TFunction,
  facts: FeatureFacts
): { readonly on: readonly BinFeature[]; readonly off: readonly MissingFeature[] } {
  const parts = inReadingOrder(binParts(params), params);
  const locks = new Map(controlLocks(params, t, facts).map((lock) => [lock.control, lock.reason]));
  const on: BinFeature[] = [];
  const off: MissingFeature[] = [];
  for (const { name, controlId, target, kinds, isOn, offer } of ENTRIES) {
    const lock = offer && locks.get(offer.lock);
    const own = lock ? [] : parts.filter(({ kind }) => kinds?.includes(kind));
    const listed = { id: name, name: t(name), controlId, target, lock };
    if (isOn ? isOn(params, facts) : own.length > 0) on.push({ ...listed, parts: own });
    else if (offer && (offer.fits?.(params) ?? true)) {
      off.push({ ...listed, lock: lock ?? offer.refusal?.(params, t), add: offer.add });
    }
  }
  return { on, off };
}
