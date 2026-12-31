import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = join(import.meta.dirname, 'check-component-structure.sh');
const COMPONENTS = 'src/features/x/components';
const ENV_WITHOUT_GIT_VARS = { PATH: process.env.PATH };

const localesThroughPipe = spawnSync('bash', ['-c', 'locale -a | cat'], { encoding: 'utf8' });
const HAS_EN_US_UTF8 = /^en_US\.utf-?8$/im.test(localesThroughPipe.stdout);

describe.each(['en_US.UTF-8', 'C'])('check-component-structure.sh under LC_ALL=%s', (locale) => {
  let root: string;
  let repo: string;

  beforeEach((ctx) => {
    ctx.skip(
      locale === 'en_US.UTF-8' && !HAS_EN_US_UTF8,
      'this machine does not have the en_US.UTF-8 locale (locale -a)'
    );
    root = mkdtempSync(join(tmpdir(), 'component-structure-'));
    repo = join(root, 'repo');
    mkdirSync(repo);
    execFileSync('git', ['init', '-q'], { cwd: repo, env: ENV_WITHOUT_GIT_VARS });
  });

  afterEach(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  function stage(file: string): void {
    const path = join(repo, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, 'export const a = 1;\n');
    execFileSync('git', ['add', file], { cwd: repo, env: ENV_WITHOUT_GIT_VARS });
  }

  function check(): { status: number | null; stdout: string } {
    const localeCollation = join(root, 'locale-collation.sh');
    writeFileSync(localeCollation, 'shopt -u globasciiranges 2>/dev/null || true\n');
    const { status, stdout } = spawnSync('bash', [SCRIPT], {
      cwd: repo,
      encoding: 'utf8',
      env: { ...ENV_WITHOUT_GIT_VARS, LC_ALL: locale, BASH_ENV: localeCollation },
    });
    return { status, stdout };
  }

  it('blocks a component without a sibling test', () => {
    stage(`${COMPONENTS}/Foo/Foo.tsx`);

    const { status, stdout } = check();

    expect(stdout).toContain('Component structure violations (1)');
    expect(stdout).toContain(`${COMPONENTS}/Foo/Foo.tsx (missing sibling test`);
    expect(status).toBe(1);
  });

  it('blocks a component at the components/ root', () => {
    stage(`${COMPONENTS}/Foo.tsx`);

    const { status, stdout } = check();

    expect(stdout).toContain('Component structure violations (1)');
    expect(stdout).toContain(`${COMPONENTS}/Foo.tsx (must be in a named folder`);
    expect(status).toBe(1);
  });

  it('allows a lowercase utility without a test', () => {
    stage(`${COMPONENTS}/Foo/fooUtils.ts`);

    expect(check()).toEqual({ status: 0, stdout: '' });
  });

  it.each(['Foo.test.tsx', 'Foo.test.ts'])('allows a component with a sibling %s', (test) => {
    stage(`${COMPONENTS}/Foo/Foo.tsx`);
    stage(`${COMPONENTS}/Foo/${test}`);

    expect(check()).toEqual({ status: 0, stdout: '' });
  });
});
