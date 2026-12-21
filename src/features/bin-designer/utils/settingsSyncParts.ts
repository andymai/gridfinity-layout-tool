import type { BaseConfig, BinParams } from '@/features/bin-designer/types';
import {
  hasMountingMagnets,
  isScrewStyle,
  isSocketlessBase,
} from '@/features/bin-designer/types/base';
import { deriveBodyType } from '@/features/bin-designer/components/panel/BaseSection/bodyType';
import type { BodyType } from '@/features/bin-designer/components/panel/BaseSection/bodyType';
import { finalizeBaseParams } from '@/features/bin-designer/components/panel/BaseSection/finalizeBaseParams';
import type { TFunction } from '@/i18n';
import { FEATURE_MANIFESTS, getFeatureStatus } from '@/shared/constraints';
import type { FeatureKey } from '@/shared/constraints';
import type { CompartmentConfig } from '@/shared/types/bin';
import { getCompartmentCount, getCompartmentIds } from '@/shared/utils/compartmentGrid';
import { cutoutDepthMode } from '@/shared/utils/cutoutDepth';
import type { DesignerPanelGroup } from '@/shared/utils/designerPanelGroup';
import { overhangEnabled } from '@/shared/utils/overhang';
import { resolvePullTab } from '@/shared/utils/pullTabPlan';
import { raisedShapesBuild } from '@/shared/utils/raisedShapes';
import { stableJson } from '@/shared/utils/stableJson';
import { resolveWallLabelSlots } from '@/shared/utils/wallLabelSlotPlan';
import {
  cutoutsLock,
  floorTextLock,
  interiorCardLock,
  lidTextLock,
  lipNotchesLock,
  raisedShapesLock,
  rimFilletLock,
  stackingLipLock,
  wallTextLock,
} from './controlLocks';
import { paramsAfterSet } from './paramWrite';

/** A top-level setting, or one field of `base`, which several panel controls share. */
export type SyncKey = Exclude<keyof BinParams, 'base'> | `base.${keyof BaseConfig}`;

/** The settings that the open layout or the printer owns. A sync never reads or writes them. */
export const LAYOUT_OWNED_KEYS: readonly SyncKey[] = [
  'gridUnitMm',
  'gridUnitMmY',
  'heightUnitMm',
  'magnetAnchor',
  'nozzleSizeMm',
  'base.lowProfile',
];

export interface SyncContext {
  readonly t: TFunction;
  readonly nozzleSizeMm: number;
}

type Reason = string | undefined;

export interface SyncSettingDef {
  readonly id: string;
  readonly group: DesignerPanelGroup;
  readonly labelKey: string;
  readonly keys: readonly SyncKey[];
  /** It describes one bin rather than a look to share, so it starts unticked. */
  readonly perBin?: true;
  /** The setting as its owner set it, without what the designer derives from other settings. */
  readonly read: (params: BinParams) => unknown;
  /** `target` with this setting of `source`. */
  readonly write: (target: BinParams, source: BinParams) => BinParams;
  /** Whether the setting asks the bin for something. Absent: it always holds a plain value. */
  readonly on?: (params: BinParams) => boolean;
  /** Why the bin cannot build it, as the designer panel words it. */
  readonly lock?: (params: BinParams, ctx: SyncContext) => Reason;
  /** The setting that has to come along before this one does anything. */
  readonly needs?: string;
}

const baseField = (key: SyncKey): keyof BaseConfig | null =>
  key.startsWith('base.') ? (key.slice('base.'.length) as keyof BaseConfig) : null;

export const readKey = (params: BinParams, key: SyncKey): unknown => {
  const field = baseField(key);
  return field === null ? params[key as keyof BinParams] : params.base[field];
};

export const withoutUndefined = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;

/** A write that leaves no `undefined` behind: absent means the default, and the params are hashed whole. */
export const set = (params: BinParams, patch: Partial<BinParams>): BinParams =>
  withoutUndefined(paramsAfterSet(params, patch));

const setBase = (params: BinParams, patch: Partial<BaseConfig>): BinParams =>
  set(params, { base: withoutUndefined({ ...params.base, ...patch }) });

export function copyKeys(
  target: BinParams,
  source: BinParams,
  keys: readonly SyncKey[]
): BinParams {
  const top: Record<string, unknown> = {};
  const base: Record<string, unknown> = {};
  for (const key of keys) {
    const field = baseField(key);
    if (field === null) top[key] = readKey(source, key);
    else base[field] = readKey(source, key);
  }
  const next = Object.keys(base).length > 0 ? setBase(target, base) : target;
  return set(next, top);
}

interface Extras {
  readonly perBin?: true;
  readonly read?: (params: BinParams) => unknown;
  readonly write?: SyncSettingDef['write'];
  readonly on?: SyncSettingDef['on'];
  readonly lock?: SyncSettingDef['lock'];
  readonly needs?: string;
}

export function setting<const Id extends string>(
  id: Id,
  group: DesignerPanelGroup,
  labelKey: string,
  keys: readonly SyncKey[],
  extras: Extras = {}
): SyncSettingDef & { readonly id: Id } {
  return {
    id,
    group,
    labelKey,
    keys,
    read: (params) => keys.map((key) => readKey(params, key)),
    write: (target, source) => copyKeys(target, source, keys),
    ...extras,
  };
}

/** Reads as `false` while the feature is off, so two bins without it match whatever they keep for it. */
export const whileOn =
  (on: (params: BinParams) => boolean, value: (params: BinParams) => unknown) =>
  (params: BinParams): unknown =>
    on(params) ? value(params) : false;

export const engine = (feature: FeatureKey, params: BinParams, t: TFunction): Reason => {
  const { reason } = getFeatureStatus(params, feature);
  return reason === undefined ? undefined : t(reason);
};

// ── Compartments and words ───────────────────────────────────────────

export const words = (texts: readonly string[] | undefined): string[] =>
  (texts ?? []).filter((text) => text !== '').sort();

/** The labels of `from`, each on the compartment of `onto` that holds the same first cell. */
export function carriedLabels(
  from: CompartmentConfig,
  onto: CompartmentConfig
): string[] | undefined {
  if (from.cols === onto.cols && stableJson(from.cells) === stableJson(onto.cells)) {
    return from.compartmentTexts;
  }
  const texts: string[] = [];
  for (const id of getCompartmentIds(from)) {
    const label = from.compartmentTexts?.[id];
    if (!label) continue;
    const anchor = from.cells.indexOf(id);
    const col = anchor % from.cols;
    const row = Math.floor(anchor / from.cols);
    if (col >= onto.cols || row >= onto.rows) continue;
    const at = onto.cells[row * onto.cols + col];
    while (texts.length <= at) texts.push('');
    if (texts[at] === '') texts[at] = label;
  }
  return texts.length > 0 ? texts : undefined;
}

export const withLabels = (
  grid: CompartmentConfig,
  labels: string[] | undefined
): CompartmentConfig => withoutUndefined({ ...grid, compartmentTexts: labels });

export const hasDividers = (params: BinParams): boolean =>
  getCompartmentCount(params.compartments) > 1;

export function hasWords({ surfaceText, label, compartments }: BinParams): boolean {
  return (
    words(compartments.compartmentTexts).length > 0 ||
    words(label.rowTexts).length > 0 ||
    Boolean(surfaceText?.lidText) ||
    Boolean(surfaceText?.floorText) ||
    Object.values(surfaceText?.walls ?? {}).some(Boolean)
  );
}

export function wordsLock(params: BinParams, { t }: SyncContext): Reason {
  const text = params.surfaceText;
  return (
    (Object.values(text?.walls ?? {}).some(Boolean) ? wallTextLock(params, t) : undefined) ??
    (text?.lidText && params.lid.enabled ? lidTextLock(params, t) : undefined) ??
    (text?.floorText ? floorTextLock(params, t) : undefined)
  );
}

// ── Pockets ──────────────────────────────────────────────────────────

export const buildsPockets = (params: BinParams): boolean =>
  (params.style === 'solid' && params.cutouts.length > 0) ||
  raisedShapesBuild(params) ||
  params.inserts.length > 0;

export const pocketsLock = (params: BinParams, { t }: SyncContext): Reason =>
  (params.style === 'solid' && params.cutouts.length > 0 ? cutoutsLock(params, t) : undefined) ??
  (raisedShapesBuild(params) ? raisedShapesLock(params, t) : undefined) ??
  (params.inserts.length > 0 ? engine('inserts', params, t) : undefined);

/** A pocket held to the floor or through the bin has a depth that the designer works out for each bin. */
const authoredPockets = (list: BinParams['cutouts'] | undefined): unknown =>
  list?.map((cutout) =>
    cutoutDepthMode(cutout) === 'fixed' ? cutout : { ...cutout, cutDepth: null }
  );

export const cutoutKeys = [
  'cutouts',
  'cutoutConfig',
  'cutoutGroupNames',
  'cutoutToolSets',
  'meshAssets',
  'raisedShapes',
  'inserts',
  'knifeRest',
] as const satisfies readonly SyncKey[];

export function readPockets(params: BinParams): unknown {
  const { topOffset, ...config } = params.cutoutConfig;
  return {
    cutouts: authoredPockets(params.cutouts),
    config: { ...config, topOffset: config.fillReference === 'floor' ? null : topOffset },
    names: params.cutoutGroupNames,
    toolSets: params.cutoutToolSets,
    meshes: params.meshAssets && Object.keys(params.meshAssets).sort(),
    raised: authoredPockets(params.raisedShapes),
    inserts: params.inserts,
    knifeRest: params.knifeRest,
    lid: params.lid.cutouts,
  };
}

// ── Base ─────────────────────────────────────────────────────────────

const BODY_FEATURE: Readonly<Record<BodyType, FeatureKey | null>> = {
  standard: null,
  flat: 'base.flat',
  spacer: 'base.spacer',
  tile: 'base.tile',
  tray: 'base.lid',
  nesting: 'base.lid',
};

export function bodyTypeLock(params: BinParams, { t }: SyncContext): Reason {
  const feature = BODY_FEATURE[deriveBodyType(params.base)];
  return feature === null ? undefined : engine(feature, params, t);
}

export function writeBodyType(target: BinParams, source: BinParams): BinParams {
  const { style, spacer, tile, trayBottom } = source.base;
  const socketed = isSocketlessBase(target.base.style) ? 'standard' : target.base.style;
  const next = setBase(target, {
    style: isSocketlessBase(style) ? style : socketed,
    spacer,
    tile,
    trayBottom: style === 'lid' ? trayBottom : undefined,
  });
  return withoutUndefined(finalizeBaseParams(next));
}

/** Turns holes on or off as the panel's toggle does, and leaves a base that has them alone. */
export function writeHoles(
  target: BinParams,
  source: BinParams,
  feature: 'base.magnet' | 'base.screw',
  keys: readonly SyncKey[]
): BinParams {
  const { isEnabled, apply } = FEATURE_MANIFESTS[feature];
  const on = isEnabled(source);
  const next = isEnabled(target) === on ? target : set(target, apply(target, on));
  return copyKeys(next, source, keys);
}

export const MAGNET_KEYS = [
  'base.magnetDiameter',
  'base.magnetDepth',
  'base.magnetCrushRibs',
  'base.magnetChamfer',
] as const satisfies readonly SyncKey[];

export const magnetsOn = (params: BinParams): boolean => hasMountingMagnets(params.base);
export const screwsOn = (params: BinParams): boolean => isScrewStyle(params.base.style);
export const detachable = (params: BinParams): boolean => params.base.feet === 'detachable';

// ── Top, shape and interior reads ────────────────────────────────────

/** A lid sized in height units has its millimetres worked out from the bin. */
export function readLid({ lid }: BinParams): unknown {
  if (!lid.enabled) return false;
  const { cutouts: _pockets, extraHeightMm, ...rest } = lid;
  return { ...rest, extraHeightMm: rest.heightUnits === undefined ? extraHeightMm : null };
}

/** A draft's flare and rim follow the wall height, so only its angles and the base overhang are read. */
export function readOverhang({ overhang }: BinParams): unknown {
  if (!overhang || (!overhangEnabled(overhang) && !overhang.taper)) return false;
  const taper = overhang.taper;
  if (!taper || taper.profile !== 'draft' || taper.enabled === false) return overhang;
  const under = (side: 'left' | 'right' | 'front' | 'back'): number =>
    Math.round(Math.max(0, overhang[side] - taper[side]) * 100) / 100;
  return {
    ...overhang,
    left: under('left'),
    right: under('right'),
    front: under('front'),
    back: under('back'),
    taper: { profile: taper.profile, bandHeight: taper.bandHeight, angleDeg: taper.angleDeg },
  };
}

export function interiorStyleLock(params: BinParams, { t }: SyncContext): Reason {
  if (params.style === 'solid') return engine('style.solid', params, t);
  return engine('style.slotted', params, t) ?? interiorCardLock(params, 'slotted', t);
}

export function topRimLock(params: BinParams, { t }: SyncContext): Reason {
  const { lipNotches, rimFillet, stackingLip } = params.base;
  return (
    stackingLipLock(params, t) ??
    (lipNotches ? lipNotchesLock(params, t) : undefined) ??
    (rimFillet && !stackingLip ? rimFilletLock(params, t) : undefined)
  );
}

export const slotsOn = (params: BinParams): boolean => wallSlots(params).enabled;
export const wallSlots = (params: BinParams): ReturnType<typeof resolveWallLabelSlots> =>
  resolveWallLabelSlots(params);
export const pullTabOn = (params: BinParams): boolean => resolvePullTab(params.pullTab).enabled;
export const collarOf = (params: BinParams): number => params.extraWallHeightMm ?? 0;
