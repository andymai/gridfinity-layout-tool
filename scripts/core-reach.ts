/**
 * Gives a shard of a pull request its share of the test files that can load or read a
 * changed file. `core` is the Vitest projects `unit` and `dom`. Without a list, a shard
 * runs its sixth of all files. An unexpected error must end the shard: the other lists
 * leave out its files.
 *
 * Usage: node scripts/core-reach.ts <core or generators> <shard, such as 2/6> <file for the list> [base]
 */
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { changesOf, CODE, READS_DISK, readTree, reasonToRun, RunAll } from './generator-reach.ts';

const TEST =
  /^(?:src\/.+\.test\.tsx?|(?:api|scripts|packages|apps\/docs\/\.vitepress)\/.+\.test\.ts)$/;
const OF_GENERATORS = /^src\/features\/generation\/worker\/generators\/.+\.test\.ts$/;
const TEST_OF_OTHERS = /\/__kernel-tests__\/|^api\/.+\.integration\.test\.ts$/;
const HEAVY = /heavyGeneratorIncludes = \[([^\]]+)\]/;

type Project = 'core' | 'generators';

// core-reach.test.ts fails when these two differ from vitest.config.ts.
export const SETUPS: Readonly<Record<Project, readonly string[]>> = {
  core: ['src/test/setup.ts', 'src/test/setup-dom.ts'],
  generators: ['src/test/setup.ts'],
};
export function testsOf(project: Project, root: string): (file: string) => boolean {
  const isTest = (file: string): boolean => TEST.test(file) && !TEST_OF_OTHERS.test(file);
  if (project === 'core') return (file) => isTest(file) && !OF_GENERATORS.test(file);
  const heavy = HEAVY.exec(readFileSync(join(root, 'vitest.config.ts'), 'utf8'))?.[1];
  if (heavy === undefined) throw new Error('vitest.config.ts names no heavy generator tests');
  return (file) => isTest(file) && OF_GENERATORS.test(file) && !heavy.includes(`'${file}'`);
}

// Any other file runs all tests. A file here that is not code changes only a test
// that imports it or reads the disk, and a test that reads the disk always runs.
const CAN_BE_OUT_OF_REACH =
  /^(?!.*(?:__mocks__\/|\/package\.json$|\/tsconfig[^/]*\.json$)|scripts\/(?:(?:core|generator)-reach|build-en-locale)\.ts$|src\/test\/setup[^/]*$|\.github\/(?:actions\/|workflows\/ci\.yml$))(?:(?:src|api|scripts|e2e|packages|apps\/docs)\/.+\.(?:tsx?|vue|css|json|md|snap|sh|png|webp|mp4)|(?:docs|content|skills|public|services|docker|\.claude|\.github)\/.+|[^/]+\.md)$/;

// A tool can read files of the repo without `node:fs` in our code.
const TOOL =
  /(?:^|[@/-])(?:vite|vitepress|rolldown|rollup|eslint|typescript|oxfmt|oxlint|tailwindcss|playwright|gltf-pipeline|resvg-js)(?![a-z])|\/node$/;
// Its path is a string, so the trace follows it.
const MODULE_URL = /\bnew URL\(\s*'\.\.?\/[^'\n]+',\s*import\.meta\.url\s*\)/g;
const SNAPSHOT = /__snapshots__\/([^/]+\.test\.tsx?)\.(?:.+\.)?snap$/;

// A harmless read takes a path that can only end in `.ttf` or `.wasm`. A changed file of
// these types runs all generator tests, so the read is no reason to run a test. Any other
// read leaves the word `readFileSync` or a word of READS_DISK, and then the test always runs.
// In the path, `${}` contains only a name, because a call there can be another read.
const RUNS_ALL_GENERATORS = /\.(?:ttf|wasm)$/;
const HARMLESS_READ =
  /\breadFileSync\(\s*(?:join|resolve)\(\s*(?:process\.cwd\(\)|(?:__|import\.meta\.)dirname),\s*(['`])(?:[^'`\\\n$]|\$\{\w+\})+\.(?:ttf|wasm)\1,?\s*\)\s*\)/g;
const HARMLESS_IMPORT =
  /^import \{ (?:(?:readFileSync|mkdirSync|writeFileSync)(?:, | \}))+ from '(?:node:)?fs';|\{ readFileSync \} = await import\('(?:node:)?fs'\)/gm;
const withoutHarmlessReads = (code: string): string =>
  code
    .replace(HARMLESS_READ, '')
    .replace(HARMLESS_IMPORT, '')
    .replace(/\breadFileSync\b/g, "'fs'");

type Selection = Record<'tests' | 'selected', string[]>;

/** All tests of a project, and those that `changes` can affect. Throws the reason when all must run. */
export function select(
  project: Project,
  root: string,
  changes: ReturnType<typeof changesOf>
): Selection {
  const isGenerators = project === 'generators';
  if (isGenerators && reasonToRun(root, changes) === null) {
    return { tests: [...readTree(root).files].filter(testsOf(project, root)), selected: [] };
  }
  if (changes.length === 0) throw new RunAll('the diff names no file');
  for (const [status, file] of changes) {
    const name = JSON.stringify(file);
    if (!/^[AM]$/.test(status) && (isGenerators || status !== 'D')) {
      throw new RunAll(`${name} has the git status ${status}`);
    }
    if (!CAN_BE_OUT_OF_REACH.test(file) || (isGenerators && RUNS_ALL_GENERATORS.test(file))) {
      throw new RunAll(`${name} can change any test`);
    }
  }

  // The trace also finds a file that still names a deleted one.
  const gone = new Set(changes.filter(([status]) => status === 'D').map(([, file]) => file));
  const { files, read } = readTree(root, gone);
  const isTest = testsOf(project, root);
  const tests = [...files].filter((file) => isTest(file) && !gone.has(file)).sort();

  const affected = new Set(changes.flatMap(([, file]) => [file, file.replace(SNAPSHOT, '$1')]));
  const loadedBy = new Map<string, string[]>();
  const traced = new Set(tests);
  for (const file of traced) {
    if (!CODE.test(file) || gone.has(file)) continue;
    const { code, imports, loads, fault } = read(file);
    const reads = isGenerators ? withoutHarmlessReads(code) : code;
    const canReadAnyFile =
      fault !== undefined ||
      READS_DISK.test(reads.replace(MODULE_URL, '')) ||
      [...imports].some((name) => TOOL.test(name) || name.includes('${'));
    if (canReadAnyFile) affected.add(file);
    for (const path of isTest(file) ? [...SETUPS[project], ...loads] : loads) {
      traced.add(path);
      const users = loadedBy.get(path) ?? [];
      users.push(file);
      loadedBy.set(path, users);
    }
  }
  for (const file of affected) for (const user of loadedBy.get(file) ?? []) affected.add(user);

  const selected = tests.filter((file) => affected.has(file));
  if (selected.length === 0) throw new RunAll('the trace found no test that always runs');
  if (selected.length === tests.length) throw new RunAll('each test can load a changed file');
  return { tests, selected };
}

// Approximate seconds, because the size of a file does not predict its time.
// A stale name only makes the shards less even.
const SLOW: readonly [seconds: number, name: RegExp][] = [
  [150, /generators\/(?:connectorSample\.scenario\.test|pipeline\/featureCacheKeyDiscipline)/],
  [
    100,
    /generators\/(?:binGenerator\.scenario\.(?:partRegions|pullTab|split-matches-whole)\.test|baseplateCaches\.sweep|lidLowHeightUnit|printEstimates\.base)/,
  ],
  [
    70,
    /generators\/(?:connectorSample\.scenario\.labelSeam|baseplate(?:MarginEco|DetachedMargin)|magnetHoleStyle|smallGridPitch|binGenerator\..+\.kumikoComposition)/,
  ],
];
const secondsOf = (file: string): number => SLOW.find(([, name]) => name.test(file))?.[0] ?? 6;

// A component test takes about two times as long as another test.
const weigh = (files: readonly string[]): number =>
  files.reduce((sum, file) => sum + secondsOf(file) * (file.endsWith('.tsx') ? 2 : 1), 0);

// One list for each shard that has work. The tests that always run are slow, and slow
// each other down, so one shard more keeps each shard below its time in a full run.
export function split({ tests, selected }: Selection, shards: number): string[][] {
  const length = Math.min(shards, Math.ceil((weigh(selected) / weigh(tests)) * shards + 1));
  const slowestFirst = selected.toSorted((a, b) => secondsOf(b) - secondsOf(a));
  return Array.from({ length }, (_, list) =>
    slowestFirst.filter((_file, i) => i % length === list)
  );
}

function main([project = '', shard = '', list = '', base]: string[]): void {
  const { GITHUB_OUTPUT = '/dev/null', GITHUB_STEP_SUMMARY = '/dev/null' } = process.env;
  let report: string;
  try {
    if (project !== 'core' && project !== 'generators')
      throw new Error(`"${project}" is no project`);
    const [index = 0, shards = 0] = shard.split('/').map(Number);
    if (!(index >= 1 && index <= shards)) throw new Error(`"${shard}" is not a shard`);
    const selection = select(project, process.cwd(), changesOf(process.cwd(), base));
    const lists = split(selection, shards);
    const files = lists[index - 1] ?? [];
    writeFileSync(list, files.join('\0'));
    // Without a file, Vitest runs every test, so a shard without work must not start it.
    appendFileSync(GITHUB_OUTPUT, files.length > 0 ? `list=${list}\n` : 'skip=true\n');
    report = `Shard ${shard} runs ${files.length} of the ${selection.tests.length} ${project} test files. This pull request can affect ${selection.selected.length} files, and ${lists.filter((names) => names.length > 0).length} of the ${shards} shards run them.`;
  } catch (error) {
    if (!(error instanceof RunAll)) throw error;
    report = `Shard ${shard} runs its share of all ${project} test files: ${error.message}.`;
  }
  console.log(report);
  appendFileSync(GITHUB_STEP_SUMMARY, `${report}\n`);
}

if (process.argv[1]?.endsWith('core-reach.ts')) main(process.argv.slice(2));
