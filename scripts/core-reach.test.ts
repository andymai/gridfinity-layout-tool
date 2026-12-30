import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob } from 'node:path';
import { load } from 'js-yaml';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import vitestConfig from '../vitest.config';
import { select, SETUPS, split, testsOf } from './core-reach';
import { RunAll } from './generator-reach';

const ROOT = join(import.meta.dirname, '..');
const G = 'src/features/generation/worker/generators';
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
  'vitest.config.ts': `const heavyGeneratorIncludes = ['${G}/heavy.test.ts'];`,
  'scripts/build-en-locale.ts': '',
  [`${G}/bin.test.ts`]: "import './__kernel-tests__/kernelInit';\nimport { bin } from '@/bin';",
  [`${G}/__kernel-tests__/kernelInit.ts`]: '',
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
    const { selected } = select('core', root, statuses as [string, string][]);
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
    expect(() => select('core', root, changes)).toThrow(reason);
  });
});

describe('select for the generators', () => {
  const KERNEL = `${G}/__kernel-tests__/kernelInit.ts`;
  const kernelInit = fs.readFileSync(join(ROOT, KERNEL), 'utf8');
  const fontOf = (path: string): string =>
    `import { readFileSync } from 'node:fs';\nreadFileSync(resolve(__dirname, ${path}));`;
  const TESTS: Files = {
    'package.json': '{ "dependencies": { "brepjs": "1", "occt-wasm": "1", "manifold-3d": "1" } }',
    [`${G}/disk.test.ts`]: fontOf("'../fonts/' + name"),
    [`${G}/font.test.ts`]: fontOf('`../fonts/${name}.ttf`'),
    [`${G}/heavy.test.ts`]: "import { bin } from '@/bin';",
    [`${G}/lid.test.ts`]: "import './__kernel-tests__/kernelInit';\nimport '@/helper';",
    [KERNEL]: kernelInit.replace(/^import .*$/gm, '').replace("import('brepkit-wasm')", '{}'),
  };
  const selectFor = (file: string, status = 'M'): string[] =>
    select('generators', root, [[status, file]]).selected.map((test) => test.slice(G.length + 1));
  beforeEach(() => write({ ...TESTS, 'src/helper.ts': '' }));

  it.each([
    ['a file that no generator test loads', 'src/lone.test.ts', []],
    ['the setup file of the dom project', 'src/test/setup-dom.ts', []],
    ['a file that tests load through others', 'src/deep.ts', ['bin.test.ts', 'disk.test.ts']],
    ['a snapshot', `${G}/__snapshots__/lid.test.ts.snap`, ['disk.test.ts', 'lid.test.ts']],
    ['a test of generators-heavy', `${G}/heavy.test.ts`, ['disk.test.ts']],
    ['a picture, which only a test that reads the disk can use', 'public/a.png', ['disk.test.ts']],
  ])('finds the tests of %s', (_, file, expected) => {
    expect(selectFor(file)).toEqual(expected);
  });

  it.each([
    ['a second read', '\nreadFileSync(path);'],
    ['a read through another name', '\nconst read = readFileSync;'],
    ['a read of another file type', "\nreadFileSync(join(process.cwd(), 'src/bin.json'));"],
    ['another import of fs', "\nimport { existsSync } from 'fs';"],
    [
      'a read in the path of a font',
      '\nreadFileSync(join(__dirname, `${readFileSync(list)}.ttf`));',
    ],
  ])('runs each test that loads kernelInit.ts after somebody adds %s', (_, code) => {
    write({ [KERNEL]: `${TESTS[KERNEL]}${code}` });
    expect(selectFor(`${G}/lid.test.ts`)).toEqual(['bin.test.ts', 'disk.test.ts', 'lid.test.ts']);
  });

  it.each([
    ['a font', 'src/fonts/bold.ttf', 'M'],
    ['a font in a folder that takes any file', 'public/bold.ttf', 'M'],
    ['a WASM file', 'public/kernel.wasm', 'A'],
    ['a deleted or renamed file', 'src/deep.ts', 'D'],
    ['the Vitest config', 'vitest.config.ts', 'M'],
    ['a file that the setup loads', 'src/i18n/plural.ts', 'M'],
  ])('runs all tests for %s', (_, file, status) => {
    expect(() => selectFor(file, status)).toThrow(RunAll);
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

it('puts the slowest generator tests in different lists', () => {
  const { tests } = select('generators', ROOT, [['M', 'docs/label-icons.md']]);
  const slow = tests.filter((file) =>
    /connectorSample\.scenario\.test|featureCacheKeyDiscipline/.test(file)
  );
  const lists = split({ tests, selected: tests }, 6);
  expect(slow.length).toBeGreaterThan(1);
  expect(Math.max(...lists.map((list) => list.filter((file) => slow.includes(file)).length))).toBe(
    1
  );
});

it.each([
  ['core 1/9', 'main', 0, 'list=LIST\n', 2, 'runs 2 of the 12 core test files.'],
  ['core 9/9', 'main', 0, 'skip=true\n', 0, 'runs 0 of the 12 core test files.'],
  ['core 1/6 HEAD', 'main', 0, '', 0, 'all core test files: the diff names no file.'],
  ['core 1/6', 'change', 0, '', 0, 'all core test files: HEAD is not a merge commit.'],
  ['core 1/6 gone', 'main', 1, '', 0, "ambiguous argument 'gone'"],
  ['core', 'main', 1, '', 0, '"" is not a shard'],
  ['all 1/6', 'main', 1, '', 0, '"all" is no project'],
  ['generators 1/6', 'main', 0, 'skip=true\n', 0, '0 of the 6 shards run them.'],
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
  const [project = '', shard = '', ...base] = args.split(' ');
  const command = [join(ROOT, 'scripts/core-reach.ts'), project, shard, list, ...base];
  const env = { PATH: process.env.PATH, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY };
  const { status, stderr } = spawnSync('node', command, { cwd: root, env });
  const [files = '', written, summary] = paths.map((path) => fs.readFileSync(path, 'utf8'));
  expect([status, written?.replace(list, 'LIST')]).toEqual([exit, output]);
  expect(files.split('\0').filter(Boolean)).toHaveLength(count);
  expect(exit === 0 ? summary : `${stderr}`).toContain(report);
});

it.each([
  ['core', ['unit', 'dom']],
  ['generators', ['generators']],
] as const)('this repo has the %s tests that vitest.config.ts names', (project, names) => {
  type Project = { name: string; include: string[]; exclude: string[]; setupFiles: string[] };
  const projects = (vitestConfig.test?.projects as { test: Project }[])
    .map(({ test }) => test)
    .filter(({ name }) => (names as readonly string[]).includes(name));
  const setups = new Set(projects.flatMap(({ setupFiles }) => setupFiles));
  expect([...setups]).toEqual(SETUPS[project].map((file) => `./${file}`));
  const tracked = execFileSync('git', ['ls-files', '*.test.*'], { cwd: ROOT, encoding: 'utf8' });
  const files = [...tracked.split('\n'), `${G}/new.test.ts`, `${G}/new.test.tsx`];
  const isIn = (file: string, globs: string[]) => globs.some((glob) => matchesGlob(file, glob));
  const isNamed = (file: string): boolean =>
    projects.some(({ include, exclude }) => isIn(file, include) && !isIn(file, exclude));
  const found = files.filter(testsOf(project, ROOT));
  expect(found).not.toHaveLength(0);
  expect(found).toEqual(files.filter(isNamed));
});

// If this fails, a file that many tests load can now read the disk, so each PR runs them all.
it('this repo runs few tests for a docs page, and each test that reads the workflows', () => {
  const { tests, selected } = select('core', ROOT, [['M', 'docs/label-icons.md']]);
  expect(selected).toContain('scripts/ci-unit-test-gate.test.ts');
  expect(selected.length).toBeLessThan(tests.length / 6);
});

it('this repo runs few generator tests for a file that only one of them loads', () => {
  const file = 'src/features/generation/worker/generators/labelTabBuilder.test.ts';
  const { tests, selected } = select('generators', ROOT, [['M', file]]);
  expect(selected).toContain(file);
  expect(selected.length).toBeLessThan(tests.length / 20);
});

describe.each([
  ['test', 'core', ['--project=unit', '--project=dom']],
  ['test-generators', 'generators', ['--project=generators']],
])('the shards of the job %s in ci.yml', (job, project, projects) => {
  type Step = { id?: string; if?: string; run?: string; with?: object; env?: object };
  const workflow = fs.readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  type Job = { needs?: unknown; steps: Step[] };
  const found = (load(workflow) as { jobs: Record<string, Job | undefined> }).jobs[job];
  const [checkout, node, reach, install, artifacts, run] = found?.steps ?? [];

  it('select their tests before the install, and only if the base is main', () => {
    const isToMain = "github.base_ref == 'main'";
    expect(found).not.toHaveProperty('needs');
    expect(checkout?.with).toEqual({ 'fetch-depth': `\${{ ${isToMain} && 2 || 1 }}` });
    expect(node?.if).toBe(isToMain);
    expect(reach).toMatchObject({ id: 'reach', if: isToMain });
    expect(reach).not.toHaveProperty('continue-on-error');
    expect(reach?.run).toMatch(
      new RegExp(`^node scripts/core-reach\\.ts ${project} "\\$SHARD" "\\$RUNNER_TEMP/[a-z-]+"$`)
    );
    const conditions = [install, artifacts, run].map((step) => step?.if);
    expect(conditions).toEqual(Array(3).fill("steps.reach.outputs.skip != 'true'"));
    // The trace knows only what this command reads.
    expect(artifacts?.run).toBe('pnpm run build:en-locale');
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
    expect(given).toEqual(['vitest', 'run', ...projects, ...args]);
  });
});
