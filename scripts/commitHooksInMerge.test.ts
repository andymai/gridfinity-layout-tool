import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const HOOKS = join(import.meta.dirname, '..', '.claude', 'hooks');
const INPUT = JSON.stringify({ tool_input: { command: 'git commit --no-edit' } });

const repos: string[] = [];

function git(repo: string, ...args: string[]): void {
  const config = ['user.email=t@t', 'user.name=t', 'maintenance.auto=false', 'gc.auto=0'];
  execFileSync('git', [...config.flatMap((entry) => ['-c', entry]), ...args], {
    cwd: repo,
    stdio: 'ignore',
  });
}

function stage(dir: string, file: string, text: string): void {
  writeFileSync(join(dir, 'src', file), text);
  git(dir, 'add', '.');
}

afterEach(() => {
  for (const dir of repos.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const SAFE = (n: number): string => `export const n = ${n};\n`;
const SPACER = Array.from({ length: 12 }, (_, i) => `export const s${i} = ${i};\n`).join('');

describe.each([
  {
    hook: 'dangerous-patterns.sh',
    bad: 'export const run = () => redis.eval(SCRIPT);\n',
  },
  {
    hook: 'a11y-check.sh',
    bad: 'export const X = () => <div onClick={go}>x</div>;\n',
  },
])('$hook', ({ hook, bad }) => {
  function output(dir: string): { status: number | null; stderr: string } {
    const { status, stderr } = spawnSync('bash', [join(HOOKS, hook)], {
      cwd: dir,
      input: INPUT,
      encoding: 'utf8',
    });
    return { status, stderr };
  }

  /** An open merge of `main` into a branch that changed `both.tsx` and `ours.tsx`. */
  function merging(mainText: { theirs: string; both: string }): string {
    const dir = mkdtempSync(join(tmpdir(), 'merge-hook-'));
    repos.push(dir);
    mkdirSync(join(dir, 'src'));
    git(dir, 'init', '-q', '-b', 'main');
    stage(dir, 'theirs.tsx', SAFE(1));
    stage(dir, 'both.tsx', `${SAFE(1)}${SPACER}`);
    stage(dir, 'ours.tsx', SAFE(1));
    git(dir, 'commit', '-qm', 'init');
    git(dir, 'checkout', '-q', '-b', 'feat');
    stage(dir, 'both.tsx', `${SAFE(2)}${SPACER}`);
    stage(dir, 'ours.tsx', SAFE(2));
    git(dir, 'commit', '-qm', 'feat');
    git(dir, 'checkout', '-q', 'main');
    stage(dir, 'theirs.tsx', mainText.theirs);
    stage(dir, 'both.tsx', `${SAFE(1)}${SPACER}${mainText.both}`);
    git(dir, 'commit', '-qm', 'main');
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'main');
    git(dir, 'checkout', '-q', 'feat');
    git(dir, 'merge', '--no-commit', '--no-ff', 'main');
    return dir;
  }

  it('allows a merge when only files that are the same as on the other side match', () => {
    const dir = merging({ theirs: bad, both: 'export const m = 1;\n' });
    expect(output(dir)).toEqual({ status: 0, stderr: '' });
  });

  it('blocks a merge of a branch that is not on origin/main', () => {
    const dir = merging({ theirs: bad, both: 'export const m = 1;\n' });
    git(dir, 'update-ref', 'refs/remotes/origin/main', 'main~1');
    const { status, stderr } = output(dir);
    expect(status).toBe(2);
    expect(stderr).toContain('src/theirs.tsx');
  });

  it('blocks a merge when there is no origin/main', () => {
    const dir = merging({ theirs: bad, both: 'export const m = 1;\n' });
    git(dir, 'update-ref', '-d', 'refs/remotes/origin/main');
    expect(output(dir).status).toBe(2);
  });

  it('blocks a pattern that the merge commit adds to a file', () => {
    const dir = merging({ theirs: bad, both: 'export const m = 1;\n' });
    stage(dir, 'ours.tsx', bad);
    const { status, stderr } = output(dir);
    expect(status).toBe(2);
    expect(stderr).toContain('src/ours.tsx');
    expect(stderr).not.toContain('src/theirs.tsx');
  });

  it('blocks a pattern in a file of the other side that the merge commit changes', () => {
    const dir = merging({ theirs: SAFE(3), both: 'export const m = 1;\n' });
    stage(dir, 'theirs.tsx', `${SAFE(3)}${bad}`);
    expect(output(dir).status).toBe(2);
  });

  it('blocks a pattern in a file that both sides changed', () => {
    const dir = merging({ theirs: SAFE(3), both: bad });
    const { status, stderr } = output(dir);
    expect(status).toBe(2);
    expect(stderr).toContain('src/both.tsx');
  });

  it('blocks a pattern in a normal commit', () => {
    const dir = merging({ theirs: bad, both: 'export const m = 1;\n' });
    git(dir, 'commit', '-qm', 'merge');
    stage(dir, 'ours.tsx', bad);
    const { status, stderr } = output(dir);
    expect(status).toBe(2);
    expect(stderr).toContain('src/ours.tsx');
  });
});
