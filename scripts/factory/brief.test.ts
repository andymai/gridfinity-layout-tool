import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../..');
const BRANCH = 'daiku/issue-5-1';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function fixBrief(taskLabels: readonly string[]): {
  status: number | null;
  stderr: string;
  out: string;
} {
  const bin = mkdtempSync(join(tmpdir(), 'factory-brief-bin-'));
  const out = mkdtempSync(join(tmpdir(), 'factory-brief-out-'));
  dirs.push(bin, out);
  const issue = {
    number: 5,
    title: 'fix: a thing',
    body: '',
    html_url: 'https://github.com/o/r/issues/5',
    user: { login: 'andymai' },
    labels: taskLabels.map((name) => ({ name })),
    assignees: [],
    created_at: '2026-12-27T17:00:00Z',
    state: 'open',
  };
  const pull = {
    number: 9,
    state: 'open',
    author: 'andymai',
    headRef: BRANCH,
    headSha: 'a',
    headRepo: 'o/r',
    labels: ['factory:fixing'],
    mergeable: true,
  };
  writeFileSync(join(bin, 'issue'), JSON.stringify(issue));
  writeFileSync(join(bin, 'pull'), JSON.stringify(pull));
  writeFileSync(
    join(bin, 'gh'),
    `#!/bin/bash
case "$*" in
  *check-runs*) printf '{"name":"%s"}\\n' 'Risk review' Build ;;
  *comments*|*/events*) ;;
  *compare*|*actions/workflows*) echo null ;;
  *pulls/9*) cat '${bin}/pull' ;;
  *issues/5*) cat '${bin}/issue' ;;
esac
`
  );
  writeFileSync(join(bin, 'git'), '#!/bin/bash\necho a\n');
  for (const name of ['gh', 'git']) chmodSync(join(bin, name), 0o755);
  const { status, stderr } = spawnSync(
    process.execPath,
    ['scripts/factory/factory.ts', 'brief', '5'],
    {
      cwd: ROOT,
      env: {
        PATH: `${bin}:${process.env.PATH}`,
        GITHUB_REPOSITORY: 'o/r',
        GITHUB_REPOSITORY_OWNER: 'andymai',
        GITHUB_SERVER_URL: 'https://github.com',
        GITHUB_RUN_ID: '1',
        FACTORY_BASE_REF: 'main',
        FACTORY_BRANCH: BRANCH,
        FACTORY_DIR: out,
        FACTORY_PR: '9',
      },
      encoding: 'utf8',
    }
  );
  return { status, stderr, out };
}

describe('the brief of a fix round', () => {
  it('names a failed job, and not the risk review, which has no log', () => {
    const { out } = fixBrief(['factory:pr-open']);
    const brief = readFileSync(join(out, 'brief.md'), 'utf8');
    expect(brief).toContain('### Build');
    expect(brief).not.toContain('### Risk review');
  });

  it.each(['needs-design', 'feature'])(
    'is not written when the task has the %s label, and names it',
    (label) => {
      const { status, stderr, out } = fixBrief(['factory:pr-open', 'priority: medium', label]);
      expect(status).not.toBe(0);
      expect(stderr).toContain(`#5 has the ${label} label`);
      expect(existsSync(join(out, 'brief.md'))).toBe(false);
    }
  );
});
