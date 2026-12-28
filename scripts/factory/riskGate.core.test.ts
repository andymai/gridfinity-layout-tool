import { describe, expect, it, vi } from 'vitest';
import type { ReviewRecord } from './review.core.ts';
import {
  REVIEW_WAKE_MIN,
  describeAreas,
  planReview,
  type ReviewRun,
  type RiskInput,
  type RiskPull,
} from './riskGate.core.ts';

const HEAD = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const at = (hour: number): string => `2026-12-27T${String(hour).padStart(2, '0')}:00:00Z`;

const pull = (value: Partial<RiskPull> = {}): RiskPull => ({
  number: 7,
  author: 'andymai',
  headRef: 'fix/sync',
  headSha: HEAD,
  headRepo: 'owner/repo',
  labels: [],
  draft: false,
  ...value,
});
const FAULT = { title: 't', file: 'f', input: 'i', result: 'r', expected: 'e' };
const record = (sha: string, hour: number, open: number): ReviewRecord => ({
  sha,
  startedAt: at(hour),
  complete: true,
  open: Array.from({ length: open }, (_, i) => ({ id: `R${i + 1}`, ...FAULT })),
  closed: [],
});
const run = (value: Partial<ReviewRun> = {}): ReviewRun => ({
  id: 1,
  pr: 7,
  sha: HEAD,
  status: 'completed',
  conclusion: 'failure',
  createdAt: at(8),
  updatedAt: at(8),
  ...value,
});
type Results = ReturnType<RiskInput['results']>;
const input = (value: Partial<RiskInput & Results> = {}): RiskInput => ({
  pull: pull(),
  repo: 'owner/repo',
  runs: [],
  allowedBy: null,
  againAt: null,
  ci: { kind: 'passed' },
  results: () => ({ records: value.records ?? [], repliedAt: value.repliedAt ?? null }),
  hold: () => null,
  ...value,
});
const verdict = (value: Partial<RiskInput & Results>) => {
  const { check, mark, start } = planReview(input(value));
  return { is: check.conclusion, title: check.title, mark, start };
};

const noRead = (): never => {
  throw new Error('This costs a request.');
};

describe('planReview', () => {
  it('starts a review of a commit whose required checks passed', () => {
    expect(planReview(input())).toMatchObject({
      check: { conclusion: null, title: 'A review of aaaaaaa runs' },
      mark: 'waits',
      start: true,
      wakeMin: REVIEW_WAKE_MIN,
    });
  });

  it.each<[string, Partial<RiskInput>]>([
    ['a draft', { pull: pull({ draft: true }) }],
    ['pending checks', { ci: { kind: 'pending' } }],
    ['red checks', { ci: { kind: 'failed', failed: ['Build'], retryable: [] } }],
    ['a review that runs now', { runs: [run({ status: 'in_progress', conclusion: null })] }],
  ])('waits with %s, and reads no comment for that', (_name, value) => {
    expect(verdict({ ...value, results: noRead })).toMatchObject({
      is: null,
      mark: 'waits',
      start: false,
    });
  });

  it('starts nothing while something holds the reviews', () => {
    const hold = () => ({ why: 'other reviews run now', wakeMin: 7 });
    expect(planReview(input({ hold }))).toMatchObject({
      check: { conclusion: null, title: 'Waiting: other reviews run now' },
      start: false,
      wakeMin: 7,
    });
    const shownTitle = 'Waiting: other reviews run now';
    expect(verdict({ hold, shownTitle, results: noRead }).title).toBe(shownTitle);
    const records = [record(HEAD, 9, 0)];
    expect(verdict({ hold, shownTitle: 'Waiting: x', records }).is).toBe('success');
    const free = vi.fn(() => null);
    expect(verdict({ hold: free, shownTitle }).start).toBe(true);
    expect(free).toHaveBeenCalledTimes(1);
  });

  it('passes only on a clean result for the head commit', () => {
    expect(verdict({ records: [record(HEAD, 9, 0)] })).toMatchObject({
      is: 'success',
      mark: 'clean',
    });
    expect(verdict({ records: [record(OLD, 9, 0)] })).toMatchObject({ is: null, start: true });
    expect(verdict({ records: [record(HEAD, 9, 2)] })).toEqual({
      is: 'failure',
      title: '2 open findings in aaaaaaa',
      mark: 'findings',
      start: false,
    });
  });

  it('decides again after a reply to a finding, once', () => {
    const records = [record(HEAD, 9, 1)];
    expect(verdict({ records, repliedAt: at(10) })).toMatchObject({ is: null, start: true });
    const after = [...records, record(HEAD, 11, 1)];
    expect(verdict({ records: after, repliedAt: at(10) }).is).toBe('failure');
  });

  it('starts no fourth round until a maintainer asks for one', () => {
    const records = [record(OLD, 7, 1), record(OLD, 8, 2), record(OLD, 9, 1)];
    expect(verdict({ records, repliedAt: at(10) })).toEqual({
      is: 'failure',
      title: 'The approach needs a new look',
      mark: 'waits',
      start: false,
    });
    expect(verdict({ records, againAt: at(10) })).toMatchObject({ is: null, start: true });
    const clean = [record(OLD, 7, 1), record(OLD, 8, 0), record(OLD, 9, 1)];
    expect(verdict({ records: clean })).toMatchObject({ is: null, start: true });
  });

  it('starts a review while one of an older commit still runs', () => {
    const live = run({ sha: OLD, status: 'in_progress', conclusion: null });
    expect(verdict({ runs: [live] })).toMatchObject({ is: null, start: true });
  });

  it('tries a failed run again, and stops after three', () => {
    const runs = [run({ id: 1 }), run({ id: 2, conclusion: 'timed_out' })];
    expect(verdict({ runs })).toMatchObject({ is: null, start: true });
    const three = [...runs, run({ id: 3, conclusion: 'cancelled' })];
    expect(verdict({ runs: three })).toMatchObject({ is: 'failure', start: false });
    expect(verdict({ runs: three, againAt: at(9) })).toMatchObject({ is: null, start: true });
    const limited = runs.map((r) => ({ ...r, conclusion: 'success' }));
    expect(verdict({ runs: [...limited, ...three.slice(1)] }).start).toBe(true);
  });

  it('never runs the code of a fork, and does not let one through with a label', () => {
    const fork = { pull: pull({ headRepo: 'stranger/repo' }), records: [record(HEAD, 9, 0)] };
    expect(verdict(fork)).toMatchObject({ is: 'failure', start: false });
    expect(verdict({ ...fork, allowedBy: 'andymai' })).toMatchObject({ is: 'failure' });
    expect(planReview(input(fork)).check.summary).toContain('a branch of this repository');
  });

  it('lets a PR through when a maintainer says so', () => {
    const records = [record(HEAD, 9, 2)];
    expect(verdict({ records, allowedBy: 'andymai' })).toMatchObject({ is: 'success' });
  });
});

describe('describeAreas', () => {
  it('names only the first risky files of a very large change', () => {
    const files = Array.from({ length: 3000 }, (_, i) => `scripts/factory/file${i}.ts`);
    const summary = describeAreas(new Map([['ci', files]] as const));
    expect(summary).toContain('file19.ts, and 2980 more)');
    expect(summary.length).toBeLessThan(2_000);
  });
});
