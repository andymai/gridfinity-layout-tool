/**
 * Gives a core shard of a pull request its share of the `unit` and `dom` test files
 * that can load or read a changed file. ci.yml gives this list to Vitest. A shard
 * without a list runs its sixth of all files. An unexpected error must end the shard,
 * because the lists of the other shards leave out its files.
 *
 * Usage: node scripts/core-reach.ts <shard, such as 2/6> <file for the list> [base]
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { changesOf, CODE, READS_DISK, readTree } from './generator-reach.ts';

// core-reach.test.ts fails when these three differ from vitest.config.ts.
export const SETUPS: readonly string[] = ['src/test/setup.ts', 'src/test/setup-dom.ts'];
const TEST =
  /^(?:src\/.+\.test\.tsx?|(?:api|scripts|packages|apps\/docs\/\.vitepress)\/.+\.test\.ts)$/;
const TEST_OF_OTHERS =
  /\/__kernel-tests__\/|^src\/features\/generation\/worker\/generators\/.+\.test\.ts$|^api\/.+\.integration\.test\.ts$/;
export const isCoreTest = (file: string): boolean => TEST.test(file) && !TEST_OF_OTHERS.test(file);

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

/** Why all tests must run. Each shard finds the same reason, so together they run all files. */
class RunAll extends Error {}

type Selection = Record<'tests' | 'selected', string[]>;

/** All core tests, and those that `changes` can affect. Throws the reason when all must run. */
export function select(root: string, changes: ReturnType<typeof changesOf>): Selection {
  if (changes.length === 0) throw new RunAll('the diff names no file');
  for (const [status, file] of changes) {
    const name = JSON.stringify(file);
    if (!/^[AMD]$/.test(status)) throw new RunAll(`${name} has the git status ${status}`);
    if (!CAN_BE_OUT_OF_REACH.test(file)) throw new RunAll(`${name} can change any test`);
  }

  // The trace also finds a file that still names a deleted one.
  const gone = new Set(changes.filter(([status]) => status === 'D').map(([, file]) => file));
  const { files, read } = readTree(root, gone);
  const tests = [...files].filter((file) => isCoreTest(file) && !gone.has(file)).sort();

  const affected = new Set(changes.flatMap(([, file]) => [file, file.replace(SNAPSHOT, '$1')]));
  const loadedBy = new Map<string, string[]>();
  const traced = new Set(tests);
  for (const file of traced) {
    if (!CODE.test(file) || gone.has(file)) continue;
    const { code, imports, loads, fault } = read(file);
    const canReadAnyFile =
      fault !== undefined ||
      READS_DISK.test(code.replace(MODULE_URL, '')) ||
      [...imports].some((name) => TOOL.test(name) || name.includes('${'));
    if (canReadAnyFile) affected.add(file);
    for (const path of isCoreTest(file) ? [...SETUPS, ...loads] : loads) {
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

// A component test takes about two times as long as another test.
const weigh = (files: readonly string[]): number =>
  files.reduce((sum, file) => sum + (file.endsWith('.tsx') ? 2 : 1), 0);

/**
 * One list for each shard that has work. The tests that always run are slow, and slow
 * each other down, so one shard more keeps each shard below its time in a full run.
 */
export function split({ tests, selected }: Selection, shards: number): string[][] {
  const length = Math.min(shards, Math.ceil((weigh(selected) / weigh(tests)) * shards + 1));
  return Array.from({ length }, (_, list) => selected.filter((_file, i) => i % length === list));
}

function main([shard = '', list = '', base]: string[]): void {
  const { GITHUB_OUTPUT = '/dev/null', GITHUB_STEP_SUMMARY = '/dev/null' } = process.env;
  let report: string;
  try {
    const [index = 0, shards = 0] = shard.split('/').map(Number);
    if (!(index >= 1 && index <= shards)) throw new Error(`"${shard}" is not a shard`);
    const selection = select(process.cwd(), changesOf(process.cwd(), base));
    const lists = split(selection, shards);
    const files = lists[index - 1] ?? [];
    writeFileSync(list, files.join('\0'));
    // Without a file, Vitest runs every test, so a shard without work must not start it.
    appendFileSync(GITHUB_OUTPUT, files.length > 0 ? `list=${list}\n` : 'skip=true\n');
    report = `Core shard ${shard} runs ${files.length} of the ${selection.tests.length} core test files. This pull request can affect ${selection.selected.length} files, and ${lists.length} of the ${shards} shards run them.`;
  } catch (error) {
    if (!(error instanceof RunAll)) throw error;
    report = `Core shard ${shard} runs its share of all core test files: ${error.message}.`;
  }
  console.log(report);
  appendFileSync(GITHUB_STEP_SUMMARY, `${report}\n`);
}

if (process.argv[1]?.endsWith('core-reach.ts')) main(process.argv.slice(2));
