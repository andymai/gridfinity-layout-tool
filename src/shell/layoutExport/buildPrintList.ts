import type { ManifestBinEntry } from '@/shell/layoutExport/buildLayoutManifest';
import { baseNameOf } from '@/shell/layoutExport/layoutExportFiles';
import { withCount } from '@/shell/layoutExport/planLayoutBinExport';

export interface PrintListBaseplatePart {
  readonly path: string;
  readonly copies: number;
}

export interface PrintListInput {
  readonly layoutName: string;
  readonly bins: readonly ManifestBinEntry[];
  readonly labelSheetPaths: readonly string[];
  readonly baseplateParts: readonly PrintListBaseplatePart[] | null;
  readonly projectFileName: string | null;
}

export function projectObjectPrefix(binPath: string): string {
  return `${baseNameOf(binPath)} - `;
}

export function baseplateObjectName({ path, copies }: PrintListBaseplatePart): string {
  return baseNameOf(withCount(path, copies));
}

function withoutExtension(path: string): string {
  const slash = path.lastIndexOf('/');
  const dot = path.lastIndexOf('.');
  return dot > slash ? path.slice(0, dot) : path;
}

function binLine(bin: ManifestBinEntry, inProject: boolean): string {
  const split = bin.splitPieces !== undefined && bin.splitPieces > 1 ? bin.splitPieces : null;
  const companionNames = bin.companions ?? [];
  const hasCompanions = companionNames.length > 0;
  const pieces = split === null ? '' : ` (${split} pieces)`;
  const companions = hasCompanions ? ` (with ${companionNames.join(', ')})` : '';
  let what: string;
  if (inProject) {
    what =
      split === null && !hasCompanions
        ? baseNameOf(bin.path)
        : `each object named "${projectObjectPrefix(bin.path)}…"${pieces}`;
  } else {
    what = split === null ? bin.path : `each piece in ${withoutExtension(bin.path)}/${pieces}`;
  }
  const floorText = bin.floorTextOmitted ? ' (no room for the floor text)' : '';
  return `  ${bin.quantity}x  ${what}${companions}${floorText}`;
}

function baseplateLines(parts: readonly PrintListBaseplatePart[], inProject: boolean): string[] {
  const repeated = parts.filter((p) => p.copies > 1);
  const once = parts.length - repeated.length;
  const lines = repeated.map(
    (p) => `  ${p.copies}x  ${inProject ? baseplateObjectName(p) : p.path}`
  );
  if (once === 0) return lines;
  if (parts.length === 1) return ['  1x  the baseplate'];
  const each = repeated.length > 0 ? 'each other' : 'each';
  lines.push(
    inProject
      ? `  1x  ${each} baseplate piece (${once} ${once === 1 ? 'piece' : 'pieces'})`
      : `  1x  ${each} piece in baseplate/ (${once} ${once === 1 ? 'piece' : 'pieces'})`
  );
  return lines;
}

export function buildPrintList(input: PrintListInput): string {
  const { layoutName, bins, labelSheetPaths, baseplateParts, projectFileName } = input;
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
    ...(baseplateParts ? baseplateLines(baseplateParts, inProject) : []),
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
