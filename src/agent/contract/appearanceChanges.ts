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

export const APPEARANCE_SETTINGS = [
  'theme',
  'accentColor',
  'uiDensity',
  'previewBackground',
] as const;
export type AppearanceSetting = (typeof APPEARANCE_SETTINGS)[number];

export const appearanceChange = z
  .object({
    path: z
      .enum(APPEARANCE_SETTINGS)
      .describe(
        'theme, accentColor (buttons and other controls), uiDensity (spacing and text size) or previewBackground (behind the model in the bin designer and baseplate 3D previews).'
      ),
    value: z
      .string()
      .max(16)
      .describe(
        `theme: ${THEMES.join(', ')}. accentColor: ${ACCENT_COLORS.join(', ')}. uiDensity: ${UI_DENSITIES.join(', ')}. previewBackground: theme (follows the theme) or a hex color such as #3d5a80.`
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
