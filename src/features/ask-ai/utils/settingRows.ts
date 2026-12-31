import type { SettingDiff } from '@/agent/changes/baseplateChanges';
import { sameJson } from '@/shared/utils/stableJson';
import { CATALOG_PLACES, SETTINGS_CATALOG } from '@/agent/contract';
import type { SettingsCatalogEntry } from '@/agent/contract';
import { PADDING_ANCHOR_VALUES } from '@/core/baseplateDefaults';
import { featureText, getFeature } from '@/core/labs';
import type { TFunction } from '@/i18n';
import { isLabelPlateIconId } from '@/shared/constants/labelPlates';
import { PREVIEW_BACKGROUND_PRESETS } from '@/shared/utils/previewBackground';
import {
  DESIGNER_PANEL_GROUPS,
  designerPanelGroupOf,
  type DesignerPanelGroup,
} from '@/shared/utils/designerPanelGroup';
import { isMagnetHolePath } from '@/agent/changes/magnetClearance';

/** The kinds of baseplate setting that the change card groups by, in its order. */
export const SETTING_GROUPS = [
  'padding',
  'magnets',
  'screws',
  'connectors',
  'split',
  'shape',
  'plate',
] as const;
export type SettingGroup = (typeof SETTING_GROUPS)[number];

const GROUP_OF: Readonly<Record<string, SettingGroup>> = {
  paddingLeft: 'padding',
  paddingRight: 'padding',
  paddingFront: 'padding',
  paddingBack: 'padding',
  paddingAnchor: 'padding',
  overTile: 'padding',
  overTileHalfGrid: 'padding',
  overTileHalfGridSolidLeftover: 'padding',
  wholeCellsOnly: 'padding',
  detachMargins: 'padding',
  detachMarginConnector: 'padding',
  magnetHoles: 'magnets',
  magnetDiameter: 'magnets',
  magnetClearance: 'magnets',
  magnetDepth: 'magnets',
  magnetCrushRibs: 'magnets',
  magnetChamfer: 'magnets',
  magnetPopOutHoles: 'magnets',
  mountMagnets: 'magnets',
  screwHoles: 'screws',
  connectorNubs: 'connectors',
  connectorStyle: 'connectors',
  connectorSlotsAllEdges: 'connectors',
  connectorFitOffset: 'connectors',
  invertDovetails: 'connectors',
  splitOverride: 'split',
  preferIdenticalPieces: 'split',
  stackPrint: 'split',
  syncWithLayout: 'shape',
  baseplateWidth: 'shape',
  baseplateDepth: 'shape',
  cornerRadius: 'shape',
  cornerRadii: 'shape',
  fractionalEdgeX: 'shape',
  fractionalEdgeY: 'shape',
  gridShiftX: 'shape',
  gridShiftY: 'shape',
  drawerWidth: 'shape',
  drawerDepth: 'shape',
};

// The drawer's settings that a baseplate change carries, under the labels of their own steppers.
const DRAWER_LABELS: Readonly<Partial<Record<string, string>>> = {
  gridShiftX: 'drawerShape.gridAlignment.shiftX',
  gridShiftY: 'drawerShape.gridAlignment.shiftY',
  drawerWidth: 'sidebar.drawerWidthAria',
  drawerDepth: 'sidebar.drawerDepthAria',
};

export interface SettingRow {
  readonly path: string;
  readonly label: string;
  readonly from: string;
  readonly to: string;
}

export interface SettingRowGroup {
  readonly group: string;
  /** The group's heading, in the reader's language. */
  readonly label: string;
  readonly rows: readonly SettingRow[];
}

const MAX_VALUE = 48;

/** A setting's value in a few words: On or Off, the number, or Default when it is not set. */
export function settingValue(value: unknown, t: TFunction): string {
  if (value === undefined || value === null) return t('askAi.setting.default');
  if (typeof value === 'boolean') return value ? t('askAi.setting.on') : t('askAi.setting.off');
  if (typeof value === 'number' || typeof value === 'string') return String(value);
  return shorten(JSON.stringify(value));
}

function characters(text: string): string[] {
  if (typeof Intl.Segmenter !== 'function') return Array.from(text);
  return Array.from(new Intl.Segmenter().segment(text), ({ segment }) => segment);
}

function shorten(text: string): string {
  const all = characters(text);
  return all.length > MAX_VALUE ? `${all.slice(0, MAX_VALUE - 1).join('')}…` : text;
}

const words = (key: string): string => key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();

const named = (key: string): string => {
  const text = words(key);
  return text.charAt(0).toUpperCase() + text.slice(1);
};

function pathLabel(head: string, rest: readonly string[]): string {
  // The row's Off and On values say what an `enabled` leaf is.
  const shown = rest.at(-1) === 'enabled' ? rest.slice(0, -1) : rest;
  return [head, ...shown.map(words)].join(' › ');
}

/** The panel's own label for a setting where it has one, or its key in plain words. */
export function settingLabel(path: string, t: TFunction): string {
  const [key, ...rest] = path.split('.');
  const drawer = DRAWER_LABELS[key];
  if (drawer !== undefined) return pathLabel(t(drawer), rest);
  const own = `baseplate.${key}`;
  const label = t(own);
  return pathLabel(label === own ? named(key) : label, rest);
}

/** The panel shows the magnet and its clearance, so the stored hole is named as a hole. */
function changedValue(path: string, value: unknown, t: TFunction): string {
  return typeof value === 'number' && isMagnetHolePath(path)
    ? t('common.magnetFit.hole', { hole: value })
    : settingValue(value, t);
}

function groupRows(
  changes: readonly SettingDiff[],
  order: readonly string[],
  groupOf: (change: SettingDiff) => string,
  label: (path: string) => string,
  heading: (group: string) => string,
  t: TFunction,
  shown: (path: string, value: unknown) => string = (path, value) => changedValue(path, value, t)
): SettingRowGroup[] {
  const byGroup = new Map<string, SettingRow[]>();
  for (const change of changes) {
    const group = groupOf(change);
    const rows = byGroup.get(group) ?? [];
    rows.push({
      path: change.path,
      label: label(change.path),
      from: shown(change.path, change.from),
      to: shown(change.path, change.to),
    });
    byGroup.set(group, rows);
  }
  return order.flatMap((group) => {
    const rows = byGroup.get(group);
    return rows ? [{ group, label: heading(group), rows }] : [];
  });
}

/** The changed settings as the card lists them: grouped by kind, each with its old and new value. */
export function baseplateRows(changes: readonly SettingDiff[], t: TFunction): SettingRowGroup[] {
  return groupRows(
    changes,
    SETTING_GROUPS,
    (change) => GROUP_OF[change.path.split('.')[0]] ?? 'plate',
    (path) => settingLabel(path, t),
    (group) => t(`askAi.setting.group.${group}`),
    t,
    (path, value) =>
      path === 'paddingAnchor' && typeof value === 'string' && PADDING_ANCHOR_VALUES.has(value)
        ? t(`baseplate.paddingAnchor.${value}`)
        : changedValue(path, value, t)
  );
}

function catalogValueLabel(
  entry: SettingsCatalogEntry | undefined,
  value: unknown,
  t: TFunction
): string {
  if (entry?.kind === 'enum') {
    const name = entry.valueNames?.[String(value)];
    if (name !== undefined) return name;
    return t(entry.valueLabels?.[String(value)] ?? `${entry.label}.${String(value)}`);
  }
  if (entry?.kind === 'number' && entry.unset !== undefined && value === undefined) {
    return t(entry.unset.label);
  }
  if (entry?.kind === 'string' && entry.format === 'hexColor') {
    const preset = PREVIEW_BACKGROUND_PRESETS.find((candidate) => candidate.value === value);
    if (preset) return t(preset.nameKey);
  }
  return settingValue(value, t);
}

export function catalogRows(
  changes: readonly SettingDiff[],
  t: TFunction,
  catalog: readonly SettingsCatalogEntry[] = SETTINGS_CATALOG
): SettingRowGroup[] {
  const entryOf = (path: string): SettingsCatalogEntry | undefined =>
    catalog.find((entry) => entry.path === path);
  return groupRows(
    changes,
    CATALOG_PLACES,
    (change) => entryOf(change.path)?.tab ?? 'general',
    (path) => {
      const entry = entryOf(path);
      if (entry === undefined) return named(path);
      if (entry.kind !== 'labsFeature') {
        return [...(entry.within ?? []), entry.label].map((key) => t(key)).join(' › ');
      }
      const feature = getFeature(entry.feature);
      return feature === undefined ? named(path) : featureText(feature, t).name;
    },
    (tab) => (tab === 'layout' ? t('toolSwitcher.layout') : t(`settings.tabs.${tab}`)),
    t,
    (path, value) => catalogValueLabel(entryOf(path), value, t)
  );
}

export interface LabsWarning {
  readonly path: string;
  readonly name: string;
  readonly warning: string;
}

export function labsWarnings(
  changes: readonly SettingDiff[],
  t: TFunction,
  catalog: readonly SettingsCatalogEntry[] = SETTINGS_CATALOG
): LabsWarning[] {
  return changes.flatMap((change) => {
    if (change.to !== true) return [];
    const entry = catalog.find((candidate) => candidate.path === change.path);
    if (entry?.kind !== 'labsFeature') return [];
    const feature = getFeature(entry.feature);
    if (feature === undefined || feature.risk === 'low') return [];
    const { name, warning } = featureText(feature, t);
    return warning === undefined ? [] : [{ path: change.path, name, warning }];
  });
}

/** The designer panel's own label for a top-level setting, where it has one. */
const DESIGN_LABELS: Readonly<Partial<Record<string, string>>> = {
  width: 'common.width',
  depth: 'common.depth',
  height: 'common.height',
  wallThickness: 'binDesigner.wallThickness',
  gridUnitMm: 'binDesigner.gridUnit',
  base: 'binDesigner.group.base',
  label: 'binDesigner.labelTabs',
  scoop: 'binDesigner.fingerScoop',
  lid: 'binDesigner.lid.enable',
  handles: 'binDesigner.handles',
  pullTab: 'binDesigner.pullTab.title',
  slide: 'binDesigner.slideTray.title',
  slotConfig: 'binDesigner.slottedInteriorSummary',
  knifeRest: 'binDesigner.knifeRest.title',
  interiorFilletMm: 'binDesigner.interiorFillet.label',
  extraWallHeightMm: 'binDesigner.extraWallHeight',
  floorPattern: 'binDesigner.base.floorPattern',
  floorTexture: 'binDesigner.floorTexture.title',
  wallTexture: 'binDesigner.wallTexture.title',
  overhang: 'binDesigner.overhang.title',
  slant: 'binDesigner.slant.title',
  lowFront: 'binDesigner.lowFront.title',
  splitConnectors: 'binDesigner.splitConnectors',
  splitToFitBed: 'binDesigner.splitToFitBed',
};

const COMPARTMENT_ROW_LABELS: ReadonlyMap<string, readonly string[]> = new Map([
  ['compartments.cols', ['binDesigner.columns']],
  ['compartments.rows', ['binDesigner.rows']],
  ['compartments.compartmentTexts', ['binDesigner.labelText']],
  ['compartments.floorRaises', ['binDesigner.bento.floorRaise']],
  ['compartments.labelTabsOff', ['binDesigner.labelTabs']],
  ['compartments.thickness', ['binDesigner.dividerThickness']],
  ['compartments.dividerHeight', ['binDesigner.dividerHeight']],
  ['compartments.mergeBackground', ['binDesigner.bento.mergeBackground']],
  ['compartments.dividerOverrides', ['binDesigner.angledDividers.title']],
  ['compartments.stash', ['binDesigner.bento.stashTitle']],
  ['compartments.labelIcons', ['binDesigner.plates.title', 'binDesigner.cutoutSocket.icon']],
  ['compartments.labelPlateWidths', ['binDesigner.plates.title', 'common.width']],
  ['compartments.compartmentColors', ['binDesigner.bento.dockTitle', 'common.color']],
  ['compartments.compartmentColorScopes', ['binDesigner.bento.dockTitle', 'common.color']],
  ['compartments.columnSizes', ['binDesigner.columns', 'binDesigner.bento.widthField']],
  ['compartments.rowSizes', ['binDesigner.rows', 'binDesigner.bento.depthField']],
  ['compartments.interiorCard', ['binDesigner.group.interior']],
  ['compartments.count', ['binDesigner.bento.dockTitle']],
  ['compartments.mergedBefore', ['askAi.setting.merged']],
  ['compartments.merged', ['askAi.setting.merged']],
]);

const STASH_PART_LABELS: Readonly<Partial<Record<string, string>>> = {
  w: 'common.width',
  h: 'common.depth',
  label: 'binDesigner.bento.labelField',
  cells: 'binDesigner.bento.cellsReadout',
};

const CARD_TITLES: ReadonlyMap<unknown, string> = new Map([
  ['standard', 'binDesigner.interior.standard.title'],
  ['bento', 'binDesigner.interior.bento.title'],
  ['slotted', 'binDesigner.interior.slotted.title'],
  ['solid', 'binDesigner.interior.solid.title'],
]);

function mergedValue(value: unknown, t: TFunction): string {
  if (!Array.isArray(value)) return t('askAi.setting.mergedNone');
  return value
    .filter(isPlain)
    .map(({ parts, into }) =>
      t('askAi.setting.mergedInto', { parts: String(parts), into: String(into) })
    )
    .join(', ');
}

const NO_ENTRY = '–';
const LISTS_WITH_NONE: ReadonlySet<string> = new Set(['compartmentTexts', 'floorRaises']);
const LISTS_BY_ENTRY: ReadonlySet<string> = new Set([
  ...LISTS_WITH_NONE,
  'labelTabsOff',
  'stash',
  'labelIcons',
  'compartmentColorScopes',
]);
const COLOR_SCOPE_LABELS: ReadonlyMap<string, string> = new Map([
  ['floor', 'binDesigner.cutouts.color.floor'],
  ['floorAndWalls', 'binDesigner.cutouts.color.floorAndWalls'],
]);

function idLabel(field: string, id: string): string | undefined {
  if (field === 'labelIcons') {
    return isLabelPlateIconId(id) ? `binDesigner.plateIcon.${id}` : 'common.unknown';
  }
  if (field === 'compartmentColorScopes') return COLOR_SCOPE_LABELS.get(id) ?? 'common.unknown';
  return undefined;
}

function entryValue(field: string, entry: unknown, t: TFunction): string {
  if (field === 'labelTabsOff') {
    return t(entry === true ? 'binDesigner.labelTabOffRow' : 'binDesigner.labelTabOnRow');
  }
  if (typeof entry === 'boolean') return settingValue(entry, t);
  if (isPlain(entry)) {
    const label = typeof entry.label === 'string' ? entry.label.trim() : '';
    return `${String(entry.w)}×${String(entry.h)} ${label}`.trim();
  }
  const text = typeof entry === 'string' || typeof entry === 'number' ? String(entry).trim() : '';
  if (text === '') return NO_ENTRY;
  const label = idLabel(field, text);
  return label === undefined ? text : t(label);
}

function listValue(field: string, list: readonly unknown[], t: TFunction): string {
  if (field === 'dividerOverrides') return String(list.length);
  if (field === 'labelTabsOff') {
    const kept = list.slice(0, list.lastIndexOf(true) + 1);
    if (kept.length === 0) return t('askAi.setting.default');
    return shorten([...kept.map((entry) => entryValue(field, entry, t)), '…'].join(' | '));
  }
  const entries = list.map((entry) => entryValue(field, entry, t));
  const end = entries.findLastIndex((entry) => entry !== NO_ENTRY) + 1;
  return end === 0 ? t('askAi.setting.mergedNone') : shorten(entries.slice(0, end).join(' | '));
}

function designValue(path: string, value: unknown, t: TFunction): string {
  if (path === 'compartments.merged' || path === 'compartments.mergedBefore') {
    return mergedValue(value, t);
  }
  const title = path === 'compartments.interiorCard' ? CARD_TITLES.get(value) : undefined;
  if (title !== undefined) return t(title);
  const [key, ...rest] = path.split('.');
  if (key === 'compartments' && rest.length > 0) {
    const [field] = rest;
    if (Array.isArray(value)) return listValue(field, value, t);
    if (rest.length > 1 && LISTS_BY_ENTRY.has(field)) return entryValue(field, value, t);
    if (LISTS_WITH_NONE.has(field)) return listValue(field, [], t);
  }
  return changedValue(path, value, t);
}

function designLabel(path: string, t: TFunction): string {
  const [key, ...rest] = path.split('.');
  if (key === 'compartments' && rest.length > 0) {
    const labels = COMPARTMENT_ROW_LABELS.get(`${key}.${rest[0]}`) ?? [
      'binDesigner.bento.dockTitle',
    ];
    const part = rest.length > 2 ? STASH_PART_LABELS[rest[2]] : undefined;
    return [
      ...labels.map((label) => t(label)),
      ...rest.slice(1, 2),
      ...(part === undefined ? [] : [t(part)]),
      ...rest.slice(3),
    ].join(' › ');
  }
  const own = DESIGN_LABELS[key];
  return pathLabel(own === undefined ? named(key) : t(own), rest);
}

const isPlain = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A proposal can name a whole object, such as all of `base`, whose fields sit
 * in different groups. The row goes to the group of the fields that change,
 * when they share one.
 */
function designGroupOf({ path, from, to }: SettingDiff): DesignerPanelGroup {
  if (!path.includes('.') && isPlain(from) && isPlain(to)) {
    const groups = new Set(
      Object.keys({ ...from, ...to })
        .filter((key) => !sameJson(from[key], to[key]))
        .map((key) => designerPanelGroupOf(`${path}.${key}`))
    );
    const [only] = groups;
    if (groups.size === 1) return only;
  }
  return designerPanelGroupOf(path);
}

/** A design change's settings, grouped by the designer panel group that holds them. */
export function designRows(changes: readonly SettingDiff[], t: TFunction): SettingRowGroup[] {
  return groupRows(
    changes,
    DESIGNER_PANEL_GROUPS,
    designGroupOf,
    (path) => designLabel(path, t),
    (group) => t(`binDesigner.group.${group}`),
    t,
    (path, value) => designValue(path, value, t)
  );
}
