import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { upsertCheck } from './checkRun.ts';
import { readRiskState } from './riskState.ts';

const HEAD = 'a'.repeat(40);
const github = vi.hoisted(() => ({
  merged: [] as object[],
  calls: [] as string[],
  pull: {},
  runner: 'same' as string | null,
}));

vi.mock('node:child_process', () => ({
  execFileSync: (_command: string, args: readonly string[]): string => {
    github.calls.push(args.join(' '));
    if (args[1] === 'graphql') {
      const runnerFile = github.runner === null ? null : { oid: github.runner };
      const repository = {
        ...{ mainFile: { oid: 'same' }, runnerFile },
        ...{ open: { nodes: [github.pull] }, merged: { nodes: github.merged } },
      };
      return JSON.stringify({ data: { repository } });
    }
    return JSON.stringify({ id: 5, name: 'Risk review', appId: 15368, externalId: 'clean' });
  },
}));

const check = (
  databaseId: number,
  name: string,
  conclusion: string | null,
  externalId = 'uuid'
) => ({
  ...{ databaseId, name, conclusion, externalId, title: 't' },
  status: conclusion === null ? 'IN_PROGRESS' : 'COMPLETED',
  checkSuite: { app: { databaseId: 15368 } },
});
const pull = (nodes: object[], hasNextPage = false, oid = HEAD) => ({
  ...{ number: 7, isDraft: false, mergedAt: null, headRefName: 'fix/a', headRefOid: HEAD },
  author: { __typename: 'Bot', login: 'dependabot' },
  headRepository: null,
  labels: { nodes: [{ name: 'risk-review:allow' }] },
  timelineItems: {
    nodes: [
      {
        createdAt: '2026-12-27T10:00:00Z',
        actor: { __typename: 'User', login: 'andymai' },
        label: { name: 'risk-review:allow' },
      },
    ],
  },
  commits: {
    nodes: [
      { commit: { oid, statusCheckRollup: { contexts: { pageInfo: { hasNextPage }, nodes } } } },
    ],
  },
});
const read = (value: object) => {
  github.pull = value;
  return readRiskState().pulls[0];
};

beforeEach(() => {
  Object.assign(github, { calls: [], pull: pull([]), merged: [], runner: 'same' });
  vi.stubEnv('GITHUB_REPOSITORY', 'owner/repo');
  vi.stubEnv('FACTORY_BASE_REF', 'main');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('readRiskState', () => {
  it('reads each PR in the form that the rules use, with one request', () => {
    const nodes = [check(1, 'Build', 'CANCELLED'), {}, check(2, 'Build', 'TIMED_OUT')];
    expect(read(pull(nodes))).toMatchObject({
      author: 'dependabot[bot]',
      headRepo: null,
      labels: ['risk-review:allow'],
      labeled: [{ label: 'risk-review:allow', by: 'andymai', at: '2026-12-27T10:00:00Z' }],
      checks: [
        { id: 2, name: 'Build', status: 'completed', conclusion: 'timed_out', appId: 15368 },
        { id: 1, conclusion: 'cancelled' },
      ],
    });
    expect(github.calls).toHaveLength(1);
  });

  it('knows its own check from a job with the same name', () => {
    const nodes = [check(3, 'Risk review', null, 'waits'), check(4, 'Risk review', 'SUCCESS')];
    expect(read(pull(nodes))?.shown).toMatchObject({ id: 3, status: 'in_progress', mark: 'waits' });
    expect(read(pull(nodes.slice(1)))?.shown).toBeUndefined();
  });

  it.each([
    ['has too many checks for one query', pull([check(1, 'Build', 'SUCCESS')], true)],
    ['is newer than the list of commits', pull([check(1, 'Build', 'SUCCESS')], false, 'b')],
  ])('reads the checks one more time when the head %s', (_name, value) => {
    expect(read(value)).toMatchObject({ checks: [{ id: 5 }], shown: { id: 5, mark: 'clean' } });
    expect(github.calls[1]).toContain(`commits/${HEAD}/check-runs`);
  });

  it('adds the PRs that merged in the last hours', () => {
    github.pull = pull([]);
    const ago = (hours: number) => new Date(Date.now() - hours * 60 * 60_000).toISOString();
    const open = [check(3, 'Risk review', 'NEUTRAL', 'waits')];
    const ended = [...open, check(4, 'Risk review', 'NEUTRAL', 'ended')];
    github.merged = [[], [], open, ended].map((checks, i) => ({
      ...{ ...pull(checks), number: 8 + i, mergedAt: ago(5 + i) },
    }));
    const { pulls } = readRiskState();
    expect(pulls.map((p) => [p.number, p.merged, p.expired])).toEqual([
      [7, false, false],
      [8, true, false],
      [10, true, true],
    ]);
  });

  it.each(['old', null])('says when factory/runner has the worker file "%s"', (runner) => {
    expect(readRiskState().runnerCurrent).toBe(true);
    github.runner = runner;
    expect(readRiskState().runnerCurrent).toBe(false);
  });
});

describe('upsertCheck', () => {
  it('writes only when GitHub shows something else', () => {
    const latest = { id: 5, status: 'in_progress', conclusion: null, title: 't' };
    const next = { conclusion: null, title: 't', summary: 's' };
    upsertCheck('Risk review', HEAD, { ...latest, externalId: 'waits' }, next, 'waits');
    expect(github.calls).toEqual([]);
    upsertCheck('Risk review', HEAD, { ...latest, externalId: 'waits' }, next, 'findings');
    expect(github.calls[0]).toContain('check-runs/5 -f status=in_progress -f external_id=findings');
  });
});
