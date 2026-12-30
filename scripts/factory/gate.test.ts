import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const HEAD = 'a'.repeat(40);

/** What the stand-in for GitHub answers. */
const github = vi.hoisted(() => ({
  author: 'andymai',
  headRef: 'fix/a',
  files: [] as string[] | null,
  checks: [] as object[],
  writes: [] as string[],
}));

vi.mock('node:child_process', () => ({
  execFileSync: (_command: string, args: readonly string[]): string => {
    const call = args.join(' ');
    if (call.includes('-X POST') || call.startsWith('workflow')) {
      github.writes.push(call);
      return '';
    }
    if (call.includes('/pulls?state=open')) {
      const { author, headRef } = github;
      const pull = { number: 7, author, headRef, headSha: HEAD, headRepo: 'owner/repo' };
      return JSON.stringify({ ...pull, labels: ['factory:handoff'] });
    }
    if (call.includes('/reviews?')) {
      const review = { id: 1, author: 'greptile-apps[bot]', state: 'APPROVED', commitId: HEAD };
      return JSON.stringify(review);
    }
    if (call.includes('/compare/')) {
      if (github.files === null) throw new Error('HTTP 502');
      return JSON.stringify(github.files.map((path) => ({ path, patch: '' })));
    }
    if (call.includes('Risk review')) return github.checks.map((c) => JSON.stringify(c)).join('\n');
    return call.includes('/runs?branch=') ? 'null' : '';
  },
}));

const riskCheck = (mark: string, conclusion: string | null, title: string) => ({
  ...{ id: 5, name: 'Risk review', status: 'completed', startedAt: '2026-12-29T10:00:00Z' },
  ...{ mark, conclusion, title, summary: 'Why.' },
});

/** Runs the script one time, as the workflow does, and gives the status that it set. */
async function gate(value: Partial<typeof github>): Promise<string | undefined> {
  Object.assign(github, { files: ['api/share.ts'], checks: [], writes: [], ...value });
  vi.resetModules();
  await import('./gate.ts');
  const status = github.writes.find((call) => call.includes('/statuses/'));
  return /state=(\w+ -f description=.*)/.exec(status ?? '')?.[1].replace(' -f description=', ': ');
}

describe('the gate', () => {
  beforeEach(() => {
    vi.stubEnv('GITHUB_REPOSITORY', 'owner/repo');
    vi.stubEnv('GITHUB_REPOSITORY_OWNER', 'owner');
    vi.stubEnv('FACTORY_BASE_REF', 'main');
    vi.stubEnv('FACTORY_ENABLED', 'true');
    vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  const AUTHORS = [
    { author: 'andymai', headRef: 'fix/a' },
    { author: 'andymai', headRef: 'daiku/issue-7-1' },
    { author: 'dependabot[bot]', headRef: 'dependabot/github_actions/x' },
  ];

  it.each(AUTHORS)('holds a risky PR of $author on $headRef until its review', async (pull) => {
    const waits = 'pending: Waiting for the risk review of aaaaaaa';
    expect(await gate(pull)).toBe(waits);
    expect(await gate({ ...pull, checks: [riskCheck('waits', null, 'x')] })).toBe(waits);
    const failed = riskCheck('ended', 'failure', 'The review failed 3 times');
    expect(await gate({ ...pull, checks: [failed] })).toBe(
      'failure: Risk review: The review failed 3 times'
    );
    const clean = riskCheck('clean', 'success', 'No open fault');
    expect(await gate({ ...pull, checks: [clean] })).toMatch(/^success/);
  });

  it('passes a PR that is not risky before its risk check exists', async () => {
    expect(await gate({ files: ['src/shell/a.css'] })).toBe('success: Not an agent PR');
  });

  it('sets nothing when it cannot read the files, and tries again', async () => {
    expect(await gate({ files: null })).toBeUndefined();
    expect(github.writes.join()).toContain('factory-timer.yml -f workflow=factory-gate.yml');
  });
});
