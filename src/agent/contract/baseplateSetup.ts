import { z } from 'zod';
import { CONSTRAINTS } from '@/core/constants';
import { DESIGN_EXPORT_FORMATS } from '@/shared/plan/designLink';
import { settingChange } from './baseplateChanges';
import { splitPlanData } from './results';

export const BASEPLATE_SETUP_MAX_SETTINGS = 30;

const halfStep = (value: number): boolean => Number.isInteger(value * 2);
const gridSize = z
  .number()
  .min(CONSTRAINTS.GRID_MIN)
  .max(CONSTRAINTS.GRID_MAX)
  .refine(halfStep, 'Use whole or half grid units.');
const unit = z.enum(['mm', 'cm', 'in']);

const plateSetting = settingChange.extend({
  path: settingChange.shape.path.describe(
    'The setting, as the result lists it and BaseplateParams in the layout JSON Schema names it: a key such as paddingLeft, or a dotted path into an object such as screwHoles.diameter.'
  ),
  value: settingChange.shape.value.describe(
    'The new value, in the units that the schema names. null removes an optional setting, so it goes back to its default.'
  ),
});

export const baseplateSetupInput = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(CONSTRAINTS.NAME_MAX_LENGTH)
      .optional()
      .describe('The name of the layout that the link opens.'),
    drawer: z
      .object({ width: z.number().positive(), depth: z.number().positive(), unit })
      .strict()
      .optional()
      .describe(
        `The inside size of the drawer, as measured, from ${CONSTRAINTS.MEASURED_MM_MIN} to ${CONSTRAINTS.MEASURED_MM_MAX} mm on each side. The grid is the most whole units that fit, and the spare room becomes padding, half on each side. Give this or grid.`
      ),
    grid: z
      .object({ width: gridSize, depth: gridSize })
      .strict()
      .optional()
      .describe('The grid in units of 42 mm, whole or half, with no measurement.'),
    bed: z
      .object({ width: z.number().positive(), depth: z.number().positive().optional(), unit })
      .strict()
      .optional()
      .describe(
        `The print bed, from ${CONSTRAINTS.PRINT_BED_MM_MIN} to ${CONSTRAINTS.PRINT_BED_MM_MAX} mm on each side. Without a depth, the bed is square. ${CONSTRAINTS.PRINT_BED_MM_DEFAULT} mm square when not given.`
      ),
    set: z
      .array(plateSetting)
      .max(BASEPLATE_SETUP_MAX_SETTINGS)
      .default([])
      .describe(
        'The baseplate settings to change, in order, each as a path and a value. The result lists every setting with its value. Empty for the plate as the drawer gives it. A null value is refused for a setting that the result lists: give such a setting a value in its place.'
      ),
    exportFormat: z
      .enum(DESIGN_EXPORT_FORMATS)
      .optional()
      .describe(
        'Gives fileLink in the result when the server makes print files, for a person who wants the file to print: stl for each slicer, 3mf to open in a slicer as a project, step for CAD.'
      ),
  })
  .strict();
export type BaseplateSetupInput = z.infer<typeof baseplateSetupInput>;

const mm = z.number().describe('In mm.');
const gridUnits = z.number().describe('In grid units of 42 mm.');

export const baseplateSetupData = z.object({
  name: z.string(),
  grid: z.object({ width: gridUnits, depth: gridUnits }),
  drawerMm: z
    .object({ width: mm, depth: mm })
    .optional()
    .describe('The measured drawer, when the call gave one.'),
  plateMm: z
    .object({ width: mm, depth: mm })
    .describe('The footprint of the whole plate, with its padding.'),
  overDrawerMm: mm.describe(
    'How far the plate is past the measured drawer on its worst side. 0 when it fits or when there is no measurement.'
  ),
  bedMm: splitPlanData.shape.bedMm,
  outcome: splitPlanData.shape.outcome,
  pieces: splitPlanData.shape.pieces,
  columns: splitPlanData.shape.columns,
  rows: splitPlanData.shape.rows,
  bedLoads: splitPlanData.shape.bedLoads,
  overBed: splitPlanData.shape.overBed,
  changes: z
    .array(z.object({ path: z.string(), from: z.unknown(), to: z.unknown() }))
    .describe('The settings that moved, after the fit to the drawer. null is "not set".'),
  settings: z
    .record(z.string(), z.unknown())
    .describe('Every setting of the plate, as the baseplate generator stores it.'),
  link: z
    .string()
    .describe('Opens this setup on the baseplate page as a new layout. The link holds all of it.'),
  fileLink: z
    .string()
    .optional()
    .describe(
      "With exportFormat, when the server makes print files and each piece fits the bed: downloads the plate for 24 hours, as one file, or as a ZIP with a print guide when the plate prints as more than one part. The server makes it on the first open, which can take some minutes for a large plate, with the default print settings. The baseplate page of link uses the print settings of the person. A server on the person's own computer gives the path of the finished file here instead."
    ),
});
export type BaseplateSetupData = z.infer<typeof baseplateSetupData>;
