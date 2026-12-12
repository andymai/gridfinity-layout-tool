import type { SettingDiff } from '@/agent/changes/baseplateChanges';
import type { TFunction } from '@/i18n';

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
  const text = JSON.stringify(value);
  return text.length > MAX_VALUE ? `${text.slice(0, MAX_VALUE - 1)}…` : text;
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
  const own = `baseplate.${key}`;
  const label = t(own);
  return pathLabel(label === own ? named(key) : label, rest);
}

function groupRows(
  changes: readonly SettingDiff[],
  order: readonly string[],
  groupOf: (key: string) => string,
  label: (path: string) => string,
  heading: (group: string) => string,
  t: TFunction
): SettingRowGroup[] {
  const byGroup = new Map<string, SettingRow[]>();
  for (const change of changes) {
    const group = groupOf(change.path.split('.')[0]);
    const rows = byGroup.get(group) ?? [];
    rows.push({
      path: change.path,
      label: label(change.path),
      from: settingValue(change.from, t),
      to: settingValue(change.to, t),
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
    (key) => GROUP_OF[key] ?? 'plate',
    (path) => settingLabel(path, t),
    (group) => t(`askAi.setting.group.${group}`),
    t
  );
}

/** The bin designer's pages, in its rail order, which group a design's changed settings. */
const DESIGN_PAGES = ['shape', 'interior', 'features', 'style', 'print'] as const;

const DESIGN_PAGE_OF: Readonly<Record<string, (typeof DESIGN_PAGES)[number]>> = {
  compartments: 'interior',
  scoop: 'interior',
  interiorFilletMm: 'interior',
  label: 'interior',
  knifeRest: 'interior',
  slotConfig: 'interior',
  dividerPieces: 'interior',
  inserts: 'interior',
  wallLabelSlots: 'interior',
  cutoutConfig: 'interior',
  walls: 'features',
  handles: 'features',
  pullTab: 'features',
  slide: 'features',
  lid: 'features',
  style: 'style',
  featureColors: 'style',
  floorPattern: 'style',
  wallPattern: 'style',
  textDefaults: 'style',
  surfaceText: 'style',
  gridUnitMm: 'print',
  heightUnitMm: 'print',
  splitConnectors: 'print',
  splitToFitBed: 'print',
};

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
  overhang: 'binDesigner.overhang.title',
  slant: 'binDesigner.slant.title',
  splitConnectors: 'binDesigner.splitConnectors',
  splitToFitBed: 'binDesigner.splitToFitBed',
};

/** A design setting by the panel's label, in the reader's language, or by its key in plain words. */
function designLabel(path: string, t: TFunction): string {
  const [key, ...rest] = path.split('.');
  const own = DESIGN_LABELS[key];
  return pathLabel(own === undefined ? named(key) : t(own), rest);
}

/** A design change's settings, grouped by the designer page that holds them. */
export function designRows(changes: readonly SettingDiff[], t: TFunction): SettingRowGroup[] {
  return groupRows(
    changes,
    DESIGN_PAGES,
    (key) => DESIGN_PAGE_OF[key] ?? 'shape',
    (path) => designLabel(path, t),
    (group) => t(`binDesigner.category.${group}`),
    t
  );
}
