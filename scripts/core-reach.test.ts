import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob } from 'node:path';
import { load } from 'js-yaml';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import vitestConfig from '../vitest.config';
import { isCoreTest, select, SETUPS, split } from './core-reach';

const ROOT = join(import.meta.dirname, '..');
type Files = Readonly<Record<string, string | null>>;

const ALWAYS: Files = {
  'src/always/actual.test.ts': "const deep = vi.importActual<typeof Deep>('./' + 'deep');",
  'src/always/computed.test.ts': 'const load = (path) => import(path);',
  'src/always/glob.test.ts': "const pages = import.meta.glob('./pages/*.md');",
  'src/always/helped.test.ts': "import { pages } from '../helper';",
  'src/always/process.test.ts': "import { spawn } from 'node:child_process';",
  'src/always/template.test.ts': 'const load = (name) => import(`./pages/${name}.ts`);',
  'src/always/tool.test.ts': "import { build } from 'vite';",
  'src/always/unknown.test.ts': "import './not-in-git';",
  'src/always/url.test.ts': "new Worker(new URL('deep.ts', import.meta.url));",
};
const BASE: Files = {
  ...ALWAYS,
  'package.json': '{ "devDependencies": { "vite": "8.0.0" } }',
  'src/test/setup.ts': "vi.mock('@/i18n', async () => await import('@/i18n/plural'));",
  'src/test/setup-dom.ts': '',
  'src/i18n/plural.ts': '',
  'src/helper.ts': "import { readdirSync } from 'node:fs';",
  'src/far.test.tsx': "import { bin } from '@/bin';\nimport type { Page } from '@/page';",
  'src/bin.ts': "export * from './walls';",
  'src/walls/index.ts': "const load = () => import('../deep.js');",
  'src/deep.ts': '',
  'src/page.ts': '',
  'src/worker.test.ts': "new Worker(new URL('./deep.ts', import.meta.url));",
  'src/lone.test.ts': '',
};

let root = '';

function git(...args: string[]): void {
  const options = '-c user.name=t -c user.email=t@example.com -c maintenance.auto=false'.split(' ');
  const env = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null' };
  execFileSync('git', [...options, ...args], { cwd: root, env, stdio: 'ignore' });
}

function write(files: Files): void {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(dirname(join(root, file)), { recursive: true });
    if (text === null) fs.rmSync(join(root, file));
    else fs.writeFileSync(join(root, file), text);
  }
  git('add', '--all');
}

beforeEach(() => {
  root = fs.mkdtempSync(join(tmpdir(), 'core-reach-'));
  git('init', '--quiet', '--initial-branch=main');
  write(BASE);
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('select', () => {
  it.each<[string, Files, string[]]>([
    ['a docs page, which selects only the tests that always run', { 'docs/guide.md': '' }, []],
    ['a file that tests load through others', { 'src/deep.ts': '1' }, ['far.tsx', 'worker.ts']],
    ['a file that a test imports only for its types', { 'src/page.ts': '1' }, []],
    ['a changed test', { 'src/lone.test.ts': '1' }, ['lone.ts']],
    ['a new test', { 'src/new.test.ts': '' }, ['new.ts']],
    ['a deleted test', { 'src/lone.test.ts': null }, []],
    ['a snapshot', { 'src/__snapshots__/lone.test.ts.snap': '' }, ['lone.ts']],
    ['a new file that takes the place of a folder', { 'src/walls.ts': '' }, ['far.tsx']],
    ['a deleted file', { 'src/deep.ts': null }, ['far.tsx', 'worker.ts']],
    ['a renamed file', { 'src/walls/index.ts': null, 'src/walls.ts': '' }, ['far.tsx']],
  ])('finds the tests of %s', (_, files, names) => {
    write(files);
    const statuses = Object.entries(files).map(([file, text]) => [text === null ? 'D' : 'M', file]);
    const { selected } = select(root, statuses as [string, string][]);
    const others = names.map((name) => `src/${name.replace('.', '.test.')}`);
    expect(selected).toEqual([...Object.keys(ALWAYS), ...others]);
  });

  const CONFIG = `package.json apps/docs/package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc .nvmrc
    patches/brepjs.patch vitest.config.ts vite.config.ts tsconfig.test.json src/__mocks__/bin.ts
    src/test/setup.ts .github/workflows/ci.yml .github/actions/setup-pnpm/action.yml
    scripts/build-en-locale.ts scripts/core-reach.ts scripts/generator-reach.ts src/a.py tools/a.ts`;
  type Case = [reason: string, changes: [string, string][]];
  it.each<Case>([
    ...CONFIG.split(/\s+/).map((file): Case => [`"${file}" can change any test`, [['M', file]]]),
    ['"src/deep.ts" has the git status T', [['T', 'src/deep.ts']]],
    ['each test can load a changed file', [['M', 'src/i18n/plural.ts']]],
    ['the diff names no file', []],
  ])('runs all tests because %s', (reason, changes) => {
    expect(() => select(root, changes)).toThrow(reason);
  });
});

it.each([
  [1, 2],
  [20, 4],
  [60, 6],
])('puts %i of 60 files in %i lists, and no list is longer than now', (count, lists) => {
  const tests = Array.from({ length: 60 }, (_, i) => `src/${i}.test.ts${i % 3 ? '' : 'x'}`);
  const found = split({ tests, selected: tests.slice(0, count) }, 6);
  expect(found.flat().sort()).toEqual(tests.slice(0, count).sort());
  expect(found).toHaveLength(lists);
  expect(Math.max(...found.map((list) => list.length))).toBeLessThanOrEqual(10);
});

it.each([
  ['1/9', 'main', 0, 'list=LIST\n', 2, 'runs 2 of the 12 core test files.'],
  ['9/9', 'main', 0, 'skip=true\n', 0, 'runs 0 of the 12 core test files.'],
  ['1/6 HEAD', 'main', 0, '', 0, 'runs its share of all core test files: the diff names no file.'],
  ['1/6', 'change', 1, '', 0, 'Command failed: git rev-parse'],
  ['', 'main', 1, '', 0, '"" is not a shard'],
])('the command for "%s" on %s ends with %i', (args, branch, exit, output, count, report) => {
  git('commit', '--quiet', '--message', 'base');
  git('checkout', '--quiet', '-b', 'change');
  write({ 'src/lone.test.ts': '1' });
  git('commit', '--quiet', '--message', 'change');
  git('checkout', '--quiet', 'main');
  git('merge', '--quiet', '--no-ff', '--no-edit', 'change');
  git('checkout', '--quiet', branch);
  const paths = ['list', 'output', 'summary'].map((name) => join(root, '.git', name));
  for (const path of paths) fs.writeFileSync(path, '');
  const [list = '', GITHUB_OUTPUT, GITHUB_STEP_SUMMARY] = paths;
  const [shard = '', ...base] = args.split(' ');
  const command = [join(ROOT, 'scripts/core-reach.ts'), shard, list, ...base];
  const env = { PATH: process.env.PATH, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY };
  const { status, stderr } = spawnSync('node', command, { cwd: root, env });
  const [files = '', written, summary] = paths.map((path) => fs.readFileSync(path, 'utf8'));
  expect([status, written?.replace(list, 'LIST')]).toEqual([exit, output]);
  expect(files.split('\0').filter(Boolean)).toHaveLength(count);
  expect(exit === 0 ? summary : `${stderr}`).toContain(report);
});

it('this repo has the core tests and the setup files that vitest.config.ts names', () => {
  type Project = { name: string; include: string[]; exclude: string[]; setupFiles: string[] };
  const projects = (vitestConfig.test?.projects as { test: Project }[])
    .map(({ test }) => test)
    .filter(({ name }) => name === 'unit' || name === 'dom');
  const setups = new Set(projects.flatMap(({ setupFiles }) => setupFiles));
  expect([...setups]).toEqual(SETUPS.map((file) => `./${file}`));
  const files = execFileSync('git', ['ls-files', '*.test.*'], { cwd: ROOT, encoding: 'utf8' });
  const isIn = (file: string, globs: string[]) => globs.some((glob) => matchesGlob(file, glob));
  const isNamed = (file: string): boolean =>
    projects.some(({ include, exclude }) => isIn(file, include) && !isIn(file, exclude));
  expect(files.split('\n').filter(isCoreTest)).toEqual(files.split('\n').filter(isNamed));
});

// If this fails, a file that many tests load can now read the disk, so each PR runs them all.
it('this repo runs few tests for a docs page, and each test that reads the workflows', () => {
  const { tests, selected } = select(ROOT, [['M', 'docs/label-icons.md']]);
  expect(selected).toContain('scripts/ci-unit-test-gate.test.ts');
  expect(selected.length).toBeLessThan(tests.length / 6);
});

describe('the core shards of ci.yml', () => {
  type Step = { id?: string; if?: string; run?: string; with?: object; env?: object };
  const workflow = fs.readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  const { test } = (load(workflow) as { jobs: { test: { needs?: unknown; steps: Step[] } } }).jobs;
  const [checkout, , reach, install, artifacts, run] = test.steps;

  it('select their tests before the install, and only if the base is main', () => {
    const isToMain = "github.base_ref == 'main'";
    expect(test.needs).toBeUndefined();
    expect(checkout?.with).toEqual({ 'fetch-depth': `\${{ ${isToMain} && 2 || 1 }}` });
    expect(reach).toMatchObject({ id: 'reach', if: isToMain });
    expect(reach).not.toHaveProperty('continue-on-error');
    expect(reach?.run).toBe('node scripts/core-reach.ts "$SHARD" "$RUNNER_TEMP/core-tests"');
    const conditions = [install, artifacts, run].map((step) => step?.if);
    expect(conditions).toEqual(Array(3).fill("steps.reach.outputs.skip != 'true'"));
    expect(run?.env).toMatchObject({ LIST: '${{ steps.reach.outputs.list }}' });
  });

  it.each([
    ['the list as arguments', 'src/a b.ts\0src/$(touch x).ts', ['src/a b.ts', 'src/$(touch x).ts']],
    ['its share of all files, not an empty list', '', ['--shard=2/6']],
  ])('give Vitest %s', (_, content, args) => {
    const LIST = join(root, 'list');
    fs.writeFileSync(LIST, content);
    fs.writeFileSync(join(root, 'pnpm'), '#!/bin/sh\nprintf "%s\\n" "$@">args\n', { mode: 0o755 });
    const env = { PATH: `${root}:${process.env.PATH}`, LIST, SHARD: '2/6', GIT_REF: 'refs/pull' };
    execFileSync('bash', ['-e', '-c', run?.run ?? ''], { cwd: root, env, stdio: 'ignore' });
    const given = fs.readFileSync(join(root, 'args'), 'utf8').trim().split('\n');
    expect(given).toEqual(['vitest', 'run', '--project=unit', '--project=dom', ...args]);
  });
});
