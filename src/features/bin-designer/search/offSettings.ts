import type { LockedControl } from '@/agent/contract/lockedControls';
import type { BinParams } from '@/features/bin-designer/types';
import { hasMountingMagnets } from '@/features/bin-designer/types/base';
import { controlLocks, type LockFacts } from '@/features/bin-designer/utils/controlLocks';
import type { TFunction } from '@/i18n';
import { bodyOverhangEnabled } from '@/shared/utils/bodyShape';
import { isFractional } from '@/core/constants';
import type { OffSetting } from '@/shared/help/shownOffSettings';
import type { ControlAvailabilityContext } from './controlAvailability';
import { DESIGNER_OPTION_RECORDS } from './designerControlRegistry';

/** The lock of each entry in the designer's search lists. */
const LOCK_OF: Readonly<Partial<Record<string, LockedControl>>> = {
  'bd-top-rim': 'base.stackingLip',
  'bd-lid': 'lid.enabled',
  'bd-wall-style': 'wallPattern.enabled',
  'bd-wall-texture': 'wallTexture',
  'bd-floor-pattern': 'floorPattern.enabled',
  'bd-floor-texture': 'floorTexture',
  'bd-label-tabs': 'label.enabled',
  'bd-label-slots': 'wallLabelSlots.enabled',
  'bd-interior-fillet': 'interiorFilletMm',
  'bd-scoop': 'scoop.enabled',
  'bd-knife-rest': 'knifeRest.enabled',
  'bd-slide-tray': 'slide.enabled',
  'bd-wall-cutouts': 'walls.enabled',
  'bd-handles': 'handles.enabled',
  'bd-pull-tab': 'pullTab.enabled',
  'bd-slant': 'slant',
  'bd-low-front': 'lowFront',
  'bd-wall-text': 'surfaceText.walls',
  'bd-lid-text': 'surfaceText.lidText',
  'opt-lid-texture': 'lid.texture',
  'bd-floor-text': 'surfaceText.floorText',
  'opt-lightweight': 'base.lightweight',
  'opt-stacking-lip': 'base.stackingLip',
  'opt-lip-notches': 'base.lipNotches',
  'opt-magnets': 'base.magnet',
  'opt-screws': 'base.screw',
  'opt-detachable-feet': 'base.feet',
  'opt-half-sockets': 'base.halfSockets',
  'opt-foot-lattice': 'base.footLatticeX',
  'opt-drainage-holes': 'floorPattern.enabled',
  'opt-open-side': 'walls.openSide',
  'opt-custom-shape': 'cellMask',
  'opt-taper': 'overhang.taper',
  'opt-interior-grid': 'interior.standard',
  'opt-interior-bento': 'interior.bento',
  'opt-interior-slotted': 'interior.slotted',
  'opt-interior-solid': 'interior.solid',
  'opt-split-connectors': 'splitConnectors.enabled',
};

interface ParentSwitch {
  readonly id: string;
  readonly labelKey: string;
  readonly isOn: (params: BinParams, halfGridMode: boolean) => boolean;
}

const NEEDS_GRID: ReadonlySet<string> = new Set([
  'bd-label-tabs',
  'opt-exact-sizes',
  'opt-label-support',
  'opt-label-mode',
  'opt-label-edges',
]);
const NEEDS_LID: ReadonlySet<string> = new Set([
  'bd-lid-grip',
  'bd-lid-text',
  'opt-lid-attachment',
  'opt-lid-grip',
  'opt-lid-top-surface',
  'opt-lid-texture',
  'opt-lid-extra-height',
]);
const NEEDS_TEXT: ReadonlySet<string> = new Set(['bd-type', 'opt-font', 'opt-text-mode']);
const NEEDS_CUTOUTS: ReadonlySet<string> = new Set(['opt-scan-tool', 'opt-tool-set']);
/** The settings of one cutout: a bin with another interior has none. */
const NEEDS_SOLID: ReadonlySet<string> = new Set(['place/center-in-bin', 'place/cut-depth']);
const NEEDS_SPLIT: ReadonlySet<string> = new Set([
  'opt-split-to-fit-bed',
  'opt-split-connectors',
  'opt-wall-connectors',
]);

const LABEL_TABS: ParentSwitch = {
  id: 'bd-label-tabs',
  labelKey: 'help.target.binDesigner.labelTabs.title',
  isOn: ({ label }) => label.enabled,
};
/** The switch in the same section that has to be on before a control shows. */
const PARENT_SWITCH: Readonly<Partial<Record<string, ParentSwitch>>> = {
  'opt-label-support': LABEL_TABS,
  'opt-label-mode': LABEL_TABS,
  'opt-label-edges': LABEL_TABS,
  'opt-corner-holes': {
    id: 'opt-magnets',
    labelKey: 'binDesigner.base.magnetHoles',
    isOn: ({ base }) => hasMountingMagnets(base),
  },
  'opt-open-side': {
    id: 'bd-wall-cutouts',
    labelKey: 'help.target.binDesigner.wallCutouts.title',
    isOn: ({ walls }) => walls.enabled,
  },
  'opt-taper': {
    id: 'bd-overhang',
    labelKey: 'binDesigner.overhang.title',
    isOn: bodyOverhangEnabled,
  },
  'opt-fractional-edge': {
    id: 'opt-half-grid',
    labelKey: 'binDesigner.halfBinMode',
    isOn: ({ width, depth }, halfGridMode) =>
      halfGridMode || isFractional(width) || isFractional(depth),
  },
};

/** The section of a parent switch, and its row in there. */
function placeOfSwitch(id: string): Pick<OffSetting, 'at' | 'mark'> {
  const option = DESIGNER_OPTION_RECORDS.find((record) => record.id === id);
  return option ? { at: option.section, mark: option.target } : { at: id };
}

/** Tells, for an entry of the search lists, why it is off, and where to go when it does not show. */
export function offSettings(
  params: BinParams,
  ctx: ControlAvailabilityContext,
  facts: LockFacts & { readonly halfGridMode: boolean },
  t: TFunction
): (id: string) => OffSetting | null {
  const locks = new Map(controlLocks(params, t, facts).map((lock) => [lock.control, lock.reason]));
  const reasonOf = (id: string): string | undefined => {
    const lock = LOCK_OF[id];
    return lock && locks.get(lock);
  };
  const turnOn = (labelKey: string): string => t('help.off.turnOnFirst', { name: t(labelKey) });
  const setInterior = (nameKey: string): string => t('help.off.setInterior', { name: t(nameKey) });

  return (id) => {
    if (NEEDS_GRID.has(id) && ctx.style !== 'standard') {
      return { reason: setInterior('binDesigner.interior.standard.title'), at: 'bd-interior' };
    }
    if (NEEDS_SOLID.has(id) && ctx.style !== 'solid') {
      const reason =
        reasonOf('opt-interior-solid') ?? setInterior('binDesigner.interior.solid.title');
      return { reason, at: 'bd-interior' };
    }
    if (NEEDS_LID.has(id) && !ctx.lidEnabled) {
      return { reason: reasonOf('bd-lid') ?? turnOn('binDesigner.lid.enable'), at: 'bd-lid' };
    }
    if (NEEDS_TEXT.has(id) && !ctx.hasText) {
      return { reason: t('help.off.addText'), at: 'bd-wall-text' };
    }
    if (NEEDS_SPLIT.has(id) && !ctx.splitOptionsShown) {
      return { reason: t('help.off.onePiece'), at: 'bd-print-fit' };
    }
    const reason = reasonOf(id);
    if (reason !== undefined) return { reason };
    if (NEEDS_CUTOUTS.has(id) && !ctx.scanAvailable) {
      const why = reasonOf('opt-interior-solid') ?? locks.get('cutouts');
      return why === undefined ? null : { reason: why, at: 'bd-interior' };
    }
    const parent = PARENT_SWITCH[id];
    if (parent && !parent.isOn(params, facts.halfGridMode)) {
      return {
        reason: reasonOf(parent.id) ?? turnOn(parent.labelKey),
        ...placeOfSwitch(parent.id),
      };
    }
    return null;
  };
}
