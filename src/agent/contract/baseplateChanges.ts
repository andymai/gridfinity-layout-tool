import { z } from 'zod';
import { changeChecks, formatChangeFindings } from './checks';
import { isBoundedJson } from './designReader';

/**
 * A browser act of the app door: the model proposes new baseplate settings
 * for the reader's open layout, the baseplate page previews them, and the
 * reader applies them as one edit that one Undo reverts.
 */
export const PROPOSE_BASEPLATE_CHANGES = 'propose_baseplate_changes';

export const SETTING_PATH = /^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z0-9]+)*$/;

export const settingChange = z
  .object({
    path: z
      .string()
      .max(120)
      .regex(SETTING_PATH)
      .describe(
        'The setting, as read_my_baseplate names it: a key such as paddingLeft, or a dotted path into an object such as screwHoles.diameter.'
      ),
    value: z
      .unknown()
      .refine(
        (value) => value !== undefined && isBoundedJson(value, 0),
        'A plain JSON value: finite numbers, short texts, short lists, no __proto__, constructor or prototype key.'
      )
      .describe(
        'The new value, in the units that read_my_baseplate names. null removes an optional setting, so it goes back to its default.'
      ),
  })
  .strict();
export type SettingChange = z.infer<typeof settingChange>;

export const MAX_SETTING_CHANGES = 40;

export const proposeBaseplateChangesInput = z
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
      .array(settingChange)
      .min(1)
      .max(30)
      .describe('The settings to change, in order. A later change sees the earlier ones.'),
  })
  .strict();
export type ProposeBaseplateChangesInput = z.infer<typeof proposeBaseplateChangesInput>;

/** What the browser sends back for baseplate changes that the reader saw. */
export const proposeBaseplateChangesData = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('applied'), ...changeChecks }).strict(),
  z
    .object({
      outcome: z.literal('refused'),
      /** The setting that the app refused, or null for the changes as a whole. */
      path: z.string().max(120).nullable(),
      reason: z.string().max(400),
    })
    .strict(),
]);
export type ProposeBaseplateChangesData = z.infer<typeof proposeBaseplateChangesData>;

export const BASEPLATE_CHANGES_DECLINED =
  'The reader chose not to apply these baseplate changes, so the baseplate did not change. Do not propose them again in this answer.';
export const BASEPLATE_CHANGES_UNAVAILABLE =
  'The app could not prepare these baseplate changes: the reader has no layout of their own open, for example a plan or a shared layout on screen. Nothing changed. Such a layout takes changes after the reader saves it to their layouts.';

export function formatProposeBaseplateChanges(
  data: ProposeBaseplateChangesData,
  summary: string
): string {
  if (data.outcome === 'refused') {
    const where = data.path === null ? 'the changes' : `the change to ${JSON.stringify(data.path)}`;
    return `The app refused ${where}: ${JSON.stringify(data.reason)}. Nothing changed. Fix the changes and call propose_baseplate_changes again, or tell the reader what stops them.`;
  }
  return `The reader applied the baseplate changes (${JSON.stringify(summary)}). One Undo in the app reverts all of them.${formatChangeFindings(data)}`;
}
