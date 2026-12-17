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

export interface PlannedExport {
  readonly kind: ExportKind;
  readonly name: string;
  readonly format: ExportFormat;
  readonly split: boolean | null;
  readonly plates?: number;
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

/** Prepares the export window of the open bin design. Null facts: no bin design is open. */
export function prepareExport(facts: ExportFacts | null, input: unknown): PreparedExport {
  const parsed = openExportInput.safeParse(input);
  if (!parsed.success) {
    const fields = parsed.error.issues
      .flatMap((issue) => (issue.code === 'unrecognized_keys' ? issue.keys : issue.path))
      .slice(0, 4)
      .map((field) => JSON.stringify(String(field).slice(0, 40)));
    const named = fields.length === 0 ? '' : ` The input has a problem at ${fields.join(', ')}.`;
    return refused(
      `Give kind (design or labelPlates), and optionally format (3mf, stl or step) and split.${named}`
    );
  }
  if (facts === null) {
    return refused(
      'No bin design is open in the bin designer. Ask the reader to open the design in Bins, and propose the export when they say that it is open.'
    );
  }
  const { kind, split } = parsed.data;
  const format = parsed.data.format ?? openingFormat(facts);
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
