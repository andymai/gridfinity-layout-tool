import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../..');
const BRANCH = 'daiku/issue-5-1';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Item {
  readonly labels: readonly string[];
  readonly state?: string;
}

interface Run {
  readonly workResult?: string;
  readonly ready?: boolean;
  /** The PR's labels just before the push. Null makes that read fail. */
  readonly lateLabels?: readonly string[] | null;
}

/** Runs the publish step with stand-ins for gh and git that log each write. */
function publish(task: Item, pull: Item | null = null, run: Run = {}): string[] {
  const pr = pull === null ? 0 : 9;
  const dir = mkdtempSync(join(tmpdir(), 'factory-publish-'));
  dirs.push(dir);
  const issue = {
    number: 5,
    title: 'fix: a thing',
    body: '',
    html_url: 'https://github.com/o/r/issues/5',
    user: { login: 'andymai' },
    labels: task.labels.map((name) => ({ name })),
    created_at: '2026-12-27T17:00:00Z',
    state: task.state ?? 'open',
  };
  const target = {
    number: pr,
    state: 'open',
    author: 'andymai',
    headRef: BRANCH,
    headSha: 'a',
    headRepo: 'o/r',
    labels: pull?.labels ?? [],
  };
  writeFileSync(join(dir, 'issue'), JSON.stringify(issue));
  writeFileSync(join(dir, 'pull'), JSON.stringify(target));
  if (run.lateLabels !== null) {
    writeFileSync(join(dir, 'late'), JSON.stringify(run.lateLabels ?? target.labels));
  }
  writeFileSync(join(dir, 'log'), '');
  if (run.ready) {
    writeFileSync(join(dir, 'result.json'), '{"status":"ready"}');
    writeFileSync(join(dir, 'work.bundle'), '');
  }
  writeFileSync(
    join(dir, 'gh'),
    `#!/bin/bash
case "$*" in
  *"-X POST"*|*"-X DELETE"*) printf '%s\\0' "$*" >> '${dir}/log' ;;
  *comments*|*/events*) ;;
  *pulls/9*) cat '${dir}/pull' ;;
  *issues/5*) cat '${dir}/issue' ;;
  *issues/9*) cat '${dir}/late' ;;
esac
`
  );
  writeFileSync(
    join(dir, 'git'),
    `#!/bin/bash
case "$*" in
  push*) printf 'git %s\\0' "$*" >> '${dir}/log' ;;
  'rev-parse FETCH_HEAD') echo a ;;
  rev-parse*) echo bbbbbbbbb ;;
esac
`
  );
  for (const name of ['gh', 'git']) chmodSync(join(dir, name), 0o755);
  const { status, stderr } = spawnSync(
    process.execPath,
    ['scripts/factory/factory.ts', 'publish', '5'],
    {
      cwd: ROOT,
      env: {
        PATH: `${dir}:${process.env.PATH}`,
        GITHUB_REPOSITORY: 'o/r',
        GITHUB_REPOSITORY_OWNER: 'andymai',
        GITHUB_SERVER_URL: 'https://github.com',
        GITHUB_RUN_ID: '1',
        FACTORY_BRANCH: BRANCH,
        FACTORY_DIR: dir,
        FACTORY_PR: String(pr),
        FACTORY_START_SHA: 'a',
        WORK_RESULT: run.workResult ?? 'failure',
      },
      encoding: 'utf8',
    }
  );
  expect({ status, stderr: run.lateLabels === null ? '' : stderr }).toEqual({
    status: 0,
    stderr: '',
  });
  return readFileSync(join(dir, 'log'), 'utf8').split('\0').filter(Boolean);
}

describe('a run that ends without a result', () => {
  it('puts the task back in the queue, and marks it in the same request', () => {
    const [add, remove, comment, ...rest] = publish({ labels: ['factory:running'] });
    expect(add).toContain('labels[]=factory:queued -f labels[]=factory:restarted');
    expect(remove).toContain('labels/factory%3Arunning');
    expect(comment).toContain('issues/5/comments');
    expect(comment).toContain('status `failure` and wrote no valid result. I start again');
    expect(comment).toContain('https://github.com/o/r/actions/runs/1');
    expect(comment).not.toContain('@');
    expect(rest).toEqual([]);
  });

  it.each([
    ['that started again before', { labels: ['factory:running', 'factory:restarted'] }],
    ['that is closed', { labels: ['factory:running'], state: 'closed' }],
    ['that needs a design', { labels: ['factory:running', 'needs-design'] }],
  ])('stops a task %s, and asks the maintainer', (_name, task) => {
    const calls = publish(task).join('\n');
    expect(calls).toContain('labels[]=factory:failed');
    expect(calls).toContain('@andymai I stopped without a pull request.');
    expect(calls).not.toContain('factory:queued');
  });

  it('stops a task whose run a person cancelled', () => {
    const calls = publish({ labels: ['factory:running'] }, null, {
      workResult: 'cancelled',
    }).join('\n');
    expect(calls).toContain('labels[]=factory:failed');
    expect(calls).toContain('status `cancelled` and wrote no valid result');
    expect(calls).not.toContain('factory:queued');
    expect(calls).not.toContain('factory:restarted');
  });

  it('starts a fix round again', () => {
    const [add, remove, comment] = publish(
      { labels: ['factory:pr-open'] },
      { labels: ['factory:fixing'] }
    );
    expect(add).toContain('issues/9/labels -f labels[]=factory:fix -f labels[]=factory:restarted');
    expect(remove).toContain('labels/factory%3Afixing');
    expect(comment).toContain('The fix round ended with status `failure`');
  });

  it.each([
    ['started again before', [], ['factory:fixing', 'factory:restarted'], 'failure'],
    ['has a task that started again before', ['factory:restarted'], ['factory:fixing'], 'failure'],
    ['has a task that needs a design', ['needs-design'], ['factory:fixing'], 'failure'],
    ['had its fix round cancelled', [], ['factory:fixing'], 'cancelled'],
    ['is already with a person', [], ['factory:fixing', 'factory:handoff'], 'failure'],
    ['lost its fixing label to a person', [], [], 'failure'],
  ])('hands a PR over when it %s', (_name, onTask, onPull, workResult) => {
    const calls = publish(
      { labels: ['factory:pr-open', ...onTask] },
      { labels: onPull },
      { workResult }
    ).join('\n');
    expect(calls).toContain('labels[]=factory:handoff');
    expect(calls).toContain('@andymai I am handing this PR to you');
    expect(calls).not.toContain('labels[]=factory:fix ');
  });

  it('names the label when the label stopped the fix round before it started', () => {
    const calls = publish(
      { labels: ['factory:pr-open', 'backlog'] },
      { labels: ['factory:fixing'] }
    ).join('\n');
    expect(calls).toContain(
      'The fix round ended with status `failure` and wrote no valid result, and its task has the backlog label.'
    );
  });
});

describe('a fix round that ends with a fix', () => {
  const FIXING = ['factory:fixing'];
  const PUSH = `git push --quiet origin refs/heads/${BRANCH}:refs/heads/${BRANCH}`;

  it('pushes the fix', () => {
    const [push, remove, comment, ...rest] = publish(
      { labels: ['factory:pr-open'] },
      { labels: FIXING },
      { ready: true, workResult: 'success' }
    );
    expect(push).toBe(PUSH);
    expect(remove).toContain('labels/factory%3Afixing');
    expect(comment).toContain('pushed bbbbbbb.');
    expect(rest).toEqual([]);
  });

  it.each<[string, Item, readonly string[]]>([
    ['a person took the PR over', { labels: [] }, [...FIXING, 'factory:handoff']],
    ['a person removed the fixing label', { labels: [] }, []],
    ['the task is closed', { labels: [], state: 'closed' }, FIXING],
    ['the task needs a design', { labels: ['needs-design'] }, FIXING],
  ])('does not push when %s, and says where the fix is', (_name, task, lateLabels) => {
    const calls = publish(
      task,
      { labels: FIXING },
      { ready: true, workResult: 'success', lateLabels }
    ).join('\n');
    expect(calls).not.toContain('git push');
    expect(calls).toContain('labels[]=factory:handoff');
    expect(calls).toContain('The fix is ready, but I did not push it');
    expect(calls).toContain('`factory-work` artifact');
    expect(calls).toContain('https://github.com/o/r/actions/runs/1');
  });

  it('does not push when it cannot read the labels, and says where the fix is', () => {
    const calls = publish(
      { labels: [] },
      { labels: FIXING },
      { ready: true, workResult: 'success', lateLabels: null }
    ).join('\n');
    expect(calls).not.toContain('git push');
    expect(calls).toContain('labels[]=factory:handoff');
    expect(calls).toContain('the push or a step before it failed');
    expect(calls).toContain('`factory-work` artifact');
  });
});
