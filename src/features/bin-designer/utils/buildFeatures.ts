import { FEATURE_MANIFESTS } from '@/shared/constraints';
import { withStoreSyncs } from '@/shared/utils/derivedParams';
import { resolveOverhang, hasOverhang } from '@/shared/utils/overhang';
import { interiorFilletRadiusMm } from '@/shared/utils/interiorFillet';
import { resolveFloorTexture } from '@/shared/utils/textureShape';
import { resolveLidTexture } from '@/shared/utils/lidTexturePlan';
import { resolveLowFront } from '@/shared/utils/lowFrontPlan';
import { resolveSlant } from '@/shared/utils/slantPlan';
import { resolveWallTexture } from '@/shared/utils/wallTexturePlan';
import { isDefaultWallLabelSlots } from '@/shared/utils/wallLabelSlotPlan';
import type { BinParams } from '../types';
import { hasDetachableFeet } from '../types/base';
import { paramsAfterSet } from './paramWrite';
import { withTextFootprint } from '@/shared/utils/cutoutLabel';
import { mergeCutoutUpdate } from '../store/slices/cutoutSliceHelpers';

interface FeatureSwitch {
  readonly on: (params: BinParams) => boolean;
  readonly off: (params: BinParams) => Partial<BinParams>;
  /** The panel's own name for the feature. */
  readonly labelKey: string;
}

const FEATURES = {
  // Before the lid: to turn that off drops the texture too, and the search keeps the first fix.
  lidTexture: {
    on: (p) => resolveLidTexture(p) !== null,
    off: (p) => ({ lid: { ...p.lid, texture: undefined } }),
    labelKey: 'binDesigner.lidTexture.title',
  },
  lid: {
    on: (p) => p.lid.enabled,
    off: (p) => ({ lid: { ...p.lid, enabled: false } }),
    labelKey: 'binDesigner.lid.enable',
  },
  slide: {
    on: (p) => p.slide.enabled,
    off: (p) => ({ slide: { ...p.slide, enabled: false } }),
    labelKey: 'binDesigner.slideTray.title',
  },
  slant: {
    on: (p) => resolveSlant(p) !== null,
    off: () => ({ slant: undefined }),
    labelKey: 'binDesigner.slant.title',
  },
  lowFront: {
    on: (p) => resolveLowFront(p) !== null,
    off: () => ({ lowFront: undefined }),
    labelKey: 'binDesigner.lowFront.title',
  },
  overhang: {
    on: (p) => hasOverhang(resolveOverhang(p.overhang)),
    off: (p) => (p.overhang ? { overhang: { ...p.overhang, enabled: false } } : {}),
    labelKey: 'binDesigner.overhang.title',
  },
  interiorFillet: {
    on: (p) => interiorFilletRadiusMm(p) > 0,
    off: (p) => FEATURE_MANIFESTS.interiorFillet.apply(p, false),
    labelKey: 'binDesigner.interiorFillet.label',
  },
  wallPattern: {
    on: (p) => p.wallPattern.enabled,
    off: (p) => ({ wallPattern: { ...p.wallPattern, enabled: false } }),
    labelKey: 'binDesigner.walls.pattern.label',
  },
  floorPattern: {
    on: (p) => p.floorPattern?.enabled === true,
    off: (p) => (p.floorPattern ? { floorPattern: { ...p.floorPattern, enabled: false } } : {}),
    labelKey: 'binDesigner.base.section.floorPattern',
  },
  wallTexture: {
    on: (p) => resolveWallTexture(p) !== null,
    off: () => ({ wallTexture: undefined }),
    labelKey: 'binDesigner.wallTexture.title',
  },
  floorTexture: {
    on: (p) => resolveFloorTexture(p) !== null,
    off: () => ({ floorTexture: undefined }),
    labelKey: 'binDesigner.floorTexture.title',
  },
  handles: {
    on: (p) => p.handles.enabled,
    off: (p) => ({ handles: { ...p.handles, enabled: false } }),
    labelKey: 'binDesigner.handles',
  },
  wallCutouts: {
    on: (p) => p.walls.enabled,
    off: (p) => ({ walls: { ...p.walls, enabled: false } }),
    labelKey: 'binDesigner.wallCutouts',
  },
  scoop: {
    on: (p) => p.scoop.enabled,
    off: (p) => ({ scoop: { ...p.scoop, enabled: false } }),
    labelKey: 'binDesigner.fingerScoop',
  },
  labelTabs: {
    on: (p) => p.label.enabled,
    off: (p) => ({ label: { ...p.label, enabled: false } }),
    labelKey: 'binDesigner.labelTabs',
  },
  pullTab: {
    on: (p) => p.pullTab?.enabled === true,
    off: (p) => (p.pullTab ? { pullTab: { ...p.pullTab, enabled: false } } : {}),
    labelKey: 'binDesigner.pullTab.title',
  },
  knifeRest: {
    on: (p) => p.knifeRest?.enabled === true,
    off: (p) => (p.knifeRest ? { knifeRest: { ...p.knifeRest, enabled: false } } : {}),
    labelKey: 'binDesigner.knifeRest.title',
  },
  wallLabelSlots: {
    on: (p) => p.wallLabelSlots?.enabled === true,
    // As the panel writes it: back at the default, the field goes away.
    off: (p) => {
      if (!p.wallLabelSlots) return {};
      const next = { ...p.wallLabelSlots, enabled: false };
      return { wallLabelSlots: isDefaultWallLabelSlots(next) ? undefined : next };
    },
    labelKey: 'binDesigner.walls.labelSlots.heading',
  },
  detachableFeet: {
    on: (p) => hasDetachableFeet(p.base),
    off: (p) => FEATURE_MANIFESTS['base.detachableFeet'].apply(p, false),
    labelKey: 'binDesigner.detachableFeet',
  },
  lightweight: {
    on: (p) => p.base.lightweight,
    off: (p) => ({ base: { ...p.base, lightweight: false } }),
    labelKey: 'binDesigner.lightweight',
  },
} as const satisfies Record<string, FeatureSwitch>;

export type BuildFeatureId = keyof typeof FEATURES;

const FEATURE_IDS = Object.keys(FEATURES) as readonly BuildFeatureId[];

export type BuildCulprit =
  | { readonly kind: 'feature'; readonly id: BuildFeatureId }
  | { readonly kind: 'pocket'; readonly id: string };

export function buildCulprits(params: BinParams): BuildCulprit[] {
  const features = FEATURE_IDS.filter((id) => FEATURES[id].on(params)).map((id): BuildCulprit => ({
    kind: 'feature',
    id,
  }));
  const pockets = params.cutouts
    .filter((c) => c.hidden !== true)
    .map((c): BuildCulprit => ({ kind: 'pocket', id: c.id }));
  return [...features, ...pockets];
}

export function culpritOff(params: BinParams, culprit: BuildCulprit): Partial<BinParams> {
  if (culprit.kind === 'feature') return FEATURES[culprit.id].off(params);
  // The inspector's write, so the button, the trial and Ask AI's fix store one result.
  return {
    cutouts: params.cutouts.map((c) =>
      c.id === culprit.id ? withTextFootprint(mergeCutoutUpdate(c, { hidden: true })) : c
    ),
  };
}

export function withCulpritOff(params: BinParams, culprit: BuildCulprit): BinParams {
  return withStoreSyncs(paramsAfterSet(params, culpritOff(params, culprit)));
}

const SLANT_OFF: BuildCulprit = { kind: 'feature', id: 'slant' };

export function holdsBlockedSlant(params: BinParams): boolean {
  return params.slant !== undefined && resolveSlant(params) === null;
}

export function withEveryCulpritOff(
  params: BinParams,
  culprits: readonly BuildCulprit[]
): BinParams {
  // A stored slant goes first: once its blocker is off it would come back,
  // and the store syncs would drop the stacking lip with it.
  const start = params.slant === undefined ? params : withCulpritOff(params, SLANT_OFF);
  return culprits.reduce(withCulpritOff, start);
}

export function featureLabelKey(id: BuildFeatureId): string {
  return FEATURES[id].labelKey;
}
