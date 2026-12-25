import type { ManifestBinEntry } from '@/shell/layoutExport/buildLayoutManifest';
import { baseNameOf } from '@/shell/layoutExport/layoutExportFiles';

export interface PrintListInput {
  readonly layoutName: string;
  readonly bins: readonly ManifestBinEntry[];
  readonly labelSheetPaths: readonly string[];
  readonly baseplatePieceCount: number | null;
  readonly projectFileName: string | null;
}

function withoutExtension(path: string): string {
  const slash = path.lastIndexOf('/');
  const dot = path.lastIndexOf('.');
  return dot > slash ? path.slice(0, dot) : path;
}

function binLine(bin: ManifestBinEntry, inProject: boolean): string {
  const split = bin.splitPieces !== undefined && bin.splitPieces > 1 ? bin.splitPieces : null;
  const name = inProject ? baseNameOf(bin.path) : bin.path;
  const what =
    split === null
      ? name
      : inProject
        ? `each piece of ${name} (${split} pieces)`
        : `each piece in ${withoutExtension(bin.path)}/ (${split} pieces)`;
  const companions =
    bin.companions && bin.companions.length > 0 ? ` (with ${bin.companions.join(', ')})` : '';
  return `  ${bin.quantity}x  ${what}${companions}`;
}

export function buildPrintList(input: PrintListInput): string {
  const { layoutName, bins, labelSheetPaths, baseplatePieceCount, projectFileName } = input;
  const inProject = projectFileName !== null;
  const lines: string[] = [`Print list: ${layoutName}`, ''];
  lines.push(
    inProject
      ? `Every part is an object in ${projectFileName}. Print each one this many times:`
      : 'Print each file this many times:',
    ''
  );

  const sorted = [...bins].sort((a, b) => b.quantity - a.quantity);
  const items = [
    ...sorted.map((bin) => binLine(bin, inProject)),
    ...labelSheetPaths.map((path) => `  1x  ${inProject ? baseNameOf(path) : path}`),
    ...(baseplatePieceCount !== null && baseplatePieceCount > 0
      ? [
          baseplatePieceCount === 1
            ? '  1x  the baseplate'
            : inProject
              ? `  1x  each baseplate piece (${baseplatePieceCount} pieces)`
              : `  1x  each piece in baseplate/ (${baseplatePieceCount} pieces)`,
        ]
      : []),
  ];
  if (items.length === 0) {
    lines.push('  Nothing to print.');
  } else {
    lines.push(...items);
  }

  const binCount = bins.reduce((sum, b) => sum + b.quantity, 0);
  if (binCount > 0) {
    lines.push('', `  ${binCount} ${binCount === 1 ? 'bin' : 'bins'} in total.`);
  }
  lines.push('', 'See manifest.txt for sizes and estimates.');
  return lines.join('\n');
}
