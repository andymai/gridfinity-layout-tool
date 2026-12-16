import { resolveOverhang, hasOverhang } from '@/shared/utils/overhang';
import { interiorFilletRadiusMm } from '@/shared/utils/interiorFillet';
import { resolveSlant } from '@/shared/utils/slantPlan';
import type { BinParams } from '../types';
import { hasDetachableFeet } from '../types/base';
import { paramsAfterSet } from './paramWrite';

interface FeatureSwitch {
  readonly on: (params: BinParams) => boolean;
  readonly off: (params: BinParams) => Partial<BinParams>;
  /** The panel's own name for the feature. */
  readonly labelKey: string;
}

const FEATURES = {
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
  overhang: {
    on: (p) => hasOverhang(resolveOverhang(p.overhang)),
    off: (p) => (p.overhang ? { overhang: { ...p.overhang, enabled: false } } : {}),
    labelKey: 'binDesigner.overhang.title',
  },
  interiorFillet: {
    on: (p) => interiorFilletRadiusMm(p) > 0,
    off: () => ({ interiorFilletMm: 0 }),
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
    off: (p) =>
      p.wallLabelSlots ? { wallLabelSlots: { ...p.wallLabelSlots, enabled: false } } : {},
    labelKey: 'binDesigner.walls.labelSlots.heading',
  },
  detachableFeet: {
    on: (p) => hasDetachableFeet(p.base),
    off: (p) => ({ base: { ...p.base, feet: 'integral' } }),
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

/** A setting that a diagnosis turns off: a whole feature, or one pocket that it hides. */
export type BuildCulprit =
  | { readonly kind: 'feature'; readonly id: BuildFeatureId }
  | { readonly kind: 'pocket'; readonly id: string };

/** What `params` turns on, in the order that a diagnosis tries them: features, then pockets. */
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

/** The write that turns `culprit` off. The fix and the diagnosis's build both use it. */
export function culpritOff(params: BinParams, culprit: BuildCulprit): Partial<BinParams> {
  if (culprit.kind === 'feature') return FEATURES[culprit.id].off(params);
  return {
    cutouts: params.cutouts.map((c) => (c.id === culprit.id ? { ...c, hidden: true } : c)),
  };
}

/** `params` after the fix of `culprit`, as the designer store writes it. */
export function withCulpritOff(params: BinParams, culprit: BuildCulprit): BinParams {
  return paramsAfterSet(params, culpritOff(params, culprit));
}

/** `params` with every culprit off at once. */
export function withEveryCulpritOff(
  params: BinParams,
  culprits: readonly BuildCulprit[]
): BinParams {
  return culprits.reduce(withCulpritOff, params);
}

export function featureLabelKey(id: BuildFeatureId): string {
  return FEATURES[id].labelKey;
}
