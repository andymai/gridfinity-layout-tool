// Free of zod, so the startup code that shows a preview can read the catalog.
import type { FeatureId } from '@/core/labs';
import type { StartIn } from '@/core/store/settings.types';
import { LENGTH_UNITS } from '@/shared/utils/lengthUnit';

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
  /** True when the app can show the setting before Apply. */
  readonly previewable: boolean;
  /** What the setting does, when its name does not say it, for the tool's description. */
  readonly about?: string;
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
    })
  | (UserSettingEntry & {
      readonly kind: 'number';
      readonly min: number;
      readonly max: number;
      readonly step: number;
    })
  | (UserSettingEntry & { readonly kind: 'boolean' })
  | (UserSettingEntry & {
      readonly kind: 'string';
      readonly nullable: boolean;
      /** Words that the setting takes as they are. */
      readonly values: readonly string[];
      /** A free form that the setting also takes, in its stored form. */
      readonly format: 'hexColor' | null;
      /** The values in words, for the tool's description and its refusals. */
      readonly takes: string;
    })
  /** A Labs switch: true or false, kept in the Labs store, under its feature card's name. */
  | (CatalogEntryBase & { readonly kind: 'labsFeature'; readonly feature: FeatureId });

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
/** The catalog settings that live in `UserSettings`. */
export type UserSetting = Exclude<AppearanceSetting, LabsSetting>;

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
export const USER_SETTINGS: readonly UserSetting[] = SETTINGS_CATALOG.flatMap((entry) =>
  isLabsEntry(entry) ? [] : [entry.path]
);

export const labsFeatureOf = (path: LabsSetting): FeatureId => {
  const entry = SETTINGS_CATALOG.filter(isLabsEntry).find((candidate) => candidate.path === path);
  if (entry === undefined) throw new Error(`No Labs feature for ${path}`);
  return entry.feature;
};

const PREVIEWABLE: ReadonlySet<string> = new Set(
  SETTINGS_CATALOG.filter((entry: SettingsCatalogEntry) => entry.previewable).map(
    (entry) => entry.path
  )
);

export const isPreviewable = (path: string): path is PreviewableSetting => PREVIEWABLE.has(path);

export function catalogEntry(path: AppearanceSetting): SettingsCatalogEntry {
  const entry = SETTINGS_CATALOG.find((candidate) => candidate.path === path);
  if (entry === undefined) throw new Error(`No catalog entry for ${path}`);
  return entry;
}

export function catalogTakes(entry: SettingsCatalogEntry): string {
  switch (entry.kind) {
    case 'enum':
      return entry.values.join(', ');
    case 'number':
      return `a number from ${entry.min} to ${entry.max}, in steps of ${entry.step}`;
    case 'boolean':
    case 'labsFeature':
      return 'true or false';
    case 'string':
      return entry.nullable ? `${entry.takes}, or null` : entry.takes;
  }
}
