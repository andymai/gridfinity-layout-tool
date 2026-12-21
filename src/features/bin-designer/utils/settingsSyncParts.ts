import type { BaseConfig, BinParams } from '@/features/bin-designer/types';
import {
  hasMountingMagnets,
  isNestingBase,
  isScrewStyle,
  isSocketlessBase,
} from '@/features/bin-designer/types/base';
import { deriveBodyType } from '@/features/bin-designer/components/panel/BaseSection/bodyType';
import type { BodyType } from '@/features/bin-designer/components/panel/BaseSection/bodyType';
import { finalizeBaseParams } from '@/features/bin-designer/components/panel/BaseSection/finalizeBaseParams';
import type { TFunction } from '@/i18n';
import { FEATURE_MANIFESTS, getFeatureStatus } from '@/shared/constraints';
import type { FeatureKey } from '@/shared/constraints';
import { isRaisedShapeKind } from '@/shared/types/bin';
import type { CompartmentConfig } from '@/shared/types/bin';
import { getCompartmentCount, getCompartmentIds } from '@/shared/utils/compartmentGrid';
import { cutoutDepthMode } from '@/shared/utils/cutoutDepth';
import {
  cutoutWallHeightMm,
  heldCutoutFillMm,
  topOffsetForFillHeight,
} from '@/shared/utils/cutoutFill';
import type { DesignerPanelGroup } from '@/shared/utils/designerPanelGroup';
import { overhangEnabled } from '@/shared/utils/overhang';
import { resolvePullTab } from '@/shared/utils/pullTabPlan';
import { sameJson, stableJson } from '@/shared/utils/stableJson';
import { resolveWallLabelSlots } from '@/shared/utils/wallLabelSlotPlan';
import {
  cutoutsLock,
  floorTextLock,
  interiorCardLock,
  lidCutoutsLock,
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
  /** Whether two bins agree on the setting. Mostly `read`, compared. */
  readonly same: (a: BinParams, b: BinParams) => boolean;
  /** Whether `target` has the setting of `source` already. Stricter than `same` where a place matters. */
  readonly holds?: (target: BinParams, source: BinParams) => boolean;
  /** `target` with this setting of `source`. */
  readonly write: (target: BinParams, source: BinParams) => BinParams;
  /** Whether the setting asks the bin for something. Absent: it always holds a plain value. */
  readonly on?: (params: BinParams) => boolean;
  /** Why the bin cannot build it, as the designer panel words it. */
  readonly lock?: (params: BinParams, ctx: SyncContext) => Reason;
  /** The setting of `source` that has to come along, because `copied` does not build all of this one. */
  readonly needs?: (copied: BinParams, source: BinParams) => string | undefined;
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
  readonly read?: SyncSettingDef['read'];
  readonly same?: SyncSettingDef['same'];
  readonly holds?: SyncSettingDef['holds'];
  readonly write?: SyncSettingDef['write'];
  readonly on?: SyncSettingDef['on'];
  readonly lock?: SyncSettingDef['lock'];
  readonly needs?: SyncSettingDef['needs'];
}

export function setting<const Id extends string>(
  id: Id,
  group: DesignerPanelGroup,
  labelKey: string,
  keys: readonly SyncKey[],
  extras: Extras = {}
): SyncSettingDef & { readonly id: Id } {
  const read = extras.read ?? ((params) => keys.map((key) => readKey(params, key)));
  return {
    id,
    group,
    labelKey,
    keys,
    read,
    same: (a, b) => sameJson(read(a), read(b)),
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

const words = (texts: readonly string[] | undefined): string[] =>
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

function upToLast(texts: readonly string[] = []): readonly string[] {
  let end = texts.length;
  while (end > 0 && texts[end - 1] === '') end--;
  return texts.slice(0, end);
}

/** Whether each word of `source` stands on its own compartment, row or side of `target`. */
export const holdsWords = (target: BinParams, source: BinParams): boolean =>
  sameJson(readWords(target), readWords(source)) &&
  sameJson(upToLast(target.label.rowTexts), upToLast(source.label.rowTexts)) &&
  sameJson(
    upToLast(target.compartments.compartmentTexts),
    upToLast(carriedLabels(source.compartments, target.compartments))
  );

/** The words without their places: a new grid moves a label and may not lose one. */
export const readWords = ({ surfaceText, label, compartments }: BinParams): unknown => [
  surfaceText,
  words(label.rowTexts),
  words(compartments.compartmentTexts),
];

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

const cutsBody = ({ style, cutouts }: BinParams): boolean =>
  style === 'solid' && cutouts.length > 0;

/** Shapes that show, also where the floor under them is gone. */
const standsShapes = ({ style, raisedShapes }: BinParams): boolean =>
  style === 'standard' &&
  (raisedShapes ?? []).some(({ hidden, shape }) => hidden !== true && isRaisedShapeKind(shape));

const cutsLid = ({ lid }: BinParams): boolean => lid.enabled && (lid.cutouts?.length ?? 0) > 0;

export const buildsPockets = (params: BinParams): boolean =>
  cutsBody(params) || standsShapes(params) || params.inserts.length > 0 || cutsLid(params);

export const pocketsNeed = (copied: BinParams, source: BinParams): string | undefined => {
  const lost = (builds: (params: BinParams) => boolean): boolean =>
    builds(source) && !builds(copied);
  if (lost(cutsBody) || lost(standsShapes)) return 'interiorStyle';
  return lost(cutsLid) ? 'lid' : undefined;
};

export const pocketsLock = (params: BinParams, { t }: SyncContext): Reason =>
  (cutsBody(params) ? cutoutsLock(params, t) : undefined) ??
  (standsShapes(params) ? raisedShapesLock(params, t) : undefined) ??
  (params.inserts.length > 0 ? engine('inserts', params, t) : undefined) ??
  (cutsLid(params) ? lidCutoutsLock(params, t) : undefined);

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

const roundedMm = (mm: number | null): number | null =>
  mm === null ? null : Math.round(mm * 100) / 100;

/** The pockets of `source`, with a fill that is measured from the floor put at the same height. */
export function writePockets(target: BinParams, source: BinParams): BinParams {
  const fill = heldCutoutFillMm(source);
  const pockets = Object.fromEntries(cutoutKeys.map((key) => [key, source[key]]));
  return withoutUndefined({
    ...target,
    ...pockets,
    cutoutConfig:
      fill === null
        ? source.cutoutConfig
        : {
            ...source.cutoutConfig,
            topOffset: topOffsetForFillHeight(cutoutWallHeightMm(target), fill),
          },
    lid: withoutUndefined({ ...target.lid, cutouts: source.lid.cutouts }),
  });
}

export function readPockets(params: BinParams): unknown {
  const { topOffset, ...config } = params.cutoutConfig;
  return {
    cutouts: authoredPockets(params.cutouts),
    config: { ...config, fill: roundedMm(heldCutoutFillMm(params)) ?? topOffset },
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

/** A nesting body has a fixed underside, and its magnets are the magnet setting's. */
export const readBodyType = ({ base }: BinParams): unknown => [
  deriveBodyType(base),
  base.style === 'lid' && !isNestingBase(base) ? base.trayBottom : null,
];

export function writeBodyType(target: BinParams, source: BinParams): BinParams {
  const { style, spacer, tile, trayBottom } = source.base;
  const socketed = isSocketlessBase(target.base.style) ? 'standard' : target.base.style;
  const next = withoutUndefined(
    finalizeBaseParams(
      setBase(target, {
        style: isSocketlessBase(style) ? style : socketed,
        spacer,
        tile,
        trayBottom: style === 'lid' ? trayBottom : undefined,
      })
    )
  );
  const takesMagnets = isNestingBase(next.base) || !isSocketlessBase(next.base.style);
  return takesMagnets ? writeMagnets(next, target) : next;
}

/** Turns holes on or off as the panel's toggle does, and leaves a base that has them alone. */
function toggleHoles(
  target: BinParams,
  source: BinParams,
  feature: 'base.magnet' | 'base.screw'
): BinParams {
  const { isEnabled, apply } = FEATURE_MANIFESTS[feature];
  const on = isEnabled(source);
  return isEnabled(target) === on ? target : set(target, apply(target, on));
}

export const writeScrews = (target: BinParams, source: BinParams): BinParams =>
  copyKeys(toggleHoles(target, source, 'base.screw'), source, ['base.screwDiameter']);

export const MAGNET_KEYS = [
  'base.magnetDiameter',
  'base.magnetDepth',
  'base.magnetCrushRibs',
  'base.magnetChamfer',
] as const satisfies readonly SyncKey[];

export const magnetsOn = (params: BinParams): boolean => hasMountingMagnets(params.base);

/** A nesting body takes its magnets from the lid's, so that the pair always meets. */
const magnetSize = ({ base, lid }: BinParams): { diameter: number; depth: number } =>
  isNestingBase(base)
    ? { diameter: lid.retentionMagnet.diameter, depth: lid.retentionMagnet.depth }
    : { diameter: base.magnetDiameter, depth: base.magnetDepth };

export const readMagnets = (params: BinParams): unknown => {
  if (!magnetsOn(params)) return false;
  const { base, lid } = params;
  return isNestingBase(base)
    ? { ...magnetSize(params), edge: lid.retentionMagnet.edgeMagnets }
    : {
        ...magnetSize(params),
        crushRibs: base.magnetCrushRibs ?? false,
        chamfer: base.magnetChamfer ?? false,
      };
};

/** Between a nesting body and any other, only the magnet itself compares. */
export const sameMagnets = (a: BinParams, b: BinParams): boolean =>
  isNestingBase(a.base) === isNestingBase(b.base) || !magnetsOn(a) || !magnetsOn(b)
    ? sameJson(readMagnets(a), readMagnets(b))
    : sameJson(magnetSize(a), magnetSize(b));

export function writeMagnets(target: BinParams, source: BinParams): BinParams {
  const next = toggleHoles(target, source, 'base.magnet');
  if (!isNestingBase(next.base)) {
    return isNestingBase(source.base)
      ? setBase(next, {
          magnetDiameter: magnetSize(source).diameter,
          magnetDepth: magnetSize(source).depth,
        })
      : copyKeys(next, source, MAGNET_KEYS);
  }
  if (!magnetsOn(source)) return next;
  const { trayBottom } = next.base;
  const retentionMagnet = {
    ...(isNestingBase(source.base) ? source : next).lid.retentionMagnet,
    ...magnetSize(source),
  };
  return set(next, {
    lid: { ...next.lid, retentionMagnet },
    base: { ...next.base, trayBottom: trayBottom && { ...trayBottom, retentionMagnet } },
  });
}
export const screwsOn = (params: BinParams): boolean => isScrewStyle(params.base.style);
export const detachable = (params: BinParams): boolean => params.base.feet === 'detachable';

// ── Top, shape and interior reads ────────────────────────────────────

/** A lid sized in height units has its millimetres worked out from the bin. */
function lidParts({ lid }: BinParams): Record<string, unknown> | false {
  if (!lid.enabled) return false;
  const { cutouts: _pockets, extraHeightMm, ...rest } = lid;
  return { ...rest, extraHeightMm: rest.heightUnits === undefined ? extraHeightMm : null };
}

export const readLid = (params: BinParams): unknown => lidParts(params);

/** On a nesting body the lid's magnets are the magnet setting's, so they do not count as the lid's. */
function lidMatches(a: BinParams, b: BinParams, withMagnets: boolean): boolean {
  const [one, other] = [lidParts(a), lidParts(b)];
  if (one === false || other === false) return one === other;
  if (withMagnets) return sameJson(one, other);
  return sameJson({ ...one, retentionMagnet: null }, { ...other, retentionMagnet: null });
}

export const sameLid = (a: BinParams, b: BinParams): boolean =>
  lidMatches(a, b, !isNestingBase(a.base) || !isNestingBase(b.base));

export const holdsLid = (target: BinParams, source: BinParams): boolean =>
  lidMatches(target, source, !isNestingBase(target.base));

export function writeLid(target: BinParams, source: BinParams): BinParams {
  const { cutouts: _pockets, ...lid } = source.lid;
  const { cutouts, retentionMagnet } = target.lid;
  return set(target, {
    lid: withoutUndefined({
      ...lid,
      cutouts,
      ...(isNestingBase(target.base) && { retentionMagnet }),
    }),
  });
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
