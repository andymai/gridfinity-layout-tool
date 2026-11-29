import type { SettingDiff } from '@/agent/reader/baseplateChanges';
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

/** The panel's own label for a setting where it has one, or its key. */
export function settingLabel(path: string, t: TFunction): string {
  const [key, ...rest] = path.split('.');
  const own = `baseplate.${key}`;
  const label = t(own);
  const head = label === own ? key : label;
  return rest.length > 0 ? `${head} › ${rest.join(' › ')}` : head;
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

// A design setting's key in words: wallThickness › left reads "Wall thickness › left".
function designLabel(path: string): string {
  const [key, ...rest] = path.split('.');
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  const head = words.charAt(0).toUpperCase() + words.slice(1);
  return rest.length > 0 ? `${head} › ${rest.join(' › ')}` : head;
}

/** A design change's settings, grouped by the designer page that holds them. */
export function designRows(changes: readonly SettingDiff[], t: TFunction): SettingRowGroup[] {
  return groupRows(
    changes,
    DESIGN_PAGES,
    (key) => DESIGN_PAGE_OF[key] ?? 'shape',
    designLabel,
    (group) => t(`binDesigner.category.${group}`),
    t
  );
}
