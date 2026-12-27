import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { load } from 'js-yaml';
import { afterEach, describe, expect, it } from 'vitest';
import vitestConfig from '../vitest.config';
import { ALIASES, reach, reasonToRun, SETUP, TESTS } from './generator-reach';

const ROOT = join(import.meta.dirname, '..');
const GENERATORS = 'src/features/generation/worker/generators';

type Files = Readonly<Record<string, string | null>>;

const BASE: Files = {
  'package.json': '{ "devDependencies": { "vitest": "5.0.0" } }',
  'vitest.config.ts': "import { defineConfig } from 'vitest/config';",
  'scripts/build-en-locale.ts': '',
  'src/test/setup.ts': "vi.mock('@/i18n', async () => await import('@/i18n/plural'));",
  'src/i18n/plural.ts': '',
  [`${GENERATORS}/bin.test.ts`]: `
import type { Settings } from '@/shell/settings';
import {
  bin,
} from './bin';
// As in 'src/shell/App.tsx'.
const cases = import.meta.glob('./cases/*.ts', { eager: true });
const rule = readFileSync(join(__dirname, '..', '..', 'rules', name));
const note = readFileSync(\`\${__dirname}/../../notes/\${name}.md\`);
const page = readFileSync(process.cwd() + '/docs/pages/' + name);
const hint = readFileSync(__dirname + '/../../hints/' + name);`,
  [`${GENERATORS}/places.test.ts`]: "const sources = listSources('src/places');",
  [`${GENERATORS}/bin.ts`]: "export * from '@/shared/walls';",
  [`${GENERATORS}/cases/tall.ts`]: "import '../../../../../shared/tall';",
  'src/shared/walls/index.ts': "const load = () => import('../deep.js');",
  'src/shared/deep.ts': '',
  'src/shared/tall.ts': '',
  'src/shell/App.tsx': "import '@/shared/deep';",
  'src/places/store.ts': '',
  'docs/guide.md': '',
};

let root = '';
afterEach(() => rmSync(root, { recursive: true, force: true }));

const git = (...args: string[]): string =>
  execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
  );

function commit(files: Files): void {
  for (const [file, text] of Object.entries(files)) {
    const path = join(root, file);
    mkdirSync(dirname(path), { recursive: true });
    if (text === null) rmSync(path);
    else writeFileSync(path, text);
  }
  git('add', '--all');
  git('commit', '--quiet', '--message', 'change');
}

/** Checks out the merge of a pull request, after `main` got a commit of its own. */
function pullRequest(change: Files, base: Files = {}): void {
  root = mkdtempSync(join(tmpdir(), 'generator-reach-'));
  git('init', '--quiet', '--initial-branch=main');
  commit({ ...BASE, ...base });
  git('checkout', '--quiet', '-b', 'change');
  commit(change);
  git('checkout', '--quiet', 'main');
  commit({ [`${GENERATORS}/other.ts`]: '' });
  git('merge', '--quiet', '--no-ff', '--no-edit', 'change');
}

describe('reasonToRun', () => {
  it.each<[string, Files]>([
    ['a docs page', { 'docs/guide.md': 'new' }],
    ['source that no generator test loads', { 'src/shell/App.tsx': 'new' }],
    ['new files that nothing loads', { 'api/new.ts': 'new', 'README.md': 'new' }],
    ['a file that they import only for its types', { 'src/shell/settings.ts': 'new' }],
  ])('is null for %s', (_, change) => {
    pullRequest(change);
    expect(reasonToRun(root)).toBeNull();
  });

  it.each([
    ['a generator', `${GENERATORS}/bin.ts`],
    ['a file that they load through other files', 'src/shared/deep.ts'],
    ['a file that a globbed file loads', 'src/shared/tall.ts'],
    ['a file that the setup loads', 'src/i18n/plural.ts'],
    ['a new file that takes the place of a folder', 'src/shared/walls.ts'],
    ['a file that they read by a path in parts', 'src/features/generation/rules/lip.md'],
    ['a file that they read by a template', 'src/features/generation/notes/lip.md'],
    ['a file that they read by a sum of strings', 'docs/pages/lip.md'],
    ['a file that they read by a sum with dots', 'src/features/generation/hints/lip.md'],
    ['a file in a folder that a test names', 'src/places/store.ts'],
    ['what makes en.json', 'scripts/build-en-locale.ts'],
  ])('finds %s', (_, file) => {
    pullRequest({ 'docs/guide.md': 'new', [file]: 'new' });
    expect(reasonToRun(root)).toBe(`they can load "${file}"`);
  });

  it.each([
    ['a font', 'src/shared/fonts/bold.ttf'],
    ['a fixture', 'src/shell/fixture.json'],
    ['a snapshot', `${GENERATORS}/__snapshots__/bin.test.ts.snap`],
    ['an automatic mock', 'src/shell/__mocks__/App.tsx'],
    ['the packages', 'package.json'],
    ['the lockfile', 'pnpm-lock.yaml'],
    ['the Vitest config', 'vitest.config.ts'],
    ['the workflow', '.github/workflows/ci.yml'],
    ['the setup action', '.github/actions/setup-pnpm/action.yml'],
    ['this script', 'scripts/generator-reach.ts'],
    ['an unknown file type', 'src/shell/tool.py'],
    ['an unknown folder', 'tools/new.ts'],
  ])('does not look for %s in the trace', (_, file) => {
    pullRequest({ [file]: 'new' });
    expect(reasonToRun(root)).toBe(`"${file}" can change any test`);
  });

  it.each<[string, Files]>([
    ['deleted', { 'docs/guide.md': null }],
    ['renamed', { 'docs/guide.md': null, 'docs/manual.md': '' }],
  ])('is the status of a %s file', (_, change) => {
    pullRequest(change);
    expect(reasonToRun(root)).toBe('"docs/guide.md" has the git status D');
  });

  it.each([
    ['a path that it cannot find', "import './gone';"],
    ['a name that is no package', "import { a } from '~/shared/a';"],
    ['a computed import', 'const load = (path) => import(path);'],
    ['a computed import behind a space', 'const load = (path) => import (path);'],
    ['a computed import with comments', 'const load = (path) => import(/* a */ // b\n path);'],
    ['an import of a sum', "const load = (end) => import('./tall' + end);"],
    ['a child process', "import { spawn } from 'node:child_process';"],
  ])('throws when the tests load %s', (_, code) => {
    pullRequest({ 'docs/guide.md': 'new' }, { 'src/shared/deep.ts': code });
    expect(() => reasonToRun(root)).toThrow('src/shared/deep.ts');
  });
});

it.each([
  ['skips', 'main', 'docs/guide.md', [0, 'skip=true\n', expect.stringMatching(/^No generator/)]],
  ['runs the tests', 'main', 'src/shared/deep.ts', [0, '', '']],
  ['fails when HEAD is no merge commit, so has no diff', 'change', 'docs/guide.md', [1, '', '']],
])('the command %s', (_, branch, file, result) => {
  pullRequest({ [file]: 'new' });
  git('checkout', '--quiet', branch);
  const reports = [join(root, '.git/output'), join(root, '.git/summary')];
  for (const report of reports) writeFileSync(report, '');
  const [GITHUB_OUTPUT, GITHUB_STEP_SUMMARY] = reports;
  const { status } = spawnSync(process.execPath, [join(ROOT, 'scripts/generator-reach.ts')], {
    cwd: root,
    env: { PATH: process.env.PATH, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY },
  });
  expect([status, ...reports.map((report) => readFileSync(report, 'utf8'))]).toEqual(result);
});

it('the trace starts from what vitest.config.ts gives the generators project', () => {
  const projects = vitestConfig.test?.projects as { test: Record<string, unknown> }[];
  expect(projects.find(({ test }) => test.name === 'generators')?.test).toMatchObject({
    include: [TESTS],
    setupFiles: [`./${SETUP}`],
  });
  expect(vitestConfig.test).not.toHaveProperty('setupFiles');
  expect(vitestConfig.test).not.toHaveProperty('globalSetup');
  const aliases = Object.entries(ALIASES).map(([alias, path]) => [alias, join(ROOT, path)]);
  expect(vitestConfig.resolve?.alias).toEqual(Object.fromEntries(aliases));
});

// If this fails, no pull request skips the generator shards.
it('the trace of this repo ends, and leaves the app entry out of reach', () => {
  const files = reach(ROOT);
  expect(files).toContain('src/shared/fonts/assets/AtkinsonHyperlegible-Regular.ttf');
  expect(files).not.toContain('src/main.tsx');
});

it('ci.yml decides in each shard, and runs the tests unless the script says to skip', () => {
  const workflow = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  const { jobs } = load(workflow) as {
    jobs: { 'test-generators': { needs?: unknown; steps: Record<string, unknown>[] } };
  };
  const { needs, steps } = jobs['test-generators'];
  expect(needs).toBeUndefined();
  expect(steps[0]?.with).toEqual({ 'fetch-depth': 2 });
  expect(steps[2]).toMatchObject({ id: 'reach', 'continue-on-error': true });
  expect(steps[2]?.run).toBe('node scripts/generator-reach.ts');
  // The script knows only what this command reads.
  expect(steps[4]?.run).toBe('pnpm run build:en-locale');
  const unlessSkipped = "steps.reach.outputs.skip != 'true'";
  expect(steps.slice(3).map((step) => step.if)).toEqual(Array(3).fill(unlessSkipped));
});
