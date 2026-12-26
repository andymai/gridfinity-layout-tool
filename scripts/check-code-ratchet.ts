#!/usr/bin/env tsx
/**
 * Stops new silent catches (no binding, and no comment that says why) and new
 * `as unknown as` casts in src and api. The ones that exist are recorded per
 * file in scripts/code-ratchet.json.
 *
 * A file above its record fails only if the total for that kind grew too, so
 * code can move between files without an edit to the record.
 *
 * Only --update writes the record. A hook that wrote it would make branches
 * that are open at the same time conflict on it. For the same reason the record
 * holds no total: every branch would change that one line.
 *
 * Usage:
 *   tsx scripts/check-code-ratchet.ts            # every tracked file
 *   tsx scripts/check-code-ratchet.ts --staged   # the files of this commit
 *   tsx scripts/check-code-ratchet.ts --update   # record the counts of the tree
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const RECORD = 'scripts/code-ratchet.json';
const UPDATE_COMMAND = 'pnpm run check:code-ratchet --update';
const PASSED = '✅ No new silent catches or `as unknown as` casts.';

const KINDS = ['silentCatch', 'doubleCast'] as const;
export type Kind = (typeof KINDS)[number];

const LABEL: Readonly<Record<Kind, string>> = {
  silentCatch: 'silent catches',
  doubleCast: '`as unknown as` casts',
};

const WAY_OUT: Readonly<Record<Kind, string>> = {
  silentCatch:
    '   Bind the error and report it, or say in a comment inside the catch why it is\n' +
    '   safe to drop. A comment in a nested catch explains only the nested one.',
  doubleCast:
    '   Give the value its real type where it is made, or narrow it with a type guard.\n' +
    `   If the cast has to stay, run \`${UPDATE_COMMAND}\`\n` +
    '   and say why in the pull request.',
};

/** 1-based lines, in file order. */
export type Sites = Readonly<Record<Kind, readonly number[]>>;
export type Counts = Readonly<Record<Kind, Readonly<Partial<Record<string, number>>>>>;

export interface Growth {
  readonly kind: Kind;
  readonly recorded: number;
  readonly found: number;
  readonly above: readonly {
    readonly file: string;
    readonly recorded: number;
    readonly lines: readonly number[];
  }[];
}

export interface Comparison {
  readonly grown: readonly Growth[];
  readonly lower: readonly {
    readonly kind: Kind;
    readonly recorded: number;
    readonly found: number;
  }[];
}

export function isCounted(file: string): boolean {
  return (
    /^(src|api)\/.*\.tsx?$/.test(file) &&
    !/\.(test|spec|bench|visual|testUtils)\.tsx?$/.test(file) &&
    !/^src\/test\/|\/__(kernel-)?tests__\/|\/_generated\//.test(file)
  );
}

/**
 * Whether a comment belongs to this node, and not to a catch nested in it.
 * Comments are not in the AST, but the text between the full start of a token
 * and the token itself can only be whitespace and comments.
 */
function hasOwnComment(node: ts.Node, sourceFile: ts.SourceFile): boolean {
  const before = sourceFile.text.slice(node.getFullStart(), node.getStart(sourceFile));
  if (/\p{L}/u.test(before)) return true;
  if (ts.isCatchClause(node)) return false;
  return node.getChildren(sourceFile).some((child) => hasOwnComment(child, sourceFile));
}

function castThroughUnknown(node: ts.Node): ts.Node | null {
  if (!ts.isAsExpression(node)) return null;
  let inner = node.expression;
  while (ts.isParenthesizedExpression(inner)) inner = inner.expression;
  if (!ts.isAsExpression(inner)) return null;
  return inner.type.kind === ts.SyntaxKind.UnknownKeyword ? inner.type : null;
}

export function findSites(file: string, source: string): Sites {
  const silentCatch: number[] = [];
  const doubleCast: number[] = [];
  // Most files have neither word, and parsing is nearly all of the run time.
  if (!/\bcatch\b|\bunknown\b/.test(source)) return { silentCatch, doubleCast };

  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const lineOf = (node: ts.Node): number =>
    sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;

  const visit = (node: ts.Node): void => {
    if (
      ts.isCatchClause(node) &&
      node.variableDeclaration === undefined &&
      !hasOwnComment(node.block, sourceFile)
    ) {
      silentCatch.push(lineOf(node));
    }
    const cast = castThroughUnknown(node);
    if (cast !== null) doubleCast.push(lineOf(cast));
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return { silentCatch, doubleCast };
}

const total = (counts: Counts[Kind]): number =>
  Object.values(counts).reduce<number>((sum, count) => sum + (count ?? 0), 0);

export function compare(recorded: Counts, tree: ReadonlyMap<string, Sites>): Comparison {
  const grown: Growth[] = [];
  const lower: Comparison['lower'][number][] = [];

  for (const kind of KINDS) {
    const before = total(recorded[kind]);
    let found = 0;
    const above: Growth['above'][number][] = [];
    for (const [file, sites] of tree) {
      const lines = sites[kind];
      const allowed = recorded[kind][file] ?? 0;
      found += lines.length;
      if (lines.length > allowed) above.push({ file, recorded: allowed, lines });
    }
    if (found > before) grown.push({ kind, recorded: before, found, above });
    if (found < before) lower.push({ kind, recorded: before, found });
  }
  return { grown, lower };
}

function countsOf(tree: ReadonlyMap<string, Sites>): Counts {
  const forKind = (kind: Kind): Counts[Kind] =>
    Object.fromEntries(
      [...tree]
        .filter(([, sites]) => sites[kind].length > 0)
        .map(([file, sites]): [string, number] => [file, sites[kind].length])
        .sort(([a], [b]) => (a < b ? -1 : 1))
    );
  return { silentCatch: forKind('silentCatch'), doubleCast: forKind('doubleCast') };
}

function describeGrowth({ kind, recorded, found, above }: Growth): string {
  const files = above.map(
    ({ file, recorded: allowed, lines }) =>
      `   ${file}: ${lines.length} here, ${allowed} recorded\n` +
      lines.map((line) => `     ${file}:${line}`).join('\n')
  );
  return [
    `❌ New ${LABEL[kind]}: ${found} now, ${recorded} recorded.`,
    '',
    ...files,
    '',
    WAY_OUT[kind],
    '',
  ].join('\n');
}

export function run(
  root: string,
  mode: 'all' | 'staged' | 'update'
): { readonly ok: boolean; readonly report: string } {
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const list = (...args: string[]): string[] =>
    git(...args, '-z')
      .split('\0')
      .filter(Boolean);
  const tracked = (): string[] => list('ls-files', 'src', 'api').filter(isCounted);

  // A commit takes the index, so a file with unstaged edits is read from there.
  const unstaged = new Set(mode === 'staged' ? list('diff', '--name-only') : []);
  const read = (file: string): string =>
    unstaged.has(file) ? git('show', `:${file}`) : readFileSync(join(root, file), 'utf8');
  const scan = (files: readonly string[]): Map<string, Sites> =>
    new Map(
      files
        .filter((file) => unstaged.has(file) || existsSync(join(root, file)))
        .map((file) => [file, findSites(file, read(file))])
    );

  if (mode === 'update') {
    const counts = countsOf(scan(tracked()));
    writeFileSync(join(root, RECORD), `${JSON.stringify(counts, null, 2)}\n`);
    const totals = KINDS.map((kind) => `${total(counts[kind])} ${LABEL[kind]}`).join(', ');
    return { ok: true, report: `✅ Recorded ${totals}.` };
  }

  const recorded = JSON.parse(read(RECORD)) as Counts;
  if (mode === 'staged') {
    const staged = list('diff', '--cached', '--name-only');
    const tree = scan(staged.filter(isCounted));
    const hasSites = ([file, sites]: [string, Sites]): boolean =>
      KINDS.some((kind) => sites[kind].length > 0 || recorded[kind][file] !== undefined);
    // Most commits stop here. Any other needs the whole tree: a file that is
    // within its record can still add to a total that a move has used up.
    if (!staged.includes(RECORD) && ![...tree].some(hasSites)) return { ok: true, report: PASSED };
  }

  const { grown, lower } = compare(recorded, scan(tracked()));
  const lines = grown.map(describeGrowth);
  for (const { kind, recorded: before, found } of lower) {
    lines.push(`ℹ️  Fewer ${LABEL[kind]}: ${found} now, ${before} recorded.`);
    lines.push(`   \`${UPDATE_COMMAND}\` records the lower count.`);
  }
  const ok = grown.length === 0;
  if (ok) lines.push(PASSED);
  return { ok, report: lines.join('\n') };
}

if (process.argv[1]?.endsWith('check-code-ratchet.ts')) {
  const args = new Set(process.argv.slice(2));
  const mode = args.has('--update') ? 'update' : args.has('--staged') ? 'staged' : 'all';
  const { ok, report } = run(process.cwd(), mode);
  if (ok) console.log(report);
  else console.error(report);
  process.exit(ok ? 0 : 1);
}
