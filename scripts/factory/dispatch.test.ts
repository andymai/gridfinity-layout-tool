import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { HOLD_LABELS } from './queue.core.ts';

const ROOT = join(import.meta.dirname, '../..');
// The dispatcher sleeps 5 s after each start.
const NO_SLEEP = 'data:text/javascript,const t=setTimeout;globalThis.setTimeout=(f)=>t(f,0)';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Task {
  readonly labels: readonly string[];
  readonly assignees?: readonly string[];
  readonly state?: string;
}

/** An open agent PR #20 of task #7, next to the queued tickets #30, #31 and #32. */
interface OldPull {
  readonly minutes: number;
  readonly labels?: readonly string[];
  readonly task?: Task;
  readonly ticketBody?: string;
  readonly mainFails?: boolean;
}

const minutesAgo = (minutes: number): string =>
  new Date(Date.now() - minutes * 60_000).toISOString();

/**
 * Runs one dispatch with one worker place. PR #9 of task #5 and PR #10 of task #6 want a fix round.
 * With no task, GitHub refuses the read of #5, as it does for a deleted issue.
 */
function dispatch(
  task: Task | null,
  runs: readonly object[] = [],
  fixing: readonly number[] = [],
  old: OldPull | null = null
): { status: number | null; calls: string; stdout: string } {
  const dir = mkdtempSync(join(tmpdir(), 'factory-dispatch-'));
  dirs.push(dir);
  const issue = (number: number, { labels, assignees = [], state = 'open' }: Task): object => ({
    number,
    title: 'fix: a thing',
    body: '',
    html_url: `https://github.com/o/r/issues/${number}`,
    user: { login: 'andymai' },
    labels: labels.map((name) => ({ name })),
    assignees: assignees.map((login) => ({ login })),
    created_at: '2026-12-27T17:00:00Z',
    state,
  });
  const pull = (number: number, of: number): object => ({
    number,
    state: 'open',
    author: 'andymai',
    headRef: `daiku/issue-${of}-1`,
    headSha: 'a',
    headRepo: 'o/r',
    labels: ['factory:fix'],
  });
  const asIssue = (number: number): string =>
    JSON.stringify({ ...issue(number, { labels: ['factory:fix'] }), pull_request: {} });
  const files = {
    log: '',
    runs: JSON.stringify(runs),
    fixing: fixing.map(asIssue).join('\n'),
    wanted: old === null ? `${asIssue(9)}\n${asIssue(10)}\n` : '',
    open:
      old === null
        ? ''
        : [
            issue(7, old.task ?? { labels: ['factory:pr-open'] }),
            ...[30, 31, 32].map((n) => ({
              ...issue(n, { labels: ['factory:queued'] }),
              body: old.ticketBody ?? '',
            })),
          ]
            .map((i) => JSON.stringify(i))
            .join('\n'),
    pulls:
      old === null
        ? ''
        : JSON.stringify({
            ...pull(20, 7),
            labels: old.labels ?? [],
            createdAt: minutesAgo(old.minutes),
          }),
    report: JSON.stringify([{ created_at: new Date().toISOString() }]),
    pull9: JSON.stringify(pull(9, 5)),
    pull10: JSON.stringify(pull(10, 6)),
    ...(task === null ? {} : { issue5: JSON.stringify(issue(5, task)) }),
    issue6: JSON.stringify(issue(6, { labels: ['factory:pr-open'] })),
    gh: `#!/bin/bash
cd '${dir}'
case "$*" in
  *"-X POST"*|*"-X DELETE"*|"workflow run"*) echo "$*" >> log ;;
  "run list"*) cat runs ;;
  *labels=factory%3Areport*) cat report ;;
  *"labels=factory%3Afix "*) cat wanted ;;
  *"labels=factory%3Afixing "*) cat fixing ;;
  *"issues?state=open&per_page=100 "*) cat open ;;
  *"pulls?state=open"*) cat pulls ;;
  *ci.yml/runs*) echo ${old?.mainFails === true ? 5 : 'null'} ;;
  *runs/5/jobs*) echo '{"name":"Build","conclusion":"failure"}' ;;
  *issues\\?*|*comments*|*/events*|*/runs\\?*) ;;
  *pulls/9*) cat pull9 ;;
  *pulls/10*) cat pull10 ;;
  *issues/5*) cat issue5 ;;
  *issues/6*) cat issue6 ;;
esac
`,
  };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  chmodSync(join(dir, 'gh'), 0o755);
  const { status, stdout } = spawnSync(
    process.execPath,
    ['--import', NO_SLEEP, 'scripts/factory/factory.ts', 'dispatch'],
    {
      cwd: ROOT,
      env: {
        PATH: `${dir}:${process.env.PATH}`,
        GITHUB_REPOSITORY: 'o/r',
        GITHUB_REPOSITORY_OWNER: 'andymai',
        FACTORY_BASE_REF: 'main',
        FACTORY_MAX_WORKERS: String(old === null ? 1 + runs.length : 3),
      },
      encoding: 'utf8',
    }
  );
  return { status, stdout, calls: readFileSync(join(dir, 'log'), 'utf8') };
}

describe('a PR that wants a fix round', () => {
  it.each(HOLD_LABELS)('waits while its task has %s, and the next PR gets the place', (label) => {
    const { status, calls } = dispatch({ labels: ['factory:pr-open', label] });
    expect(status).toBe(0);
    expect(calls).not.toContain('issues/9/labels');
    expect(calls).not.toContain('pr=9');
    expect(calls).toContain('pr=10');
  });

  it('waits while its task is assigned, and the next PR gets the place', () => {
    const { calls } = dispatch({ labels: ['factory:pr-open'], assignees: ['andymai'] });
    expect(calls).not.toContain('pr=9');
    expect(calls).toContain('pr=10');
  });

  it('gets its round when nothing holds the task', () => {
    const { calls } = dispatch({ labels: ['factory:pr-open'] });
    expect(calls).toContain('issues/9/labels -f labels[]=factory:fixing');
    expect(calls).toContain('pr=9');
  });

  it('does not wait for a label on a closed task, so the round hands it to a person', () => {
    const { calls } = dispatch({ labels: ['feature'], state: 'closed' });
    expect(calls).toContain('pr=9');
  });

  const unnamedRun = (minutes: number): object => ({
    status: 'queued',
    createdAt: new Date(Date.now() - minutes * 60_000).toISOString(),
    displayTitle: 'Factory worker',
  });

  it.each([
    [20, true],
    [5, false],
  ])('after %i minutes of an unnamed run, starts in a free slot: %s', (minutes, starts) => {
    const { calls } = dispatch({ labels: ['factory:pr-open'] }, [unnamedRun(minutes)]);
    expect(calls.includes('pr=9')).toBe(starts);
  });

  it.each([
    [60, false],
    [301, true],
  ])('after %i minutes of an unnamed run, queues a fixing PR again: %s', (minutes, again) => {
    const { calls } = dispatch({ labels: ['factory:pr-open'] }, [unnamedRun(minutes)], [11]);
    expect(calls.includes('issues/11/labels -f labels[]=factory:fix')).toBe(again);
  });

  it('does not stop the dispatch when its task cannot be read', () => {
    const { status, calls } = dispatch(null);
    expect(status).toBe(1);
    expect(calls).not.toContain('pr=9');
    expect(calls).toContain('pr=10');
  });
});

describe('an old PR', () => {
  const live = (displayTitle: string): object => ({
    status: 'in_progress',
    createdAt: minutesAgo(5),
    displayTitle,
  });
  const started = (old: OldPull, runs: readonly object[] = []) => {
    const { status, calls, stdout } = dispatch(null, runs, [], old);
    expect(status).toBe(0);
    return { tickets: [...calls.matchAll(/-f issue=(\d+)/g)].map((m) => Number(m[1])), stdout };
  };

  it('of 1 hour or less lets tickets use every worker', () => {
    expect(started({ minutes: 50 }).tickets).toEqual([30, 31, 32]);
  });

  it('of more than 1 hour keeps one worker free', () => {
    const { tickets, stdout } = started({ minutes: 70 });
    expect(tickets).toEqual([30, 31]);
    expect(stdout.match(/^No new ticket starts, because PR #20 /gm)).toHaveLength(1);
  });

  it('of more than 1 hour does not count a live fix round as a ticket', () => {
    const fixRound = live('Factory worker #7, fix #20');
    expect(started({ minutes: 70 }, [fixRound]).tickets).toEqual([30, 31]);
    expect(started({ minutes: 70 }, [fixRound, live('Factory worker #29')]).tickets).toEqual([30]);
  });

  it('of more than 2 hours stops every new ticket', () => {
    const { tickets, stdout } = started({ minutes: 130 });
    expect(tickets).toEqual([]);
    expect(stdout).toContain('PR #20 is open for 130 minutes');
  });

  it('of more than 2 hours lets a ticket repair main', () => {
    expect(started({ minutes: 130, mainFails: true }).tickets).toEqual([30, 31]);
  });

  it('is not the reason in the log when each ticket waits for something else', () => {
    const { stdout } = started({ minutes: 130, ticketBody: 'Depends on #7' });
    expect(stdout).toContain('No task is ready.');
    expect(stdout).not.toContain('No new ticket starts');
  });

  it.each<[string, Omit<OldPull, 'minutes'>]>([
    ['is handed off', { labels: ['factory:handoff'] }],
    ['has an assigned task', { task: { labels: ['factory:pr-open'], assignees: ['andymai'] } }],
  ])('of more than 2 hours stops nothing when it %s', (_, old) => {
    expect(started({ minutes: 130, ...old }).tickets).toEqual([30, 31, 32]);
  });
});
