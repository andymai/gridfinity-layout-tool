import { z } from 'zod';
import { CONSTRAINTS } from '@/core/constants';
import { changeChecks, formatChangeFindings } from './checks';
import { isBoundedJson } from './designReader';

/**
 * A browser act of the app door: the model proposes new baseplate settings
 * for the reader's open layout, the baseplate page previews them, and the
 * reader applies them as one edit that one Undo reverts.
 */
export { PROPOSE_BASEPLATE_CHANGES } from './toolNames';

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

const PLATE_CENTERS = ['equalMargins', 'wholeCells'] as const;
export type PlateCenter = (typeof PLATE_CENTERS)[number];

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
      .max(30)
      .optional()
      .describe(
        'The settings to change, in order. A later change sees the earlier ones. Leave it out when center is the whole change.'
      ),
    center: z
      .enum(PLATE_CENTERS)
      .optional()
      .describe(
        'Centers the grid after the changes in set. equalMargins makes the margins on opposite sides equal and keeps the size of the plate. wholeCells also drops the half cells and gives their room to the margins.'
      ),
  })
  .strict()
  .refine(({ set, center }) => center !== undefined || (set !== undefined && set.length > 0), {
    message: 'set: give at least one setting, or give center.',
  });
export type ProposeBaseplateChangesInput = z.infer<typeof proposeBaseplateChangesInput>;

const cells = z.number().positive().max(CONSTRAINTS.GRID_MAX);
const marginMm = z.number().min(0).max(100);

const wholeCellGrid = z
  .object({
    width: cells,
    depth: cells,
    sideMm: marginMm,
    endMm: marginMm,
    stashed: z.number().int().min(0).max(100_000),
  })
  .strict();
/** The grid that center wholeCells would give, for a grid that keeps a half cell. */
export type WholeCellGrid = z.infer<typeof wholeCellGrid>;

const plateSizeMm = z.number().min(0).max(100_000);
const plateParts = z.number().int().min(0).max(100_000);

const plateFacts = z
  .object({
    widthMm: plateSizeMm,
    depthMm: plateSizeMm,
    pieces: plateParts,
    rails: plateParts,
  })
  .strict();
export type PlateFacts = z.infer<typeof plateFacts>;

const plateChange = z
  .object({
    before: plateFacts,
    after: plateFacts,
    cornerMagnets: z.literal(true).optional(),
    wholeCellsIdle: z.literal(true).optional(),
  })
  .strict();
export type PlateChange = z.infer<typeof plateChange>;

/** What the browser sends back for baseplate changes that the reader saw. */
export const proposeBaseplateChangesData = z.discriminatedUnion('outcome', [
  z
    .object({
      outcome: z.literal('applied'),
      wholeCells: wholeCellGrid.optional(),
      plate: plateChange.optional(),
      ...changeChecks,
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
export type ProposeBaseplateChangesData = z.infer<typeof proposeBaseplateChangesData>;

export const BASEPLATE_CHANGES_DECLINED =
  'The reader chose not to apply these baseplate changes, so the baseplate did not change. Do not propose them again in this answer.';
export const BASEPLATE_CHANGES_UNAVAILABLE =
  'The app could not prepare these baseplate changes: the reader has no layout of their own open, for example a plan or a shared layout on screen. Nothing changed. Such a layout takes changes after the reader saves it to their layouts.';

export function wholeCellsText({ width, depth, sideMm, endMm, stashed }: WholeCellGrid): string {
  const stash =
    stashed === 0 ? '' : `, and ${stashed} ${stashed === 1 ? 'bin goes' : 'bins go'} to the stash`;
  return `The grid ends in a half cell, so it can still look off-center. Without the half cell it is ${width} × ${depth}, with ${sideMm} mm left and right and ${endMm} mm front and back${stash}. Offer that to the reader: center wholeCells.`;
}

const plateSizeText = ({ widthMm, depthMm }: PlateFacts): string => `${widthMm} × ${depthMm} mm`;

function piecesText({ pieces, rails }: PlateFacts): string {
  const railsText =
    rails === 0 ? '' : ` and ${rails} detached margin ${rails === 1 ? 'rail' : 'rails'}`;
  return `${pieces} ${pieces === 1 ? 'piece' : 'pieces'}${railsText}`;
}

function plateChangeText({ before, after, cornerMagnets, wholeCellsIdle }: PlateChange): string {
  const size = plateSizeText(after);
  const sizeBefore = plateSizeText(before);
  const pieces = piecesText(after);
  const piecesBefore = piecesText(before);
  return [
    size === sizeBefore
      ? ` The width and depth of the plate did not change: ${size}.`
      : ` The plate is now ${size}, and before the change it was ${sizeBefore}.`,
    pieces === piecesBefore
      ? ` The number of pieces to print did not change: ${pieces}.`
      : ` On this print bed it now has ${pieces} to print, and before the change it had ${piecesBefore}.`,
    cornerMagnets ? ' Every whole pocket now has a magnet hole in each corner.' : '',
    wholeCellsIdle
      ? ' wholeCellsOnly changes nothing on this plate now, because the plate has no drawer shape and no large corner radius. It drops the pockets that a drawer shape or a large corner radius cuts, and it does nothing to half cells.'
      : '',
  ].join('');
}

export function formatProposeBaseplateChanges(
  data: ProposeBaseplateChangesData,
  summary: string
): string {
  if (data.outcome === 'refused') {
    const where = data.path === null ? 'the changes' : `the change to ${JSON.stringify(data.path)}`;
    return `The app refused ${where}: ${JSON.stringify(data.reason)}. Nothing changed. Fix the changes and call propose_baseplate_changes again, or tell the reader what stops them.`;
  }
  return `The reader applied the baseplate changes (${JSON.stringify(summary)}). One Undo in the app reverts all of them.${data.wholeCells === undefined ? '' : ` The margins of the grid are equal now. ${wholeCellsText(data.wholeCells)}`}${data.plate === undefined ? '' : plateChangeText(data.plate)}${formatChangeFindings(data)}`;
}
