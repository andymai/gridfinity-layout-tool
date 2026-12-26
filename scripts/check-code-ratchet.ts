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
 *   tsx scripts/check-code-ratchet.ts               # every tracked file
 *   tsx scripts/check-code-ratchet.ts --base=main   # the same, and name what is new since main
 *   tsx scripts/check-code-ratchet.ts --staged      # the files of this commit
 *   tsx scripts/check-code-ratchet.ts --update      # record the counts of the tree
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

export interface Site {
  /** 1-based. */
  readonly line: number;
  /** The code of the catch or the cast, without its layout. */
  readonly text: string;
}
/** In file order. */
export type Sites = Readonly<Record<Kind, readonly Site[]>>;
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

/** The files that a commit or a branch changes, as they were and as they are now. */
interface Change {
  readonly before: ReadonlyMap<string, Sites>;
  readonly after: ReadonlyMap<string, Sites>;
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
  const silentCatch: Site[] = [];
  const doubleCast: Site[] = [];
  // Most files have neither word, and parsing is nearly all of the run time.
  if (!/\bcatch\b|\bunknown\b/.test(source)) return { silentCatch, doubleCast };

  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  const site = (node: ts.Node, at = node): Site => ({
    line: sourceFile.getLineAndCharacterOfPosition(at.getStart(sourceFile)).line + 1,
    text: node.getText(sourceFile).replace(/\s+/g, ' '),
  });

  const visit = (node: ts.Node): void => {
    if (
      ts.isCatchClause(node) &&
      node.variableDeclaration === undefined &&
      !hasOwnComment(node.block, sourceFile)
    ) {
      silentCatch.push(site(node));
    }
    const cast = castThroughUnknown(node);
    if (cast !== null) doubleCast.push(site(node, cast));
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
      const lines = sites[kind].map(({ line }) => line);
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

const sitesOf = (tree: ReadonlyMap<string, Sites>, kind: Kind): Site[] =>
  [...tree.values()].flatMap((sites) => sites[kind]);

/**
 * The places where a change has more of the same code than before, both in the
 * file and in all its files together. The second half leaves out code that only
 * moved.
 */
function addedBy({ before, after }: Change, kind: Kind): string[] {
  const count = (sites: readonly Site[], text: string): number =>
    sites.filter((site) => site.text === text).length;
  const allBefore = sitesOf(before, kind);
  const allAfter = sitesOf(after, kind);

  return [...after].flatMap(([file, sites]) => {
    const inFile = before.get(file)?.[kind] ?? [];
    return sites[kind]
      .filter(
        ({ text }) =>
          count(sites[kind], text) > count(inFile, text) &&
          count(allAfter, text) > count(allBefore, text)
      )
      .map(({ line }) => `${file}:${line}`);
  });
}

function describeGrowth({ kind, recorded, found, above }: Growth, change: Change | null): string {
  const report = [`❌ New ${LABEL[kind]}: ${found} now, ${recorded} recorded.`, ''];

  const added = change ? addedBy(change, kind) : [];
  if (added.length > 0) {
    report.push(
      '   Added or edited in this change (equal code in the same file is listed too):',
      ...added.map((place) => `     ${place}`),
      ''
    );
  }

  const addedCount = change
    ? sitesOf(change.after, kind).length - sitesOf(change.before, kind).length
    : 0;
  if (addedCount < found - recorded) {
    report.push(
      '   Above the record:',
      ...above.flatMap(({ file, recorded: allowed, lines }) => [
        `     ${file}: ${lines.length} here, ${allowed} recorded`,
        ...lines.map((line) => `       ${file}:${line}`),
      ]),
      change
        ? '   The code before this change was above the record already.'
        : '   This list can hold older code that was moved, and leave out the new code. To name\n' +
            '   what your branch adds, run `pnpm run check:code-ratchet --base=origin/main`.',
      ''
    );
  }

  report.push(WAY_OUT[kind], '');
  return report.join('\n');
}

export function run(
  root: string,
  mode: 'all' | 'staged' | 'update',
  base?: string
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

  const tree = scan(tracked());
  const { grown, lower } = compare(recorded, tree);

  const changeSince = (from: string): Change => {
    // With rename detection the old path of a moved file would be missing.
    const diff = ['diff', '--no-renames', '--name-only', from];
    if (mode === 'staged') diff.push('--cached');
    const changed = new Set(list(...diff));
    const existed = list(...diff, '--diff-filter=a').filter(isCounted);
    return {
      before: new Map(
        existed.map((file) => [file, findSites(file, git('show', `${from}:${file}`))])
      ),
      after: new Map([...tree].filter(([file]) => changed.has(file))),
    };
  };

  let change: Change | null = null;
  if (grown.length > 0) {
    if (mode === 'staged') change = changeSince('HEAD');
    else if (base !== undefined) change = changeSince(git('merge-base', base, 'HEAD').trim());
  }
  const lines = grown.map((growth) => describeGrowth(growth, change));
  for (const { kind, recorded: before, found } of lower) {
    lines.push(`ℹ️  Fewer ${LABEL[kind]}: ${found} now, ${before} recorded.`);
    lines.push(`   \`${UPDATE_COMMAND}\` records the lower count.`);
  }
  const ok = grown.length === 0;
  if (ok) lines.push(PASSED);
  return { ok, report: lines.join('\n') };
}

if (process.argv[1]?.endsWith('check-code-ratchet.ts')) {
  const args = process.argv.slice(2);
  const mode = args.includes('--update') ? 'update' : args.includes('--staged') ? 'staged' : 'all';
  const base = args.find((arg) => arg.startsWith('--base='))?.slice('--base='.length);
  const { ok, report } = run(process.cwd(), mode, base);
  if (ok) console.log(report);
  else console.error(report);
  process.exit(ok ? 0 : 1);
}
