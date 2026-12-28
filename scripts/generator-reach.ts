/**
 * Tells a generator shard of a pull request to skip its tests, but only when they
 * can load no changed file. ci.yml skips on `skip=true` alone, so an error runs them.
 *
 * It runs before `pnpm install`, so it has no parser. It takes each quoted string of
 * a file for a possible path, which finds more files than the tests load.
 *
 * Usage: node scripts/generator-reach.ts [base]
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { join, posix } from 'node:path';

const EN_JSON = 'src/i18n/locales/en.json';
const EN_JSON_MAKER = 'scripts/build-en-locale.ts';

// generator-reach.test.ts fails when these three differ from vitest.config.ts.
export const TESTS = 'src/features/generation/worker/generators/**/*.test.ts';
export const SETUP = 'src/test/setup.ts';
export const ALIASES: Readonly<Record<string, string>> = {
  '@': 'src',
  './_generated/server.js': 'src/agent/server.ts',
  './_generated/binFiles.js': 'src/server/binFiles.ts',
  '@gridfinity/branded-types': 'packages/branded-types/src/index.ts',
  'virtual:pwa-register/react': 'src/test/mocks/pwa-register.ts',
};

// Any other file runs the tests: a font, a snapshot, a config, a new folder, this script.
const CAN_BE_OUT_OF_REACH =
  /^(?!.*__mocks__\/|scripts\/generator-reach\.ts$)(?:(?:src|api|scripts|e2e|apps\/docs)\/.+\.(?:tsx?|md)|(?:docs|content|\.claude|skills)\/.+\.md|[^/]+\.md)$/;

export const CODE = /\.[cm]?[jt]sx?$/;
const EXTENSIONS = ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json'];
const ENDINGS = ['', ...EXTENSIONS, ...EXTENSIONS.map((extension) => `/index${extension}`)];

const TYPE_IMPORT = /^(?:import|export) type\s[^'"`;]*\sfrom '[^'\n]+';$/gm;
// A comment needs a space after its start here, because a glob can contain `/**/`.
const COMMENT = /^\s*(?:\*|\/\/)(?!.*\*\/).*$|\/\*\*? [^*'"`\n]*\*\//gm;
const IMPORT =
  /(?:^import\s+|^(?:import|export|\})[^'"\n]*\sfrom\s+|\b(?:import|require)\s*\(\s*)['"`]([^'"`\n]+)['"`]/gm;
const CANNOT_FOLLOW =
  /\b(?:import(?:Actual|Mock)?|require)(?:<[^>]*>+)?\s*\((?!\s*(?:\)|(['"`])[^'"`\n]+\1\s*[,)]))|['"](?:node:)?(?:child_process|worker_threads)['"]/;
// `${__dirname}/` ends a text too, so that the path behind it counts.
const QUOTE = /['"`\n]|\$\{[^{}]*\}\//;
const NEXT_PART = /['"`]\s*,\s*['"`]/g;
const TEST_CODE = /\.test\.ts$|^src\/test\/|\/__kernel-tests__\//;
export const READS_DISK =
  /['"](?:node:)?fs(?:\/promises)?['"]|\b__dirname\b|\bimport\.meta\.(?:dirname|filename|url|glob)\b|\bprocess\.cwd\b/;

const CHANGE = /([^\0]+)\0([^\0]+)\0/g;

const git = (root: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

const aliasOf = (text: string): string | undefined =>
  Object.keys(ALIASES).find((alias) => text === alias || text.startsWith(`${alias}/`));

const isModulePath = (text: string): boolean =>
  /^(?:\.\.?(?:\/|$)|\/src\/)/.test(text) || aliasOf(text) !== undefined;

/** The paths from the repo root that a string in `file` can name. */
function pathsOf(text: string, file: string): string[] {
  const path = text.replace(/[?#].*$/, '').replace(/^\/(?=\.\.?\/)|\/$/g, '');
  const alias = aliasOf(path);
  if (alias !== undefined) return [ALIASES[alias] + path.slice(alias.length)];
  const besideFile = posix.join(posix.dirname(file), path);
  if (path.startsWith('.')) return [besideFile];
  if (path.startsWith('/')) return [path.slice(1)];
  return path === '' ? [] : [besideFile, posix.normalize(path)];
}

interface Source {
  code: string;
  imports: ReadonlySet<string>;
  texts: ReadonlySet<string>;
  /** The files that the texts can name as a module. */
  loads: string[];
  /** Why the trace cannot follow this file. */
  fault: string | undefined;
}

/** The tracked files and `gone`, the deleted files that other files can still name. */
export function readTree(
  root: string,
  gone: Iterable<string> = []
): { files: ReadonlySet<string>; read: (file: string) => Source } {
  const tracked = git(root, 'ls-files', '-z').split('\0').filter(Boolean);
  const files = new Set([...tracked, ...gone, EN_JSON]);
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as Record<
    string,
    object
  >;
  const packages = { ...manifest.dependencies, ...manifest.devDependencies };
  const isPackage = (name: string): boolean =>
    isBuiltin(name) || (/^(?:@[^/]+\/)?[^/]+/.exec(name)?.[0] ?? '') in packages;

  const modulesOf = (text: string, file: string): string[] =>
    pathsOf(text, file)
      .flatMap((path) => [path, path.replace(/\.js$/, '.ts'), path.replace(/\.js$/, '.tsx')])
      .flatMap((path) => ENDINGS.map((ending) => path + ending))
      .filter((path) => files.has(path));

  const read = (file: string): Source => {
    const code = readFileSync(join(root, file), 'utf8')
      .replace(COMMENT, '')
      .replace(TYPE_IMPORT, '');
    const imports = new Set([...code.matchAll(IMPORT)].map(([, name = '']) => name));
    const unknown = [...imports].find((name) =>
      isModulePath(name)
        ? !name.includes('${') && modulesOf(name, file).length === 0
        : !isPackage(name)
    );
    let fault = unknown && `${file} imports "${unknown}", which is not in this repo`;
    if (file !== EN_JSON_MAKER && CANNOT_FOLLOW.test(code)) {
      fault = `${file} starts a process or imports a path that is not a string`;
    }

    // The second text turns `'..', 'fonts'` into `'../fonts'`, so a path can come in parts.
    const parts = code.split(QUOTE).filter((text) => text !== '..');
    const texts = new Set([...parts, ...code.replace(NEXT_PART, '/').split(QUOTE)]);
    // Code in the root folder is config: its strings are settings, and no test reads them.
    const isModule = (text: string): boolean =>
      isModulePath(text) && (imports.has(text) || (text.includes('/') && file.includes('/')));
    const loads = [...texts].filter(isModule).flatMap((text) => modulesOf(text, file));
    return { code, imports, texts, loads, fault };
  };
  return { files, read };
}

/** Every tracked file that the `generators` tests can load or read. */
export function reach(root: string): ReadonlySet<string> {
  const { files, read } = readTree(root);
  /** The folders that a string can name, up to its first wildcard. */
  const foldersOf = (text: string, file: string): string[] =>
    pathsOf(text.replace(/[^/]*[*{[].*$/, '') || '.', file);
  const filesBelow = (folders: ReadonlySet<string>): string[] =>
    [...files].filter((file) =>
      file.split('/').some((_, depth, names) => folders.has(names.slice(0, depth).join('/') || '.'))
    );

  const queue = [...files].filter((file) => posix.matchesGlob(file, TESTS));
  if (queue.length === 0) throw new Error(`No test matches ${TESTS}`);
  queue.push(SETUP, 'vitest.config.ts', EN_JSON_MAKER);

  const traced = new Set<string>();
  const named = new Set<string>();
  const readFolders = new Set<string>();
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (traced.has(file)) continue;
    traced.add(file);
    // vitest.config.ts excludes the tests in `__kernel-tests__`, so nothing runs them.
    if (!CODE.test(file) || /\/__kernel-tests__\/.*\.test\.ts$/.test(file)) continue;

    const { code, texts, loads, fault } = read(file);
    if (fault !== undefined) throw new Error(fault);
    queue.push(...loads);
    const isConfig = !file.includes('/');
    const readsDisk = file.startsWith('src/') && (TEST_CODE.test(file) || READS_DISK.test(code));
    for (const text of texts) {
      if (!isConfig) {
        for (const path of pathsOf(text, file)) if (files.has(path)) named.add(path);
      }
      if (isModulePath(text) && /[*{[]|\/$/.test(text)) {
        queue.push(...filesBelow(new Set(foldersOf(text, file))));
      } else if (readsDisk) {
        for (const folder of foldersOf(text, file)) readFolders.add(folder);
      }
    }
  }
  return new Set([...traced, ...named, ...filesBelow(readFolders)]);
}

/**
 * The git status and the path of each file that changes from `base` to HEAD.
 * Without a base, HEAD must be the merge commit that GitHub makes for a pull request.
 */
export function changesOf(root: string, base?: string): [status: string, file: string][] {
  if (base === undefined) git(root, 'rev-parse', '--verify', 'HEAD^2');
  const range = [base ?? 'HEAD^1', 'HEAD'];
  const diff = git(root, 'diff', '--no-renames', '--name-status', '-z', ...range);
  return Array.from(diff.matchAll(CHANGE), ([, status = '', file = '']) => [status, file]);
}

/** Why the generator tests must run for the change from `base` to HEAD, or null. */
export function reasonToRun(root: string, base?: string): string | null {
  const changed: string[] = [];
  for (const [status, file] of changesOf(root, base)) {
    const name = JSON.stringify(file);
    if (status !== 'A' && status !== 'M') return `${name} has the git status ${status}`;
    if (!CAN_BE_OUT_OF_REACH.test(file)) return `${name} can change any test`;
    changed.push(file);
  }
  if (changed.length === 0) return 'the diff names no file';

  const reached = reach(root);
  const hit = changed.find((file) => reached.has(file));
  return hit === undefined ? null : `they can load ${JSON.stringify(hit)}`;
}

if (process.argv[1]?.endsWith('generator-reach.ts')) {
  const reason = reasonToRun(process.cwd(), process.argv[2]);
  const skipped =
    'No generator test ran here: they can load no file that this pull request changes.';
  console.log(reason === null ? skipped : `The generator tests run: ${reason}.`);
  const { GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
  if (reason === null && GITHUB_OUTPUT && GITHUB_STEP_SUMMARY) {
    appendFileSync(GITHUB_STEP_SUMMARY, `${skipped}\n`);
    appendFileSync(GITHUB_OUTPUT, 'skip=true\n');
  }
}
