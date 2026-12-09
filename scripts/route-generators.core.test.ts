import { describe, expect, it, vi } from 'vitest';
import {
  formatSummary,
  parsePositiveInt,
  routeGenerators,
  workflowFile,
  type RouteInput,
} from './route-generators.core.js';

const REPO = 'andymai/gridfinity-layout-tool';
const OWN_RUN = 500;
const SH = ['self-hosted', 'gflt-ci'];
const CLOUD = ['ubuntu-latest'];

interface FakeJob {
  status: string;
  labels: string[];
}

interface FakeActions {
  in_progress?: number[];
  queued?: number[];
  jobs?: Record<number, FakeJob[]>;
}

const PR: RouteInput = {
  selfHostedCi: 'true',
  eventName: 'pull_request',
  headRepo: REPO,
  repository: REPO,
  runId: String(OWN_RUN),
  workflowRef: `${REPO}/.github/workflows/ci.yml@refs/pull/42/merge`,
  apiUrl: 'https://api.github.com',
  token: 'test-token',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function fakeGitHub(actions: FakeActions) {
  return vi.fn((url: string, _init: RequestInit): Promise<Response> => {
    const u = new URL(url);
    const page = Number(u.searchParams.get('page'));
    const perPage = Number(u.searchParams.get('per_page'));
    const pageOf = <T>(items: T[]): T[] => items.slice((page - 1) * perPage, page * perPage);

    if (u.pathname === `/repos/${REPO}/actions/workflows/ci.yml/runs`) {
      const status = u.searchParams.get('status');
      const ids = status === 'in_progress' || status === 'queued' ? (actions[status] ?? []) : [];
      // total_count disagrees with the page on the real API, so the code must not trust it.
      return Promise.resolve(
        json({ total_count: 999, workflow_runs: pageOf(ids).map((id) => ({ id })) })
      );
    }
    const jobsPath = /^\/repos\/[^/]+\/[^/]+\/actions\/runs\/(\d+)\/jobs$/.exec(u.pathname);
    if (jobsPath) {
      const jobs = actions.jobs?.[Number(jobsPath[1])] ?? [];
      return Promise.resolve(json({ total_count: jobs.length, jobs: pageOf(jobs) }));
    }
    return Promise.resolve(json({ message: 'Not Found' }, 404));
  });
}

const running = (labels: string[]): FakeJob => ({ status: 'in_progress', labels });
const queued = (labels: string[]): FakeJob => ({ status: 'queued', labels });
const done = (labels: string[]): FakeJob => ({ status: 'completed', labels });

describe('routeGenerators', () => {
  it('routes to the mini when no other run holds a gflt-ci job', async () => {
    const fetch = fakeGitHub({ in_progress: [OWN_RUN, 101], jobs: { 101: [running(CLOUD)] } });
    const decision = await routeGenerators(PR, fetch);
    expect(decision).toEqual({
      target: 'self',
      reason: 'the runners have room',
      busy: 0,
      runners: 2,
      shards: 2,
    });
  });

  it('routes to the cloud when another run holds both runners', async () => {
    const fetch = fakeGitHub({ in_progress: [101], jobs: { 101: [running(SH), running(SH)] } });
    const decision = await routeGenerators(PR, fetch);
    expect(decision).toMatchObject({ target: 'cloud', reason: 'the runners are full', busy: 2 });
  });

  it('counts queued gflt-ci jobs as busy', async () => {
    const fetch = fakeGitHub({ queued: [102], jobs: { 102: [queued(SH)] } });
    const decision = await routeGenerators(PR, fetch);
    expect(decision).toMatchObject({ target: 'cloud', busy: 1 });
  });

  it('ignores finished gflt-ci jobs and jobs on other runners', async () => {
    const fetch = fakeGitHub({
      in_progress: [101],
      jobs: { 101: [done(SH), done(SH), running(CLOUD), queued(CLOUD)] },
    });
    expect(await routeGenerators(PR, fetch)).toMatchObject({ target: 'self', busy: 0 });
  });

  it("does not count this run's own jobs", async () => {
    const fetch = fakeGitHub({
      in_progress: [OWN_RUN],
      jobs: { [OWN_RUN]: [running(SH), queued(SH)] },
    });
    expect(await routeGenerators(PR, fetch)).toMatchObject({ target: 'self', busy: 0 });
    expect(fetch).not.toHaveBeenCalledWith(
      expect.stringContaining(`/actions/runs/${OWN_RUN}/jobs`),
      expect.anything()
    );
  });

  it('counts a run once when it shows up under both statuses', async () => {
    const fetch = fakeGitHub({
      in_progress: [101],
      queued: [101],
      jobs: { 101: [running(SH), queued(SH)] },
    });
    const decision = await routeGenerators({ ...PR, selfHostedRunners: '4' }, fetch);
    expect(decision).toMatchObject({ target: 'self', busy: 2, runners: 4 });
  });

  it('reads every page of runs', async () => {
    const ids = Array.from({ length: 150 }, (_, i) => 1000 + i);
    const fetch = fakeGitHub({ in_progress: ids, jobs: { 1149: [running(SH)] } });
    expect(await routeGenerators(PR, fetch)).toMatchObject({ target: 'cloud', busy: 1 });
  });

  it('uses SELF_HOSTED_RUNNERS for the pool size', async () => {
    const fetch = fakeGitHub({ in_progress: [101], jobs: { 101: [running(SH), running(SH)] } });
    expect(await routeGenerators({ ...PR, selfHostedRunners: '4' }, fetch)).toMatchObject({
      target: 'self',
      busy: 2,
      runners: 4,
    });
    expect(await routeGenerators({ ...PR, selfHostedRunners: '3' }, fetch)).toMatchObject({
      target: 'cloud',
      busy: 2,
      runners: 3,
    });
  });

  it('sends the token to the API', async () => {
    const fetch = fakeGitHub({});
    await routeGenerators(PR, fetch);
    const init = fetch.mock.calls[0]?.[1];
    expect(new Headers(init?.headers).get('authorization')).toBe('Bearer test-token');
  });

  it.each([
    ['unset', undefined],
    ['false', 'false'],
    ['any value but true', 'TRUE'],
  ])('routes to the cloud without an API call when SELF_HOSTED_CI is %s', async (_, value) => {
    const fetch = fakeGitHub({});
    const decision = await routeGenerators({ ...PR, selfHostedCi: value }, fetch);
    expect(decision).toMatchObject({
      target: 'cloud',
      reason: 'SELF_HOSTED_CI is not true',
      busy: null,
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['a fork', 'someone/gridfinity-layout-tool'],
    ['an unknown head repository', undefined],
  ])('routes a pull request from %s to the cloud without an API call', async (_, headRepo) => {
    const fetch = fakeGitHub({});
    const decision = await routeGenerators({ ...PR, headRepo }, fetch);
    expect(decision).toMatchObject({
      target: 'cloud',
      reason: 'the pull request comes from a fork',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('routes a factory worker branch to the cloud without an API call', async () => {
    const fetch = fakeGitHub({});
    const decision = await routeGenerators({ ...PR, headRef: 'daiku/issue-12-345' }, fetch);
    expect(decision).toMatchObject({
      target: 'cloud',
      reason: 'the pull request comes from the factory worker',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('routes a push to the cloud', async () => {
    const fetch = fakeGitHub({});
    const decision = await routeGenerators(
      { ...PR, eventName: 'push', headRepo: undefined },
      fetch
    );
    expect(decision).toMatchObject({ target: 'cloud', reason: 'not a pull request' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('routes to the cloud when the API returns an error status', async () => {
    const fetch = vi.fn(() => Promise.resolve(json({ message: 'Forbidden' }, 403)));
    const decision = await routeGenerators(PR, fetch);
    expect(decision.target).toBe('cloud');
    expect(decision.reason).toMatch(/^the job count failed: .*HTTP 403$/);
    expect(decision.busy).toBeNull();
  });

  it('routes to the cloud when the request throws', async () => {
    const fetch = vi.fn(() => Promise.reject(new TypeError('fetch failed')));
    expect(await routeGenerators(PR, fetch)).toMatchObject({
      target: 'cloud',
      reason: 'the job count failed: fetch failed',
    });
  });

  it('routes to the cloud when a response has an unexpected shape', async () => {
    const fetch = vi.fn(() => Promise.resolve(json({ runs: [] })));
    const decision = await routeGenerators(PR, fetch);
    expect(decision.target).toBe('cloud');
    expect(decision.reason).toContain('no "workflow_runs" array');
  });

  it('routes to the cloud when the workflow file is unknown', async () => {
    const fetch = fakeGitHub({});
    const decision = await routeGenerators({ ...PR, workflowRef: undefined }, fetch);
    expect(decision.target).toBe('cloud');
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('parsePositiveInt', () => {
  it.each([
    [undefined, 2],
    ['', 2],
    ['abc', 2],
    ['0', 2],
    ['-1', 2],
    ['1.5', 2],
    ['3', 3],
    [' 4 ', 4],
  ])('reads %j as %i', (raw, expected) => {
    expect(parsePositiveInt(raw, 2)).toBe(expected);
  });
});

describe('workflowFile', () => {
  it('reads the file name from the workflow ref', () => {
    expect(workflowFile(`${REPO}/.github/workflows/ci.yml@refs/pull/42/merge`)).toBe('ci.yml');
  });
});

describe('formatSummary', () => {
  it('names the pool, the busy count and the runner count', () => {
    const text = formatSummary({
      target: 'self',
      reason: 'the runners have room',
      busy: 0,
      runners: 2,
      shards: 2,
    });
    expect(text).toContain('self-hosted');
    expect(text).toContain('jobs in other runs: 0');
    expect(text).toContain('Runners: 2');
  });

  it('says when the route did not count', () => {
    const text = formatSummary({
      target: 'cloud',
      reason: 'not a pull request',
      busy: null,
      runners: 2,
      shards: 2,
    });
    expect(text).toContain('cloud');
    expect(text).toContain('not counted');
  });
});
