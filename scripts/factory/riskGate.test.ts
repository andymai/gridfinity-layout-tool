import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseConfig } from './queue.core.ts';
import { REVIEW_LABEL } from './riskGate.core.ts';
import { riskSweep, sweepRisk } from './riskGate.ts';
import type { PullState } from './riskState.ts';

const HEAD = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const TIME = '2026-12-27T10:00:00Z';

/** What the stand-in for GitHub answers. A started review shows in the run list. */
const github = vi.hoisted(() => ({
  pulls: [] as unknown[],
  reads: [] as string[],
  writes: [] as string[],
  summary: '',
  jobs: 'Bad gateway',
  files: ['.github/workflows/ci.yml'],
  runs: [] as { id: number; title: string; status: string; updatedAt?: string }[],
}));

vi.mock('node:timers/promises', () => ({ setTimeout: () => Promise.resolve() }));
vi.mock('./riskState.ts', async (load) => ({
  ...(await load<object>()),
  readRiskState: () => ({ pulls: github.pulls, runnerCurrent: true }),
}));
vi.mock('node:child_process', () => ({
  execFileSync: (_command: string, args: readonly string[]): string => {
    const call = args.join(' ');
    if (!call.includes('-X') && !call.startsWith('workflow')) {
      github.reads.push(/[a-z-]+(?=\?)/.exec(call)?.[0] ?? call);
      if (call.includes(`...${'c'.repeat(40)}`)) throw new Error('HTTP 502');
      const rest = { conclusion: null, createdAt: new Date().toISOString(), updatedAt: TIME };
      if (call.includes('/runs?'))
        return JSON.stringify(github.runs.map((r) => ({ ...rest, ...r })));
      if (call.includes('/jobs?')) return github.jobs;
      if (call.includes('/check-runs/70/')) return '"Process completed with exit code 1."\n"No."';
      if (!call.includes('.files[]')) return '';
      return JSON.stringify(github.files.map((path) => ({ path, patch: '' })));
    }
    if (call.endsWith('/runs/6/cancel')) throw new Error('HTTP 409');
    const [, issue, review] = /issue=(\d+) -f review=(\w+)/.exec(call) ?? [];
    if (review !== undefined) {
      const title = `Factory worker #${issue}, review at ${review}`;
      github.runs.push({ id: 9, title, status: 'queued' });
    }
    const title = /output\[title\]=(.*?) -f/.exec(call)?.[1];
    github.summary = /output\[summary\]=(.*)/.exec(call)?.[1] ?? github.summary;
    github.writes.push(title ?? call.replace(/^.* (?=repos|factory-worker)/, ''));
    return '';
  },
}));

const pull = (value: Partial<PullState> = {}): PullState => ({
  ...{ number: 7, author: 'andymai', headRef: 'fix/ci', headSha: HEAD, headRepo: 'owner/repo' },
  ...{ labels: [], draft: false, merged: false, expired: false, labeled: [] },
  checks: ['Conventional Commit', 'Build', 'Unit Tests Complete', 'Quality', 'Panel layout'].map(
    (name) => ({ name, status: 'completed', conclusion: 'success', appId: 15368, runAttempt: null })
  ),
  ...value,
});
const shown = (mark: 'none' | 'clean' | 'waits', title: string): Pick<PullState, 'shown'> => ({
  shown: {
    ...{ id: 3, title, externalId: mark, mark },
    ...(mark === 'waits'
      ? { status: 'in_progress', conclusion: null }
      : { status: 'completed', conclusion: 'success' }),
  },
});

async function sweep(...pulls: PullState[]) {
  Object.assign(github, { pulls, reads: [], writes: [] });
  const { wakes, failures } = await sweepRisk(parseConfig({}, 'andymai'), true);
  return { writes: github.writes, wakes: wakes.length, failures };
}

const RUNS = 'A review of aaaaaaa runs';
const GATE = 'workflow run factory-gate.yml';
const START = `factory-worker.yml --ref factory/runner -f issue=7 -f review=${HEAD}`;

describe('sweepRisk', () => {
  beforeEach(() => {
    Object.assign(github, { files: ['.github/workflows/ci.yml'], runs: [] });
    vi.stubEnv('GITHUB_REPOSITORY', 'owner/repo');
    vi.stubEnv('FACTORY_BASE_REF', 'main');
    vi.stubEnv('GITHUB_SERVER_URL', 'https://github.com');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('starts one review of a risky PR, and only reads the runs on the next sweep', async () => {
    expect(await sweep(pull())).toEqual({ writes: [RUNS, START], wakes: 1, failures: 0 });
    expect(await sweep(pull(shown('waits', RUNS)))).toEqual({ writes: [], wakes: 1, failures: 0 });
    expect(github.reads).toEqual(['runs']);
  });

  it('reads nothing for a PR that has its final result', async () => {
    await sweep(pull(shown('none', '')), pull({ ...shown('clean', ''), headSha: OLD }));
    expect(github.reads).toEqual([]);
    expect(github.writes).toEqual([]);
  });

  it.each([
    ['dependabot[bot]', 'dependabot/github_actions/x'],
    ['gridfinitylayouttool[bot]', 'release-please--branches--main'],
    ['daiku-kun[bot]', 'fix/x'],
  ])('reviews a risky PR of %s too', async (author, headRef) => {
    expect((await sweep(pull({ author, headRef }))).writes).toEqual([RUNS, START]);
  });

  it('starts a review on a day when new builds used up the cap, and not when reviews did', async () => {
    const day = (title: string) =>
      Array.from({ length: 25 }, (_, id) => ({ id: id + 10, title, status: 'completed' }));
    github.runs = day('Factory worker #6782');
    expect((await sweep(pull())).writes).toEqual([RUNS, START]);
    github.runs = day(`Factory worker #5, review at ${OLD}`);
    expect((await sweep(pull())).writes).toEqual(['Waiting: the daily cap of reviews is reached']);
  });

  it('says in the check why the third review failed', async () => {
    const title = `Factory worker #7, review at ${HEAD}`;
    const failed = { title, status: 'completed', conclusion: 'failure' };
    github.runs = [1, 2, 3].map((id) => ({ id, ...failed }));
    expect((await sweep(pull())).writes).toEqual(['The review of aaaaaaa failed 3 times']);
    expect(github.summary).toContain('GitHub did not give the reason');
    github.jobs = '{"id":70,"name":"Work","conclusion":"failure"}';
    await sweep(pull());
    expect(github.summary).toContain('"Work: No." (https://github.com/owner/repo/actions/runs/');
  });

  it('starts the gate only when it must decide again', async () => {
    const run = async (value: Partial<PullState>): Promise<string[]> => {
      Object.assign(github, { pulls: [pull(value)], writes: [] });
      await riskSweep(parseConfig({}, 'andymai'));
      return github.writes;
    };
    const label = REVIEW_LABEL.allow;
    const allowed = { labels: [label], labeled: [{ label, by: 'andymai', at: TIME }] };
    expect(await run(allowed)).toContain(GATE);
    expect(await run({ draft: true })).not.toContain(GATE);
    const again = REVIEW_LABEL.again;
    const asked = { labels: [again], labeled: [{ label: again, by: 'andymai', at: TIME }] };
    expect(await run({ ...asked, draft: true, ...shown('clean', '') })).toContain(GATE);
    github.files = ['README.md'];
    expect(await run({})).not.toContain(GATE);
  });

  it('marks a PR that touches nothing risky, so no sweep reads its files again', async () => {
    github.files = ['README.md', 'scripts/factory/gate.core.test.ts'];
    expect((await sweep(pull())).writes).toEqual(['No risky file']);
    expect(github.reads.at(-1)).toContain(HEAD);
  });

  it('takes a change with more files than GitHub names as risky', async () => {
    github.files = Array.from({ length: 300 }, (_, i) => `src/${i}.css`);
    expect((await sweep(pull())).writes).toEqual([RUNS, START]);
  });

  // Run 6 ends before the cancel, and GitHub refuses that.
  it.each([5, 6])('cancels review %i of the commit before a push', async (id) => {
    github.runs = [{ id, title: `Factory worker #7, review at ${OLD}`, status: 'in_progress' }];
    const { writes, failures } = await sweep(pull());
    expect(failures).toBe(0);
    expect(writes).toEqual([
      ...(id === 5 ? ['repos/owner/repo/actions/runs/5/cancel'] : []),
      ...[RUNS, START],
    ]);
  });

  it('starts one review for all PRs in the hour after a usage limit', async () => {
    const title = `Factory worker #5, review at ${OLD}`;
    const ended = { id: 4, title, status: 'completed', conclusion: 'success' };
    github.runs = [{ ...ended, updatedAt: new Date().toISOString() }];
    const pulls = [pull(), pull({ number: 9, headSha: OLD })];
    for (const text of (await sweep(...pulls)).writes) expect(text).toContain('at its usage limit');
    github.runs = [ended];
    expect((await sweep(...pulls)).writes).toEqual([RUNS, START, 'Waiting: other reviews run now']);
  });

  it('goes on with the next PR when GitHub does not answer for one', async () => {
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const result = await sweep(pull({ number: 8, headSha: 'c'.repeat(40) }), pull());
    stderr.mockRestore();
    expect(result).toEqual({ writes: [RUNS, START], wakes: 2, failures: 1 });
  });

  it('lets a PR through with the label of a maintainer', async () => {
    const label = REVIEW_LABEL.allow;
    const allowed = { labels: [label], labeled: [{ label, by: 'andymai', at: TIME }] };
    expect((await sweep(pull(allowed))).writes).toEqual(['andymai let this PR through']);
  });
});
