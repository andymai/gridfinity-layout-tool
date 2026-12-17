import type { z } from 'zod';
import { openExportInput } from '../contract/openExport';
import type { EXPORT_FORMATS, ExportKind, OpenExportData } from '../contract/openExport';

export type ExportFormat = (typeof EXPORT_FORMATS)[number];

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
  /** Pieces of a custom split that the print bed cannot hold: the page keeps its export off. */
  readonly overBed: number;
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

type ExportInput = z.infer<typeof openExportInput>;

const ELSEWHERE: Record<ExportKind, string> = {
  design:
    'The reader is not in the bin designer, where the export window is. Ask them to open the design in Bins, and call open_export when they say that it is open.',
  labelPlates:
    'The reader is not in the bin designer, where the export window is. Ask them to open the design in Bins, and call open_export when they say that it is open.',
  layout:
    'The layout planner is not on screen, so the layout export window did not open. Ask the reader to open Layout, and call open_export again.',
  baseplate:
    'The baseplate page is not on screen, so its export window did not open. Ask the reader to open Baseplate, and call open_export again.',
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
  if (parsed.success) return { ok: true, input: parsed.data };
  const fields = parsed.error.issues
    .flatMap((issue) => (issue.code === 'unrecognized_keys' ? issue.keys : issue.path))
    .slice(0, 4)
    .map((field) => JSON.stringify(String(field).slice(0, 40)));
  const named = fields.length === 0 ? '' : ` The input has a problem at ${fields.join(', ')}.`;
  return {
    ok: false,
    refusal: refused(
      `Give kind (design, labelPlates, layout or baseplate), and optionally format (3mf, stl or step) and split.${named}`
    ),
  };
}

/** Prepares the export window of the open bin design. Null facts: no bin design is open. */
export function prepareExport(facts: ExportFacts | null, input: unknown): PreparedExport {
  const parsed = parseExport(input);
  if (!parsed.ok) return parsed.refusal;
  if (facts === null) {
    return refused(
      'No bin design is open in the bin designer. Ask the reader to open the design in Bins, and propose the export when they say that it is open.'
    );
  }
  const { kind, split } = parsed.input;
  if (kind === 'layout' || kind === 'baseplate') return elsewhere(input);
  const format = parsed.input.format ?? openingFormat(facts);
  const problem = formatProblem(facts, format);
  if (problem !== null) return refused(problem);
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
      'No bin of the layout links to a saved design, so the export window has nothing to export. Link the bins to designs first.'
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

export function prepareBaseplateExport(
  facts: BaseplateExportFacts,
  input: unknown
): PreparedExport {
  const parsed = parseExport(input);
  if (!parsed.ok) return parsed.refusal;
  if (parsed.input.kind !== 'baseplate') return elsewhere(input);
  if (facts.overBed > 0) {
    return refused(
      `${facts.overBed === 1 ? 'One piece' : `${facts.overBed} pieces`} of the plate's split ${facts.overBed === 1 ? 'is' : 'are'} larger than the reader's print bed, so the baseplate page keeps its export off. Tell the reader to change the split on the baseplate page, or reset it.`
    );
  }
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
  const { kind, name, format, split, plates, bins, skipped, stacked } = planned;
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
  };
}
