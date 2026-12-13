import { z } from 'zod';

/**
 * A browser act of the app door: the model proposes new appearance settings,
 * the app shows them while the card waits, and the reader applies them. They
 * are settings of this device, so they take no layout and no tool.
 */
export const PROPOSE_APPEARANCE_CHANGES = 'propose_appearance_changes';

export const THEMES = ['dark', 'light', 'system'] as const;
export const ACCENT_COLORS = ['amber', 'rose', 'fuchsia', 'emerald', 'sky', 'violet'] as const;
export const UI_DENSITIES = ['compact', 'default', 'comfortable'] as const;

/** The tab ids of the Settings dialog (`SettingsTabId` in the shell, which the contract may not import). */
export type SettingsCatalogTab =
  | 'general'
  | 'appearance'
  | 'accessibility'
  | 'defaults'
  | 'print'
  | 'categories'
  | 'account'
  | 'privacy'
  | 'storage'
  | 'exports'
  | 'integrations'
  | 'labs';

interface CatalogEntryBase {
  readonly path: string;
  readonly tab: SettingsCatalogTab;
  /** True when the app can show the setting before Apply. */
  readonly previewable: boolean;
  /** What the setting does, when its name does not say it, for the tool's description. */
  readonly about?: string;
}

export type SettingsCatalogEntry =
  | (CatalogEntryBase & { readonly kind: 'enum'; readonly values: readonly string[] })
  | (CatalogEntryBase & {
      readonly kind: 'number';
      readonly min: number;
      readonly max: number;
      readonly step: number;
    })
  | (CatalogEntryBase & { readonly kind: 'boolean' })
  | (CatalogEntryBase & {
      readonly kind: 'string';
      readonly nullable: boolean;
      /** Words that the setting takes as they are. */
      readonly values: readonly string[];
      /** A free form that the setting also takes, in its stored form. */
      readonly format: 'hexColor' | null;
      /** The values in words, for the tool's description and its refusals. */
      readonly takes: string;
    });

export const SETTINGS_CATALOG = [
  { path: 'theme', kind: 'enum', values: THEMES, tab: 'appearance', previewable: true },
  {
    path: 'accentColor',
    kind: 'enum',
    values: ACCENT_COLORS,
    tab: 'appearance',
    previewable: true,
    about: 'buttons and other controls',
  },
  {
    path: 'uiDensity',
    kind: 'enum',
    values: UI_DENSITIES,
    tab: 'appearance',
    previewable: true,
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
    previewable: true,
    about: 'behind the model in the bin designer and baseplate 3D previews',
  },
] as const satisfies readonly SettingsCatalogEntry[];

export type AppearanceSetting = (typeof SETTINGS_CATALOG)[number]['path'];

export const APPEARANCE_SETTINGS = SETTINGS_CATALOG.map((entry) => entry.path) as [
  AppearanceSetting,
  ...AppearanceSetting[],
];

export function catalogEntry(path: AppearanceSetting): SettingsCatalogEntry {
  const entry = SETTINGS_CATALOG.find((candidate) => candidate.path === path);
  if (entry === undefined) throw new Error(`No catalog entry for ${path}`);
  return entry;
}

/** The values that an entry takes, in words, for the tool's description and its refusals. */
export function catalogTakes(entry: SettingsCatalogEntry): string {
  switch (entry.kind) {
    case 'enum':
      return entry.values.join(', ');
    case 'number':
      return `a number from ${entry.min} to ${entry.max}, in steps of ${entry.step}`;
    case 'boolean':
      return 'true or false';
    case 'string':
      return entry.nullable ? `${entry.takes}, or null` : entry.takes;
  }
}

const orList = (items: readonly string[]): string =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} or ${items.at(-1)}`;

export const appearanceChange = z
  .object({
    path: z
      .enum(APPEARANCE_SETTINGS)
      .describe(
        `${orList(
          SETTINGS_CATALOG.map((entry: SettingsCatalogEntry) =>
            entry.about === undefined ? entry.path : `${entry.path} (${entry.about})`
          )
        )}.`
      ),
    value: z
      .union([z.string().max(16), z.number(), z.boolean(), z.null()])
      .describe(
        SETTINGS_CATALOG.map(
          (entry: SettingsCatalogEntry) => `${entry.path}: ${catalogTakes(entry)}.`
        ).join(' ')
      ),
  })
  .strict();
export type AppearanceChange = z.infer<typeof appearanceChange>;

export const proposeAppearanceChangesInput = z
  .object({
    summary: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .describe(
        'One short sentence that says what the changes do, in the language of the reply. The panel shows it.'
      ),
    set: z
      .array(appearanceChange)
      .min(1)
      .max(APPEARANCE_SETTINGS.length)
      .describe('The settings to change, each one once.'),
  })
  .strict();
export type ProposeAppearanceChangesInput = z.infer<typeof proposeAppearanceChangesInput>;

/** What the browser sends back for appearance changes that the reader saw. */
export const proposeAppearanceChangesData = z.discriminatedUnion('outcome', [
  z
    .object({
      outcome: z.literal('applied'),
      /** The settings changed in this tab, but the browser refused to save them. */
      unsaved: z.literal(true).optional(),
    })
    .strict(),
  z
    .object({
      outcome: z.literal('refused'),
      /** The setting that the app refused, or null for the changes as a whole. */
      path: z.string().max(120).nullable(),
      reason: z.string().max(400),
    })
    .strict(),
]);
export type ProposeAppearanceChangesData = z.infer<typeof proposeAppearanceChangesData>;

export const APPEARANCE_CHANGES_DECLINED =
  'The reader chose not to apply these appearance changes, so the settings did not change. Do not propose them again in this answer.';
export const APPEARANCE_CHANGES_UNAVAILABLE =
  'The app could not prepare these appearance changes. Nothing changed. Tell the reader where to set them: Settings, on the Appearance tab.';

export function formatProposeAppearanceChanges(
  data: ProposeAppearanceChangesData,
  summary: string
): string {
  if (data.outcome === 'refused') {
    const where = data.path === null ? 'the changes' : `the change to ${JSON.stringify(data.path)}`;
    return `The app refused ${where}: ${JSON.stringify(data.reason)}. Nothing changed. Fix the changes and call propose_appearance_changes again, or tell the reader what stops them.`;
  }
  if (data.unsaved === true) {
    return `The reader applied the appearance changes (${JSON.stringify(summary)}), and the app shows them, but the browser refused to save them, so a reload loses them. Tell the reader that their browser storage is full or blocked.`;
  }
  return `The reader applied the appearance changes (${JSON.stringify(summary)}). They hold on this device only. The Undo on the card in the panel reverts them; the app's Undo does not.`;
}
