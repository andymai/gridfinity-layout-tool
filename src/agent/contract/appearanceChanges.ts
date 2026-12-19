import { z } from 'zod';
import {
  APPEARANCE_SETTINGS,
  SETTINGS_CATALOG,
  catalogTakes,
} from '@/shared/schema/settingsCatalog';
import type { SettingsCatalogEntry } from '@/shared/schema/settingsCatalog';

/**
 * A browser act of the app door: the model proposes new appearance settings,
 * the app shows them while the card waits, and the reader applies them. They
 * are settings of this device, so they take no layout and no tool.
 */
export const PROPOSE_APPEARANCE_CHANGES = 'propose_appearance_changes';

export {
  ACCENT_COLORS,
  APPEARANCE_SETTINGS,
  CATALOG_PLACES,
  HALF_GRID_SETTING,
  LABS_SETTINGS,
  SETTINGS_CATALOG,
  SETTINGS_TABS,
  SPACE_MOUSE_SETTINGS,
  THEMES,
  UI_DENSITIES,
  USER_SETTINGS_PATHS,
  catalogEntry,
  catalogTakes,
  isLayoutDefault,
  isPreviewable,
  isSpaceMouseSetting,
  labsFeatureOf,
} from '@/shared/schema/settingsCatalog';
export type {
  AppearanceSetting,
  CatalogPlace,
  CatalogValues,
  HalfGridSetting,
  LabsSetting,
  PreviewableSetting,
  SettingsCatalogEntry,
  SettingsCatalogTab,
  SpaceMouseCatalogValues,
  SpaceMouseSetting,
  UserSettingsPath,
} from '@/shared/schema/settingsCatalog';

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
  "The app could not prepare these settings changes. Nothing changed. Tell the reader where to set them: Settings, on the General, Appearance, Accessibility, Print & material or Labs tab, or on the Defaults tab for what a new layout starts from. Half-grid mode is a switch in the layout editor's sidebar.";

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
  return `The reader applied the appearance changes (${JSON.stringify(summary)}). Appearance settings hold on this device only; print settings, the split mode and the default print bed follow the reader's account when they are signed in. New layouts start from the defaults; the open layout stays as it is. The Undo on the card in the panel reverts them; the app's Undo does not.`;
}
