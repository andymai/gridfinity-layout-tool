// Free of zod, so the startup code that shows a preview can read the catalog.
import type { FeatureId } from '@/core/labs';
import type { StartIn, UserSettings } from '@/core/store/settings.types';
import type { Locale } from '@/i18n/types';
import { PRINT_SETTINGS_CONSTRAINTS } from '@/shared/printSettings/printSettings';
import { SENSITIVITY_RANGE, SPEED_RANGE } from '@/shared/spacemouse/constants';
import { LENGTH_UNITS } from '@/shared/utils/lengthUnit';
import { LAYOUT_DEFAULT_BOUNDS } from './layoutDefaultBounds';

// SUPPORTED_LOCALES, in its order, which the agent server bundle may not import from i18n.
const LOCALE_NAMES = {
  en: 'English',
  de: 'Deutsch',
  nl: 'Nederlands',
  es: 'Español',
  'pt-BR': 'Português (Brasil)',
  fr: 'Français',
  it: 'Italiano',
  nb: 'Norsk bokmål',
  uk: 'Українська',
  sv: 'Svenska',
  ja: '日本語',
  pl: 'Polski',
  'zh-CN': '简体中文',
  cs: 'Čeština',
  ko: '한국어',
  ka: 'ქართული',
} as const satisfies Record<Locale, string>;

export const START_IN_LABELS = {
  last: 'settings.general.startIn.last',
  layout: 'toolSwitcher.layout',
  designer: 'toolSwitcher.binDesigner',
  baseplate: 'toolSwitcher.baseplateGenerator',
} as const satisfies Record<StartIn, string>;

export const THEMES = ['dark', 'light', 'system'] as const;
export const ACCENT_COLORS = ['amber', 'rose', 'fuchsia', 'emerald', 'sky', 'violet'] as const;
export const UI_DENSITIES = ['compact', 'default', 'comfortable'] as const;

/** The tabs of the Settings dialog, in its order (`TAB_DEFINITIONS` in the shell, which the contract may not import). */
export const SETTINGS_TABS = [
  'general',
  'appearance',
  'accessibility',
  'defaults',
  'print',
  'categories',
  'account',
  'privacy',
  'storage',
  'exports',
  'integrations',
  'labs',
] as const;
export type SettingsCatalogTab = (typeof SETTINGS_TABS)[number];

interface CatalogEntryBase {
  readonly path: string;
  readonly tab: SettingsCatalogTab;
  /** The i18n keys of the headings over the control, outermost first, where its label alone is vague. */
  readonly within?: readonly string[];
  /** True when the app can show the setting before Apply. */
  readonly previewable: boolean;
  /** What the setting does, when its name does not say it, for the tool's description. */
  readonly about?: string;
  /** A name that its control shows untranslated, such as a site's, which the card shows over `label`. */
  readonly name?: string;
}

interface UserSettingEntry extends CatalogEntryBase {
  /** The i18n key of the setting's control in Settings. An enum's values sit under it. */
  readonly label: string;
}

export type SettingsCatalogEntry =
  | (UserSettingEntry & {
      readonly kind: 'enum';
      readonly values: readonly string[];
      /** The i18n key of each value, where its control does not keep it under `label`. */
      readonly valueLabels?: Readonly<Record<string, string>>;
      /** Names that the card shows as they are, in no locale, as a language's own name. */
      readonly valueNames?: Readonly<Record<string, string>>;
    })
  | (UserSettingEntry & {
      readonly kind: 'number';
      readonly min: number;
      readonly max: number;
      readonly step: number;
      /** True when the store holds null as a value, unlike `unset`. */
      readonly nullable?: boolean;
      /** Present when null clears the setting, so the store holds no value for it. */
      readonly unset?: {
        /** The i18n key that the card shows for the cleared setting. */
        readonly label: string;
        /** What null means, for the tool's description. */
        readonly means: string;
      };
    })
  | (UserSettingEntry & { readonly kind: 'boolean' })
  | (UserSettingEntry & {
      readonly kind: 'string';
      readonly nullable: boolean;
      /** Words that the setting takes as they are. */
      readonly values: readonly string[];
      /** A free form that the setting also takes, in its stored form. */
      readonly format: 'hexColor' | 'currency' | null;
      /** The values in words, for the tool's description and its refusals. */
      readonly takes: string;
    })
  /** Kept in the Labs store, not `UserSettings`, and labelled with its feature card's name. */
  | (CatalogEntryBase & { readonly kind: 'labsFeature'; readonly feature: FeatureId });

// DEFAULT_STL_SEARCH_SITES, which the agent server bundle may not import from the store.
const stlSearchSite = <Id extends string>(id: Id, name: string) =>
  ({
    path: `stlSearchSites.${id}.enabled`,
    kind: 'boolean',
    tab: 'integrations',
    label: 'settings.stlSearch',
    name,
    previewable: false,
    about: `true lists ${name} in the STL search`,
  }) as const;

export const SETTINGS_CATALOG = [
  {
    path: 'startIn',
    kind: 'enum',
    // START_IN_OPTIONS, which the agent server bundle may not import from the store.
    values: ['last', 'layout', 'designer', 'baseplate'] satisfies readonly StartIn[],
    valueLabels: START_IN_LABELS,
    tab: 'general',
    label: 'settings.general.startIn',
    previewable: false,
    about: 'the tool that the app opens at launch; last is where the reader left off',
  },
  {
    path: 'locale',
    kind: 'enum',
    values: ['auto', ...Object.keys(LOCALE_NAMES)],
    valueLabels: { auto: 'settings.autoDetect' },
    valueNames: LOCALE_NAMES,
    tab: 'general',
    label: 'settings.language',
    previewable: false,
    about: "the language of the app; auto follows the browser's language",
  },
  {
    path: 'measureUnit',
    kind: 'enum',
    values: LENGTH_UNITS,
    tab: 'general',
    label: 'settings.measureUnit',
    previewable: false,
    about: 'the unit of the sizes that the app shows',
  },
  {
    path: 'showUpdateSummaries',
    kind: 'boolean',
    tab: 'general',
    label: 'settings.general.showUpdateSummaries',
    previewable: false,
    about: 'a short summary of what changed, after an app update',
  },
  {
    path: 'spaceMouse.enabled',
    kind: 'boolean',
    tab: 'general',
    label: 'settings.spacemouseEnable',
    within: ['settings.spacemouse'],
    previewable: false,
    about: 'navigation of the 3D previews with a 3Dconnexion SpaceMouse',
  },
  {
    path: 'spaceMouse.sensitivity',
    kind: 'number',
    ...SENSITIVITY_RANGE,
    tab: 'general',
    label: 'spacemouse.sensitivity',
    within: ['settings.spacemouse'],
    previewable: false,
    about: 'how far the view moves for a push of the puck, 1 by default',
  },
  {
    path: 'spaceMouse.translateSpeed',
    kind: 'number',
    ...SPEED_RANGE,
    tab: 'general',
    label: 'spacemouse.speed.translate',
    within: ['settings.spacemouse'],
    previewable: false,
    about: 'the pan and zoom speed, 1 by default',
  },
  {
    path: 'spaceMouse.rotateSpeed',
    kind: 'number',
    ...SPEED_RANGE,
    tab: 'general',
    label: 'spacemouse.speed.rotate',
    within: ['settings.spacemouse'],
    previewable: false,
    about: 'the orbit speed, 1 by default',
  },
  {
    path: 'spaceMouse.invert.panX',
    kind: 'boolean',
    tab: 'general',
    label: 'spacemouse.axis.panX',
    within: ['settings.spacemouse', 'spacemouse.invertAxes'],
    previewable: false,
    about: 'inverts the horizontal pan',
  },
  {
    path: 'spaceMouse.invert.panY',
    kind: 'boolean',
    tab: 'general',
    label: 'spacemouse.axis.panY',
    within: ['settings.spacemouse', 'spacemouse.invertAxes'],
    previewable: false,
    about: 'inverts the vertical pan',
  },
  {
    path: 'spaceMouse.invert.zoom',
    kind: 'boolean',
    tab: 'general',
    label: 'spacemouse.axis.zoom',
    within: ['settings.spacemouse', 'spacemouse.invertAxes'],
    previewable: false,
    about: 'inverts the zoom',
  },
  {
    path: 'spaceMouse.invert.orbitH',
    kind: 'boolean',
    tab: 'general',
    label: 'spacemouse.axis.orbitH',
    within: ['settings.spacemouse', 'spacemouse.invertAxes'],
    previewable: false,
    about: 'inverts the horizontal orbit',
  },
  {
    path: 'spaceMouse.invert.orbitV',
    kind: 'boolean',
    tab: 'general',
    label: 'spacemouse.axis.orbitV',
    within: ['settings.spacemouse', 'spacemouse.invertAxes'],
    previewable: false,
    about: 'inverts the vertical orbit',
  },
  {
    path: 'theme',
    kind: 'enum',
    values: THEMES,
    tab: 'appearance',
    label: 'settings.theme',
    previewable: true,
  },
  {
    path: 'accentColor',
    kind: 'enum',
    values: ACCENT_COLORS,
    tab: 'appearance',
    label: 'settings.accentColor',
    previewable: true,
    about: 'buttons and other controls',
  },
  {
    path: 'uiDensity',
    kind: 'enum',
    values: UI_DENSITIES,
    tab: 'appearance',
    label: 'settings.uiDensity',
    // It moves the whole panel, the card included, so it waits for Apply.
    previewable: false,
    about: 'spacing and text size',
  },
  {
    path: 'previewBackground',
    kind: 'string',
    nullable: false,
    values: ['theme'],
    format: 'hexColor',
    takes: 'theme, or a hex color such as #3d5a80',
    tab: 'appearance',
    label: 'settings.previewBackground',
    previewable: true,
    about: 'behind the model in the bin designer and baseplate 3D previews',
  },
  {
    path: 'reduceMotion',
    kind: 'boolean',
    tab: 'accessibility',
    label: 'settings.reduceMotion',
    previewable: false,
    about: 'fewer animations and transitions',
  },
  {
    path: 'highContrast',
    kind: 'boolean',
    tab: 'accessibility',
    label: 'settings.highContrast',
    previewable: false,
    about: 'stronger borders, focus rings and text contrast',
  },
  {
    path: 'distinguishCategoriesByPattern',
    kind: 'boolean',
    tab: 'accessibility',
    label: 'settings.categoryPatterns',
    previewable: false,
    about: 'a pattern on each category, so bins differ by more than color',
  },
  {
    path: 'defaultDrawerWidth',
    kind: 'number',
    ...LAYOUT_DEFAULT_BOUNDS.defaultDrawerWidth,
    tab: 'defaults',
    label: 'common.width',
    previewable: false,
    about: 'drawer width of a new layout, in grid units',
  },
  {
    path: 'defaultDrawerDepth',
    kind: 'number',
    ...LAYOUT_DEFAULT_BOUNDS.defaultDrawerDepth,
    tab: 'defaults',
    label: 'common.depth',
    previewable: false,
    about: 'drawer depth of a new layout, in grid units',
  },
  {
    path: 'defaultDrawerHeight',
    kind: 'number',
    ...LAYOUT_DEFAULT_BOUNDS.defaultDrawerHeight,
    tab: 'defaults',
    label: 'common.height',
    previewable: false,
    about: 'drawer height of a new layout, in height units',
  },
  {
    path: 'defaultLayerHeight',
    kind: 'number',
    ...LAYOUT_DEFAULT_BOUNDS.defaultLayerHeight,
    tab: 'defaults',
    label: 'settings.defaultLayerHeight',
    previewable: false,
    about: 'height of the first layer of a new layout, in height units',
  },
  {
    path: 'defaultGridUnitMm',
    kind: 'number',
    ...LAYOUT_DEFAULT_BOUNDS.defaultGridUnitMm,
    tab: 'defaults',
    label: 'settings.defaultGridUnit',
    previewable: false,
    about: 'grid unit of a new layout, in mm',
  },
  {
    path: 'defaultPrintBedSize',
    kind: 'number',
    ...LAYOUT_DEFAULT_BOUNDS.defaultPrintBedSize,
    tab: 'defaults',
    label: 'printBedInput.widthAriaLabel',
    previewable: false,
    about: 'print bed width of a new layout, in mm',
  },
  {
    path: 'defaultPrintBedDepth',
    kind: 'number',
    ...LAYOUT_DEFAULT_BOUNDS.defaultPrintBedDepth,
    unset: { label: 'askAi.appearance.squareBed', means: 'a square bed, as deep as it is wide' },
    tab: 'defaults',
    label: 'printBedInput.depthAriaLabel',
    previewable: false,
    about: 'print bed depth of a new layout, in mm',
  },
  {
    path: 'printSettings.currency',
    kind: 'string',
    nullable: true,
    values: [],
    format: 'currency',
    takes: 'an ISO 4217 currency code, such as GBP',
    tab: 'print',
    label: 'settings.currency',
    previewable: false,
    about: "of the print cost estimates; null follows the reader's region",
  },
  {
    path: 'printSettings.filamentCostPerKg',
    kind: 'number',
    nullable: true,
    min: PRINT_SETTINGS_CONSTRAINTS.COST_MIN,
    max: PRINT_SETTINGS_CONSTRAINTS.COST_MAX,
    step: PRINT_SETTINGS_CONSTRAINTS.COST_STEP,
    tab: 'print',
    label: 'settings.filamentCostPerKg',
    previewable: false,
    about: 'per kilogram, in the currency; null for a typical price',
  },
  {
    path: 'printSettings.layerHeightMm',
    kind: 'number',
    min: PRINT_SETTINGS_CONSTRAINTS.LAYER_HEIGHT_MIN,
    max: PRINT_SETTINGS_CONSTRAINTS.LAYER_HEIGHT_MAX,
    step: PRINT_SETTINGS_CONSTRAINTS.LAYER_HEIGHT_STEP,
    tab: 'print',
    label: 'settings.printLayerHeight',
    previewable: false,
    about: 'in mm',
  },
  {
    path: 'printSettings.infillPercent',
    kind: 'number',
    min: PRINT_SETTINGS_CONSTRAINTS.INFILL_MIN,
    max: PRINT_SETTINGS_CONSTRAINTS.INFILL_MAX,
    step: PRINT_SETTINGS_CONSTRAINTS.INFILL_STEP,
    tab: 'print',
    label: 'settings.infillPercent',
    previewable: false,
    about: 'in percent',
  },
  {
    path: 'printSettings.nozzleSizeMm',
    kind: 'number',
    min: PRINT_SETTINGS_CONSTRAINTS.NOZZLE_SIZE_MIN,
    max: PRINT_SETTINGS_CONSTRAINTS.NOZZLE_SIZE_MAX,
    step: PRINT_SETTINGS_CONSTRAINTS.NOZZLE_SIZE_STEP,
    tab: 'print',
    label: 'settings.nozzleSize',
    previewable: false,
    about: 'in mm',
  },
  {
    path: 'printSettings.maxPrintHeightMm',
    kind: 'number',
    min: PRINT_SETTINGS_CONSTRAINTS.MAX_PRINT_HEIGHT_MIN,
    max: PRINT_SETTINGS_CONSTRAINTS.MAX_PRINT_HEIGHT_MAX,
    // The controls step by 10 mm but take any whole mm typed, such as 256.
    step: 1,
    tab: 'print',
    label: 'baseplate.maxPrintHeight',
    previewable: false,
    about:
      "the printer's build height in mm; it caps how many plates a stacked baseplate print puts in one tower",
  },
  {
    path: 'splitMode',
    kind: 'enum',
    values: ['equal', 'gridLines'],
    tab: 'print',
    label: 'splitMode.label',
    valueLabels: { equal: 'splitMode.equal', gridLines: 'splitMode.gridLines' },
    previewable: false,
    about: 'how a bin larger than the print bed is cut',
  },
  stlSearchSite('printables', 'Printables'),
  stlSearchSite('makerworld', 'MakerWorld'),
  stlSearchSite('thangs', 'Thangs'),
  {
    path: 'labs.show_generation_perf',
    kind: 'labsFeature',
    feature: 'show_generation_perf',
    tab: 'labs',
    previewable: false,
    about: 'an overlay of generation timings in the bin designer',
  },
  {
    path: 'labs.sliding_tray',
    kind: 'labsFeature',
    feature: 'sliding_tray',
    tab: 'labs',
    previewable: false,
    about: 'a rail on a bin, with a tray that slides along it, in the bin designer',
  },
  {
    path: 'labs.places',
    kind: 'labsFeature',
    feature: 'places',
    tab: 'labs',
    previewable: false,
    about: 'what each bin holds, found in any layout from the command palette',
  },
] as const satisfies readonly SettingsCatalogEntry[];

type CatalogEntries = (typeof SETTINGS_CATALOG)[number];
export type AppearanceSetting = CatalogEntries['path'];
export type PreviewableSetting = Extract<CatalogEntries, { readonly previewable: true }>['path'];
export type LabsSetting = Extract<CatalogEntries, { readonly kind: 'labsFeature' }>['path'];

export const APPEARANCE_SETTINGS = SETTINGS_CATALOG.map((entry) => entry.path) as [
  AppearanceSetting,
  ...AppearanceSetting[],
];

const isLabsEntry = (
  entry: CatalogEntries
): entry is Extract<CatalogEntries, { readonly kind: 'labsFeature' }> =>
  entry.kind === 'labsFeature';

export const LABS_SETTINGS: readonly LabsSetting[] = SETTINGS_CATALOG.filter(isLabsEntry).map(
  (entry) => entry.path
);
const isLabsSetting = (path: string): path is LabsSetting =>
  (LABS_SETTINGS as readonly string[]).includes(path);

export const labsFeatureOf = (path: LabsSetting): FeatureId => {
  const entry = SETTINGS_CATALOG.filter(isLabsEntry).find((candidate) => candidate.path === path);
  if (entry === undefined) throw new Error(`No Labs feature for ${path}`);
  return entry.feature;
};

/** The catalog's settings that live in the SpaceMouse store, not in `UserSettings`. */
export const SPACE_MOUSE_PREFIX = 'spaceMouse.';
type SpaceMouseEntries = Extract<CatalogEntries, { readonly path: `spaceMouse.${string}` }>;
export type SpaceMouseSetting = SpaceMouseEntries['path'];
export type UserSettingsPath = Exclude<AppearanceSetting, SpaceMouseSetting | LabsSetting>;
export type SpaceMouseCatalogValues = {
  readonly [E in SpaceMouseEntries as E['path']]: E extends { readonly kind: 'number' }
    ? number
    : boolean;
};

export const isSpaceMouseSetting = (path: string): path is SpaceMouseSetting =>
  path.startsWith(SPACE_MOUSE_PREFIX);

export const USER_SETTINGS_PATHS = APPEARANCE_SETTINGS.filter(
  (path): path is UserSettingsPath => !isSpaceMouseSetting(path) && !isLabsSetting(path)
);
export const SPACE_MOUSE_SETTINGS = APPEARANCE_SETTINGS.filter(isSpaceMouseSetting);

/** The catalog's values by path. A site that the STL search list lacks reads undefined. */
export type UserCatalogValues = {
  readonly [P in UserSettingsPath]: P extends keyof UserSettings
    ? UserSettings[P]
    : P extends `printSettings.${infer K extends keyof UserSettings['printSettings']}`
      ? UserSettings['printSettings'][K]
      : boolean | undefined;
};
export type CatalogValues = UserCatalogValues & SpaceMouseCatalogValues;

const SITE_PATH = /^stlSearchSites\.(.+)\.enabled$/;
const siteIdOf = (path: string): string | null => SITE_PATH.exec(path)?.[1] ?? null;

const settingKeyOf = (path: UserSettingsPath): keyof UserSettings =>
  path.split('.')[0] as keyof UserSettings;

export const CATALOG_KEYS: readonly (keyof UserSettings)[] = [
  ...new Set(USER_SETTINGS_PATHS.map(settingKeyOf)),
];

function userCatalogValues(settings: UserSettings): UserCatalogValues {
  return Object.fromEntries(
    USER_SETTINGS_PATHS.map((path) => {
      const site = siteIdOf(path);
      return [
        path,
        site === null
          ? catalogSettingOf(settings, path)
          : settings.stlSearchSites.find((candidate) => candidate.id === site)?.enabled,
      ];
    })
  ) as UserCatalogValues;
}

export const catalogValues = (
  settings: UserSettings,
  spaceMouse: SpaceMouseCatalogValues
): CatalogValues => ({ ...userCatalogValues(settings), ...spaceMouse });

/**
 * The settings write that gives each path of `values` its value. A site is found by its id.
 * A nested path writes its whole parent object, built on `settings`. SpaceMouse paths are
 * left out: they belong to their own store.
 */
export function catalogPatch(
  settings: UserSettings,
  values: Partial<Record<AppearanceSetting, unknown>>
): Partial<UserSettings> {
  const current = userCatalogValues(settings);
  const patch: Record<string, unknown> = {};
  let sites = settings.stlSearchSites;
  for (const path of USER_SETTINGS_PATHS) {
    const value = values[path];
    if (!Object.hasOwn(values, path) || value === current[path]) continue;
    const site = siteIdOf(path);
    if (site === null) {
      const [head, leaf] = path.split('.') as [keyof UserSettings, string | undefined];
      patch[head] =
        leaf === undefined
          ? value
          : { ...((patch[head] ?? settings[head]) as object), [leaf]: value };
    } else if (typeof value === 'boolean' && current[path] !== undefined) {
      sites = sites.map((candidate) =>
        candidate.id === site ? { ...candidate, enabled: value } : candidate
      );
      patch.stlSearchSites = sites;
    }
  }
  return patch;
}

const PREVIEWABLE: ReadonlySet<string> = new Set(
  SETTINGS_CATALOG.filter((entry: SettingsCatalogEntry) => entry.previewable).map(
    (entry) => entry.path
  )
);

export const isPreviewable = (path: string): path is PreviewableSetting => PREVIEWABLE.has(path);

/** A setting that only a new layout starts from, so a change leaves the open layout as it is. */
export const isLayoutDefault = (path: string): boolean =>
  SETTINGS_CATALOG.some(
    (entry: SettingsCatalogEntry) => entry.path === path && entry.tab === 'defaults'
  );

export function catalogEntry(path: AppearanceSetting): SettingsCatalogEntry {
  const entry = SETTINGS_CATALOG.find((candidate) => candidate.path === path);
  if (entry === undefined) throw new Error(`No catalog entry for ${path}`);
  return entry;
}

function catalogSettingOf(settings: object, path: AppearanceSetting): unknown {
  let value: unknown = settings;
  for (const key of path.split('.')) {
    value =
      typeof value === 'object' && value !== null && Object.hasOwn(value, key)
        ? (value as Readonly<Record<string, unknown>>)[key]
        : undefined;
  }
  return value;
}

export function catalogTakes(entry: SettingsCatalogEntry): string {
  switch (entry.kind) {
    case 'enum':
      return entry.values.join(', ');
    case 'number': {
      const range = `a number from ${entry.min} to ${entry.max}, in steps of ${entry.step}`;
      if (entry.unset !== undefined) return `${range}, or null for ${entry.unset.means}`;
      return entry.nullable === true ? `${range}, or null` : range;
    }
    case 'boolean':
    case 'labsFeature':
      return 'true or false';
    case 'string':
      return entry.nullable ? `${entry.takes}, or null` : entry.takes;
  }
}
