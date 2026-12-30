import { describe, expect, it, vi } from 'vitest';
import type { ReviewRecord } from './review.core.ts';
import {
  MAX_REVIEW_MS,
  REVIEW_LABEL,
  REVIEW_WAKE_MIN,
  describeAreas,
  holdReason,
  isSettled,
  lastEnded,
  planReview,
  pullForCheck,
  readLabels,
  reviewRuns,
  riskVerdict,
  runsToday,
  staleReviews,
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
  merged: false,
  expired: false,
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

  it('starts no review for a PR that merged too long ago, and still shows a late result', () => {
    const expired = { pull: pull({ merged: true, expired: true }), hold: noRead } as const;
    const shownTitle = 'Waiting: other reviews run now';
    expect(verdict({ ...expired, shownTitle })).toMatchObject({
      ...{ is: 'failure', start: false },
      ...{ title: 'No review in the 6 hours after the merge', mark: 'ended' },
    });
    expect(verdict({ ...expired, runs: [run({ status: 'queued' })] })).toMatchObject({
      ...{ is: null, mark: 'waits' },
    });
    expect(verdict({ ...expired, records: [record(HEAD, 9, 0)] }).is).toBe('success');
  });

  it('reviews a PR that merged without a review, one time', () => {
    const merged = { pull: pull({ merged: true }), ci: { kind: 'pending' } } as const;
    expect(verdict({ ...merged, records: [record(OLD, 9, 1)] }).start).toBe(true);
    const done = { ...merged, records: [record(HEAD, 9, 1)], repliedAt: at(10), againAt: at(10) };
    expect(verdict(done)).toMatchObject({ mark: 'findings', start: false });
    expect(planReview(input(done)).check.summary).toContain('in a new PR');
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
      mark: 'ended',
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
    const mixed = [run({ id: 4, createdAt: at(9) }), ...three.slice(1)];
    expect(planReview(input({ runs: mixed }))).toMatchObject({ failedRun: 4, wakeMin: null });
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

describe('riskVerdict', () => {
  const TEXT = { title: 't', summary: 's' };
  const read = (mark: string, conclusion: string | null) =>
    riskVerdict({ ...TEXT, mark, conclusion }, noRead);

  it('passes only with the result of a review, a label, or no risky file', () => {
    for (const mark of ['clean', 'ended', 'none']) expect(read(mark, 'success')).toBe('passed');
    for (const mark of ['findings', 'ended']) expect(read(mark, 'failure')).toEqual(TEXT);
    expect(read('waits', null)).toBe('waits');
    expect(read('findings', 'neutral')).toBe('waits');
    // GitHub can keep the old conclusion when a check starts again.
    expect(read('waits', 'success')).toBe('waits');
  });

  it('goes by the files of a commit that has no check yet, or only a job with that name', () => {
    expect(riskVerdict(undefined, () => true)).toBe('waits');
    expect(riskVerdict(undefined, () => false)).toBe('passed');
    const job = { ...TEXT, mark: '0b9c-uuid', conclusion: 'success' };
    expect(riskVerdict(job, () => true)).toBe('waits');
  });
});

describe('pullForCheck', () => {
  it('ignores a fork PR that points at a commit of this repository', () => {
    const fork = pull({ number: 1, headRepo: 'stranger/repo' });
    const own = pull({ number: 3 });
    expect(pullForCheck([fork, own], 'owner/repo')).toBe(own);
    expect(pullForCheck([fork], 'owner/repo')).toBe(fork);
  });
});

describe('the review runs', () => {
  const named = { id: 9, status: 'queued', conclusion: null, createdAt: at(1), updatedAt: at(1) };

  it('reads the PR and the commit from the run name', () => {
    const runs = [
      { ...named, title: `Factory worker #7, review at ${HEAD}` },
      { ...named, title: 'Factory worker #6782, fix #6785' },
    ];
    expect(reviewRuns(runs, new Date(at(1)))).toEqual([{ ...named, pr: 7, sha: HEAD }]);
  });

  it('counts a review that no runner took as failed, so another one starts', () => {
    const runs = [{ ...named, title: `Factory worker #7, review at ${HEAD}` }];
    const after = (ms: number) => reviewRuns(runs, new Date(Date.parse(at(1)) + ms));
    expect(verdict({ runs: after(MAX_REVIEW_MS - 1) }).start).toBe(false);
    expect(after(MAX_REVIEW_MS)).toMatchObject([{ status: 'completed', conclusion: 'timed_out' }]);
    expect(verdict({ runs: after(MAX_REVIEW_MS) }).start).toBe(true);
  });

  it('counts the runs of this UTC day', () => {
    const yesterday = { ...named, title: '', createdAt: '2026-12-26T23:59:00Z' };
    expect(runsToday([yesterday, { ...named, title: '' }], new Date(at(12)))).toBe(1);
  });

  const free = {
    ...{ enabled: true, runnerCurrent: true, runsToday: 3, dailyCap: 5, liveReviews: 1 },
    ...{ limitedAt: null, now: new Date('2026-12-27T22:30:00Z') },
  };

  it('holds when the factory is off, at a cap, or behind main', () => {
    expect(holdReason(free)).toBeNull();
    expect(holdReason({ ...free, enabled: false })).toMatchObject({ wakeMin: null });
    expect(holdReason({ ...free, runnerCurrent: false })?.why).toContain('git push');
    expect(holdReason({ ...free, runsToday: 5 })).toMatchObject({ wakeMin: 90 });
    expect(holdReason({ ...free, liveReviews: 2 })?.why).toContain('other reviews');
  });

  it('holds each PR for an hour after a usage limit, and then lets one review try', () => {
    const limitedAt = Date.parse('2026-12-27T21:50:00Z');
    expect(holdReason({ ...free, liveReviews: 0, limitedAt })).toEqual({
      why: 'Claude is at its usage limit, and the next try is at 22:50 UTC',
      wakeMin: 20,
    });
    const later = { ...free, limitedAt, now: new Date('2026-12-27T22:50:00Z') };
    expect(holdReason({ ...later, liveReviews: 0 })).toBeNull();
    expect(holdReason(later)?.why).toContain('other reviews');
  });

  it('finds the review that ended last, and passes over one that failed', () => {
    const ended = (id: number, hour: number, conclusion: string | null) =>
      run({ id, pr: id, conclusion, updatedAt: at(hour) });
    const runs = [ended(1, 3, 'success'), ended(2, 9, 'success'), ended(3, 10, 'failure')];
    expect(lastEnded(runs)?.id).toBe(2);
    expect(lastEnded([ended(4, 10, null)])).toBeUndefined();
  });

  it('finds the live reviews of an older commit of one PR', () => {
    const live = { status: 'in_progress', conclusion: null };
    const stale = run({ id: 5, sha: OLD, ...live });
    const others = [run({ id: 4, sha: OLD }), run({ id: 6, ...live }), { ...stale, pr: 8 }];
    expect(staleReviews([stale, ...others], pull())).toEqual([stale]);
  });

  it('takes a label only from a maintainer', () => {
    const { allow, again } = REVIEW_LABEL;
    const read = (...events: [string, string][]) =>
      readLabels(
        [allow],
        events.map(([label, by], i) => ({ label, by, at: at(i) })),
        (login) => login === 'andymai'
      );
    expect(read([allow, 'andymai'])).toEqual({ allowedBy: 'andymai', againAt: null });
    expect(read([allow, 'andymai'], [allow, 'someone']).allowedBy).toBeNull();
    expect(read([again, 'someone'], [again, 'andymai']).againAt).toBe(at(1));
    expect(read([again, 'andymai'], [again, 'someone']).againAt).toBeNull();
    expect(
      readLabels([], [{ label: allow, by: 'andymai', at: at(0) }], () => true).allowedBy
    ).toBeNull();
  });
});

describe('isSettled', () => {
  it('looks again only when something can change the result', () => {
    const { again } = REVIEW_LABEL;
    const asked = pull({ labels: [again] });
    expect(isSettled('none', asked)).toBe(true);
    expect(isSettled('clean', pull())).toBe(true);
    expect(isSettled('clean', asked)).toBe(false);
    expect(isSettled('findings', pull())).toBe(false);
    expect(isSettled('waits', pull())).toBe(false);
    expect(isSettled('findings', pull({ merged: true }))).toBe(true);
    expect(isSettled('waits', pull({ merged: true }))).toBe(false);
    expect(isSettled('ended', pull({ merged: true }))).toBe(false);
  });
});
