import type { z } from 'zod';
import { openExportInput } from '../contract/openExport';
import type { EXPORT_FORMATS, ExportKind, OpenExportData } from '../contract/openExport';

export type ExportFormat = (typeof EXPORT_FORMATS)[number];

type ExportInput = z.infer<typeof openExportInput>;
export type SizeRanges = Required<NonNullable<ExportInput['sizes']>>;
type SizeRange = SizeRanges['width'];

export interface SizePlan {
  readonly bins: number;
  readonly turned: number;
  readonly unbuildable: number;
  readonly cut: number;
}

interface AxisLimits {
  readonly min: number;
  readonly max: number;
  /** Each of from, to and step is a multiple of it. */
  readonly grain: number;
}

export interface SizeFacts {
  readonly height: number;
  readonly side: AxisLimits;
  readonly tall: AxisLimits;
  readonly flat: boolean;
  readonly maxSizes: number;
  readonly count: (ranges: SizeRanges) => number;
  readonly plan: (ranges: SizeRanges, format: ExportFormat) => SizePlan;
}

/** What the export window of the open bin design offers, as the designer has it now. */
export interface ExportFacts {
  readonly name: string;
  /** The format that the design last used, which the window opens with. */
  readonly savedFormat: ExportFormat;
  /** The design prints in more than one color, which only 3MF carries. */
  readonly colors: boolean;
  /** The design has pockets from mesh files, which STEP cannot carry. */
  readonly imprints: boolean;
  readonly plates: number;
  /** Null when the window offers no split box, else the box's own choice. */
  readonly splitByDefault: boolean | null;
  readonly sizes: SizeFacts;
}

export interface DesignsExportFacts {
  readonly names: ReadonlyMap<string, string>;
  readonly openingFormat: (ids: readonly string[]) => ExportFormat;
  readonly plan: (
    ids: readonly string[],
    format: ExportFormat
  ) => { readonly ready: number; readonly skipped: number };
}

/** What the export window of the open layout's ZIP offers. */
export interface LayoutExportFacts {
  readonly name: string;
  /** Phones show no layout export window. */
  readonly windowShown: boolean;
  /** The bins that link to a saved design, which the ZIP holds. */
  readonly bins: number;
  readonly skipped: number;
}

interface OverBedPiece {
  readonly label: string;
  readonly overWidthMm: number;
  readonly overDepthMm: number;
}

/** What the baseplate page's export window offers, as the page plans the plate now. */
export interface BaseplateExportFacts {
  readonly name: string;
  readonly savedFormat: ExportFormat;
  /** The plate is larger than the print bed, so the planner splits it. */
  readonly split: boolean;
  /** The split box's own choice. */
  readonly splitChoice: boolean;
  /** Vertical stack is on, which STL and 3MF print as towers. */
  readonly stack: boolean;
  readonly overBed: readonly OverBedPiece[];
}

export interface PlannedExport {
  readonly kind: ExportKind;
  readonly name: string;
  readonly format: ExportFormat;
  readonly split: boolean | null;
  readonly plates?: number;
  readonly bins?: number;
  readonly skipped?: number;
  readonly stacked?: true;
  readonly sizes?: SizeRanges & SizePlan;
  readonly designs?: number;
  readonly designIds?: readonly string[];
}

export type PreparedExport =
  | { readonly kind: 'ready'; readonly export: PlannedExport }
  | { readonly kind: 'refused'; readonly data: OpenExportData };

const refused = (reason: string): PreparedExport => ({
  kind: 'refused',
  data: { outcome: 'refused', reason: reason.slice(0, 400) },
});

function formatProblem(facts: ExportFacts, format: ExportFormat): string | null {
  if (facts.colors && format !== '3mf') {
    return `The design prints in more than one color, which only 3MF carries. The export window offers 3MF only. Use format 3mf.`;
  }
  if (facts.imprints && format === 'step') {
    return 'The design has pockets from mesh files, which STEP cannot carry. Use format 3mf or stl.';
  }
  return null;
}

/** The format that the window opens with: it moves off a format that the design cannot take. */
function openingFormat(facts: ExportFacts): ExportFormat {
  if (facts.colors && facts.savedFormat !== '3mf') return '3mf';
  if (facts.imprints && facts.savedFormat === 'step') return 'stl';
  return facts.savedFormat;
}

const ELSEWHERE: Record<ExportKind, string> = {
  design:
    'The reader is not in the bin designer, where the export window is. Open the design with manage_item, and call open_export after the reader applies that.',
  labelPlates:
    'The reader is not in the bin designer, where the export window is. Open the design with manage_item, and call open_export after the reader applies that.',
  layout:
    'The layout planner is not on screen, so the layout export window did not open. Ask the reader to open Layout, and call open_export again.',
  baseplate:
    'The baseplate page is not on screen, so its export window did not open. Ask the reader to open Baseplate, and call open_export again.',
  designs:
    'The bin designer is not on screen, so the export window of saved designs did not open. Ask the reader to open Bins, and call open_export again.',
};

/** The answer to an export of a kind that the tool on screen does not export. */
export function exportElsewhere(input: unknown): OpenExportData {
  const kind = (input as { kind?: unknown } | null)?.kind;
  const known = typeof kind === 'string' && Object.hasOwn(ELSEWHERE, kind);
  return { outcome: 'refused', reason: ELSEWHERE[known ? (kind as ExportKind) : 'design'] };
}

const elsewhere = (input: unknown): PreparedExport => ({
  kind: 'refused',
  data: exportElsewhere(input),
});

export function parseExport(
  input: unknown
):
  | { readonly ok: true; readonly input: ExportInput }
  | { readonly ok: false; readonly refusal: PreparedExport } {
  const parsed = openExportInput.safeParse(input);
  if (parsed.success) {
    const { kind, sizes, designIds } = parsed.data;
    const misplaced =
      sizes !== undefined && kind !== 'design'
        ? 'sizes is only for kind design. Leave it out.'
        : designIds !== undefined && kind !== 'designs'
          ? 'designIds is only for kind designs. Leave it out.'
          : designIds === undefined && kind === 'designs'
            ? 'Give designIds: the ids of the saved designs, from list_my_designs.'
            : null;
    return misplaced === null
      ? { ok: true, input: parsed.data }
      : { ok: false, refusal: refused(misplaced) };
  }
  const fields = parsed.error.issues
    .flatMap((issue) => (issue.code === 'unrecognized_keys' ? issue.keys : issue.path))
    .slice(0, 4)
    .map((field) => JSON.stringify(String(field).slice(0, 40)));
  const named = fields.length === 0 ? '' : ` The input has a problem at ${fields.join(', ')}.`;
  return {
    ok: false,
    refusal: refused(
      `Give kind (design, labelPlates, layout, baseplate or designs), and optionally format (3mf, stl or step) and split. sizes goes with design, and designIds with designs.${named}`
    ),
  };
}

/** Prepares the export window of the open bin design. Null facts: no bin design is open. */
export function prepareExport(facts: ExportFacts | null, input: unknown): PreparedExport {
  const parsed = parseExport(input);
  if (!parsed.ok) return parsed.refusal;
  if (facts === null) {
    return refused(
      'No bin design is open in the bin designer. Open the design with manage_item, and propose the export after the reader applies that.'
    );
  }
  const { kind, split, sizes } = parsed.input;
  if (kind === 'layout' || kind === 'baseplate' || kind === 'designs') return elsewhere(input);
  const format = parsed.input.format ?? openingFormat(facts);
  const problem = formatProblem(facts, format);
  if (problem !== null) return refused(problem);
  if (sizes !== undefined) {
    if (split !== undefined) {
      return refused(
        "Each size follows the design's Split to fit the bed setting, so the Several sizes view takes no split. Leave split out."
      );
    }
    return prepareSizes(facts, sizes, format);
  }
  if (kind === 'labelPlates') {
    if (split !== undefined) return refused('Label plates take no split. Leave split out.');
    if (facts.plates === 0) {
      return refused(
        'The design has no label plates. Plates come with label tabs that hold a swappable plate.'
      );
    }
    return {
      kind: 'ready',
      export: { kind, name: facts.name, format, split: null, plates: facts.plates },
    };
  }
  if (split !== undefined && facts.splitByDefault === null) {
    return refused(
      "The export window offers no split for this design: the bin fits the reader's print bed, the bin is slanted (a slanted bin prints whole), or the design turns Split to fit the bed off. Leave split out."
    );
  }
  return {
    kind: 'ready',
    export: { kind, name: facts.name, format, split: split ?? facts.splitByDefault },
  };
}

const onGrain = (value: number, grain: number): boolean =>
  Math.abs(value / grain - Math.round(value / grain)) < 1e-6;

function rangeProblem(
  axis: string,
  range: SizeRange,
  limits: AxisLimits,
  unit: string
): string | null {
  const { from, to, step } = range;
  if (![from, to, step].every(Number.isFinite) || from < limits.min || to > limits.max) {
    return `${axis} runs from ${limits.min} to ${limits.max} ${unit} for this design.`;
  }
  if (step > limits.max) return `${axis}.step is at most ${limits.max} ${unit}.`;
  if (to < from) return `${axis}: to is less than from. Give from first, then to.`;
  if (step < limits.grain || ![from, to, step].every((value) => onGrain(value, limits.grain))) {
    return `${axis} goes in steps of ${limits.grain} ${unit}: from, to and step must each be a multiple of ${limits.grain}.`;
  }
  return null;
}

function prepareSizes(
  facts: ExportFacts,
  asked: NonNullable<ExportInput['sizes']>,
  format: ExportFormat
): PreparedExport {
  const { sizes } = facts;
  if (sizes.flat && asked.height !== undefined) {
    return refused('The design is a base-only tile, so it has one height. Leave height out.');
  }
  const ranges: SizeRanges = {
    width: asked.width,
    depth: asked.depth,
    height: asked.height ?? { from: sizes.height, to: sizes.height, step: 1 },
  };
  const problem =
    rangeProblem('sizes.width', ranges.width, sizes.side, 'grid units') ??
    rangeProblem('sizes.depth', ranges.depth, sizes.side, 'grid units') ??
    (asked.height === undefined
      ? null
      : rangeProblem('sizes.height', ranges.height, sizes.tall, 'height units'));
  if (problem !== null) return refused(problem);
  const count = sizes.count(ranges);
  if (count > sizes.maxSizes) {
    return refused(
      `These ranges make ${count} sizes, and the window takes at most ${sizes.maxSizes}. Narrow a range or take a larger step.`
    );
  }
  const plan = sizes.plan(ranges, format);
  if (plan.bins === 0) {
    return refused(
      `No size of these ranges can hold the design, such as its pockets, its compartments or its custom shape. Give sizes nearer the design's own size.`
    );
  }
  return {
    kind: 'ready',
    export: {
      kind: 'design',
      name: facts.name,
      format,
      split: null,
      sizes: { ...ranges, ...plan },
    },
  };
}

export function prepareDesignsExport(
  facts: DesignsExportFacts | null,
  input: unknown
): PreparedExport {
  const parsed = parseExport(input);
  if (!parsed.ok) return parsed.refusal;
  const { kind, designIds = [], split } = parsed.input;
  if (kind !== 'designs') return elsewhere(input);
  if (facts === null) return refused("The app could not read the reader's saved designs.");
  if (split !== undefined) {
    return refused(
      'Each design follows its own Split to fit the bed setting, so the window takes no split. Leave split out.'
    );
  }
  if (new Set(designIds).size !== designIds.length) {
    return refused('designIds names a design more than once. Name each design once.');
  }
  const unknown = designIds.filter((id) => !facts.names.has(id));
  if (unknown.length > 0) {
    const named = unknown
      .slice(0, 3)
      .map((id) => JSON.stringify(id))
      .join(', ');
    return refused(
      `The device holds no saved design with the id ${named}. Take the ids from list_my_designs.`
    );
  }
  const format = parsed.input.format ?? facts.openingFormat(designIds);
  const { ready, skipped } = facts.plan(designIds, format);
  if (ready === 0) {
    return refused(
      `The window can export none of these designs as ${format.toUpperCase()}: each one has a problem, such as pockets from mesh files in STEP, or a size that cannot be built. Try another format, or other designs.`
    );
  }
  return {
    kind: 'ready',
    export: {
      kind: 'designs',
      name: '',
      format,
      split: null,
      designs: ready,
      skipped,
      designIds,
    },
  };
}

export const UNSAVED_LAYOUT =
  "Nothing opened: the open layout is not in the reader's library yet, such as a shared layout or a plan from Ask AI that the reader has not saved. Ask the reader to save it, then call open_export again.";

/** Prepares the export window of the open layout's ZIP. Null facts: no saved layout is open. */
export function prepareLayoutExport(
  facts: LayoutExportFacts | null,
  input: unknown
): PreparedExport {
  const parsed = parseExport(input);
  if (!parsed.ok) return parsed.refusal;
  if (parsed.input.kind !== 'layout') return elsewhere(input);
  if (facts === null) {
    return refused(UNSAVED_LAYOUT);
  }
  if (!facts.windowShown) {
    return refused(
      'The app has no layout export window on a phone. Tell the reader to export the layout on a computer or a tablet.'
    );
  }
  if (parsed.input.split !== undefined) {
    return refused(
      'The layout export takes its split from the Split setting in its window, which is an app setting. Leave split out.'
    );
  }
  if (facts.bins === 0) {
    return refused(
      'No bin of the layout links to a saved design, so the export window has nothing to export. Call create_bin_designs to make them and link the bins, and propose the export after the reader applies that.'
    );
  }
  return {
    kind: 'ready',
    export: {
      kind: 'layout',
      name: facts.name,
      // The window opens with STL.
      format: parsed.input.format ?? 'stl',
      split: null,
      bins: facts.bins,
      skipped: facts.skipped,
    },
  };
}

const OVER_BED_NAMED = 5;

function overBedReason(pieces: readonly OverBedPiece[]): string {
  const one = pieces.length === 1;
  const named = pieces
    .slice(0, OVER_BED_NAMED)
    .map(
      ({ label, overWidthMm, overDepthMm }) =>
        `${label} (${Math.ceil(Math.max(overWidthMm, overDepthMm))} mm over)`
    )
    .join(', ');
  const unnamed = pieces.length - OVER_BED_NAMED;
  const more = unnamed > 0 ? `, and ${unnamed} more` : '';
  return `${one ? 'One piece' : `${pieces.length} pieces`} of the plate's split ${one ? 'is' : 'are'} larger than the reader's print bed: ${named}${more}. The baseplate page keeps its export off until each piece fits. Offer to change the split, or tell the reader to reset it on the baseplate page.`;
}

export function prepareBaseplateExport(
  facts: BaseplateExportFacts,
  input: unknown
): PreparedExport {
  const parsed = parseExport(input);
  if (!parsed.ok) return parsed.refusal;
  if (parsed.input.kind !== 'baseplate') return elsewhere(input);
  if (facts.overBed.length > 0) return refused(overBedReason(facts.overBed));
  const format = parsed.input.format ?? facts.savedFormat;
  // STEP never stacks, as the page plans it.
  const stacked = facts.stack && format !== 'step';
  const offersSplit = !stacked && facts.split;
  const { split } = parsed.input;
  if (split !== undefined && !offersSplit) {
    return refused(
      stacked
        ? 'The plates print stacked, which sets the files: the export window offers no split. Leave split out.'
        : "The plate fits the reader's print bed, so the export window offers no split. Leave split out."
    );
  }
  return {
    kind: 'ready',
    export: {
      kind: 'baseplate',
      name: facts.name,
      format,
      split: offersSplit ? (split ?? facts.splitChoice) : null,
      ...(stacked ? { stacked: true as const } : {}),
    },
  };
}

export function openedExport(planned: PlannedExport): OpenExportData {
  const { kind, name, format, split, plates, bins, skipped, stacked, sizes, designs } = planned;
  return {
    outcome: 'opened',
    kind,
    name,
    format,
    split,
    ...(plates === undefined ? {} : { plates }),
    ...(bins === undefined ? {} : { bins }),
    ...(skipped === undefined ? {} : { skipped }),
    ...(stacked === undefined ? {} : { stacked }),
    ...(sizes === undefined ? {} : { sizes }),
    ...(designs === undefined ? {} : { designs }),
  };
}
