import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { addedLines, COUNTED_PATHS, MAX_ADDED_LINES } from './queue.core.ts';

const ROOT = join(import.meta.dirname, '../..');
const BRANCH = 'daiku/issue-5-1';
const PUSH = `git push --quiet origin refs/heads/${BRANCH}:refs/heads/${BRANCH}`;
// The publish step waits before it pushes again.
const NO_SLEEP = 'data:text/javascript,const t=setTimeout;globalThis.setTimeout=(f)=>t(f,0)';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Item {
  readonly labels: readonly string[];
  readonly assignees?: readonly string[];
  readonly state?: string;
}

interface Run {
  readonly workResult?: string;
  readonly ready?: boolean;
  /** The PR's labels just before the push. Null makes that read fail. */
  readonly lateLabels?: readonly string[] | null;
  readonly added?: number;
  readonly failedPushes?: number;
  /** The PR's labels after the first push failed. */
  readonly labelsAfterPush?: readonly string[];
  readonly answers?: readonly object[];
  readonly threads?: readonly object[];
  readonly failedThread?: string;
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
    assignees: (task.assignees ?? []).map((login) => ({ login })),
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
  if (run.labelsAfterPush) {
    writeFileSync(join(dir, 'later'), JSON.stringify(run.labelsAfterPush));
  }
  writeFileSync(join(dir, 'log'), '');
  if (run.ready) {
    writeFileSync(
      join(dir, 'result.json'),
      JSON.stringify({ status: 'ready', threads: run.answers })
    );
    writeFileSync(join(dir, 'pr-body.md'), 'Part 1 is the store.\n');
    writeFileSync(join(dir, 'work.bundle'), '');
  }
  writeFileSync(
    join(dir, 'threads'),
    (run.threads ?? []).map((t) => `${JSON.stringify(t)}\n`).join('')
  );
  writeFileSync(
    join(dir, 'gh'),
    `#!/bin/bash
case "$*" in
  *graphql*reviewThreads*) cat '${dir}/threads' ;;
  *graphql*id=${run.failedThread ?? 'none'}*) exit 1 ;;
  *graphql*) printf '%s\\0' "$*" >> '${dir}/log' ;;
  *"-X POST repos/o/r/pulls "*) printf '%s\\0' "$*" >> '${dir}/log'; echo '{"number":7,"node_id":"n"}' ;;
  *rules/branches*) echo '[]' ;;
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
  push*)
    printf 'git %s\\0' "$*" >> '${dir}/log'
    [ ! -f '${dir}/later' ] || cp '${dir}/later' '${dir}/late'
    [ "$(tr '\\0' '\\n' < '${dir}/log' | grep -c '^git push')" -gt ${run.failedPushes ?? 0} ] ;;
  'diff --shortstat'*) echo ' 2 files changed, ${run.added ?? 1} insertions(+), 900 deletions(-)' ;;
  'rev-parse FETCH_HEAD') echo a ;;
  rev-parse*) echo bbbbbbbbb ;;
esac
`
  );
  for (const name of ['gh', 'git']) chmodSync(join(dir, name), 0o755);
  const { status, stderr } = spawnSync(
    process.execPath,
    ['--import', NO_SLEEP, 'scripts/factory/factory.ts', 'publish', '5'],
    {
      cwd: ROOT,
      env: {
        PATH: `${dir}:${process.env.PATH}`,
        GITHUB_REPOSITORY: 'o/r',
        GITHUB_REPOSITORY_OWNER: 'andymai',
        GITHUB_SERVER_URL: 'https://github.com',
        GITHUB_RUN_ID: '1',
        FACTORY_BASE_REF: 'main',
        FACTORY_BRANCH: BRANCH,
        FACTORY_DIR: dir,
        FACTORY_PR: String(pr),
        FACTORY_START_SHA: 'a',
        WORK_RESULT: run.workResult ?? 'failure',
      },
      encoding: 'utf8',
    }
  );
  const failsOnPurpose = run.lateLabels === null || (run.failedPushes ?? 0) > 0;
  expect({ status, stderr: failsOnPurpose ? '' : stderr }).toEqual({ status: 0, stderr: '' });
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
      { labels: ['factory:pr-open', 'feature'] },
      { labels: ['factory:fixing'] }
    ).join('\n');
    expect(calls).toContain(
      'The fix round ended with status `failure` and wrote no valid result, and its task has the feature label.'
    );
  });
});

describe('a task that ends with work', () => {
  const RUNNING = { labels: ['factory:running'] };
  const work = (run: Run): string[] =>
    publish(RUNNING, null, { ready: true, workResult: 'success', ...run });

  it('opens a PR for a change under the limit', () => {
    const [push, open, add] = work({ added: MAX_ADDED_LINES - 1 });
    expect(push).toBe(PUSH);
    expect(open).toContain(`repos/o/r/pulls -f title=fix: a thing -f head=${BRANCH} -f base=main`);
    expect(add).toContain('labels[]=factory:pr-open');
  });

  it('keeps the branch of a larger change, and gives the count on the ticket', () => {
    const calls = work({ added: MAX_ADDED_LINES });
    expect(calls[0]).toBe(PUSH);
    expect(calls.join('\n')).not.toContain('repos/o/r/pulls');
    expect(calls.join('\n')).toContain('labels[]=factory:failed');
    const comment = calls.find((call) => call.includes('issues/5/comments'));
    expect(comment).toContain('The change adds 400 lines');
    expect(comment).toContain(`https://github.com/o/r/tree/${BRANCH}`);
  });

  it.each<[string, Item]>([
    ['is assigned to ann', { ...RUNNING, assignees: ['ann'] }],
    ['has the needs-design label', { labels: ['factory:running', 'needs-design'] }],
  ])('keeps the branch and opens no PR when the task %s since the start', (reason, task) => {
    const calls = publish(task, null, { ready: true, workResult: 'success' });
    expect(calls[0]).toBe(PUSH);
    expect(calls.join('\n')).not.toContain('repos/o/r/pulls');
    expect(calls.join('\n')).toContain('labels[]=factory:failed');
    const comment = calls.find((call) => call.includes('issues/5/comments'));
    expect(comment).toContain(`I opened no PR, because this issue ${reason}`);
    expect(comment).toContain(`https://github.com/o/r/tree/${BRANCH}`);
  });

  it('pushes again when a push fails, and then opens the PR', () => {
    const [first, second, open] = work({ failedPushes: 1 });
    expect([first, second]).toEqual([PUSH, PUSH]);
    expect(open).toContain('repos/o/r/pulls');
  });

  it('stops after three pushes, and says where the work is', () => {
    const calls = work({ failedPushes: 9 });
    expect(calls.filter((call) => call === PUSH)).toHaveLength(3);
    expect(calls.join('\n')).toContain('the push or the PR request failed');
    expect(calls.join('\n')).toContain('`factory-work` artifact');
  });

  it('gives the count of a larger change also when no push works', () => {
    const calls = work({ failedPushes: 9, added: 967 }).join('\n');
    expect(calls).toContain('The change adds 967 lines');
    expect(calls).toContain('Part 1 is the store.');
    expect(calls).toContain('`factory-work` artifact');
    expect(calls).not.toContain('/tree/');
  });
});

describe('the count of added lines', () => {
  const prompt = readFileSync(join(ROOT, '.github/factory/worker-prompt.md'), 'utf8');

  it('is the same for the worker and the publish step', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'factory-size-'));
    dirs.push(cwd);
    const run = (command: string, args: readonly string[]): string => {
      const env = { PATH: process.env.PATH, HOME: cwd, GIT_CONFIG_NOSYSTEM: '1' };
      const { status, stdout, stderr } = spawnSync(command, args, { cwd, env, encoding: 'utf8' });
      expect({ status, stderr }).toEqual({ status: 0, stderr: '' });
      return stdout;
    };
    const commit = (files: Record<string, number>): void => {
      for (const [name, lines] of Object.entries(files)) {
        mkdirSync(dirname(join(cwd, name)), { recursive: true });
        writeFileSync(join(cwd, name), `${name}\n`.repeat(lines));
      }
      run('git', ['add', '--all']);
      run('git', [...['-c', 'user.name=a', '-c', 'user.email=a'], 'commit', '-qm', 'a']);
    };
    run('git', ['init', '-q', '-b', 'main']);
    commit({ 'src/old.ts': 50, 'src/gone.ts': 30 });
    run('git', ['switch', '-qc', 'work']);
    run('git', ['mv', 'src/old.ts', 'src/moved.ts']);
    run('git', ['rm', '-q', 'src/gone.ts']);
    commit({ 'src/a.ts': 3, 'src/a.test.ts': 4, 'pnpm-lock.yaml': 100 });
    commit({ 'src/__snapshots__/a.test.ts.snap': 100 });
    commit({ 'skills/gridfinity-layout-tool/references/tools.md': 100 });

    const command = /`(git diff --shortstat [^`]+)`/.exec(prompt)?.[1] ?? 'exit 1';
    expect(addedLines(run('bash', ['-c', command]))).toBe(7);
    expect(
      addedLines(run('git', ['diff', '--shortstat', 'main', 'work', '--', ...COUNTED_PATHS]))
    ).toBe(7);
    expect(addedLines(run('git', ['diff', '--shortstat', 'main', 'main']))).toBe(0);
  });

  it('has the same limit in the prompt', () => {
    expect(prompt).toContain(`fewer than ${MAX_ADDED_LINES} lines`);
  });
});

describe('a fix round that ends with a fix', () => {
  const FIXING = ['factory:fixing'];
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

  const thread = (id: string, login = 'greptile-apps', isResolved = false): object => ({
    id,
    isResolved,
    path: 'src/a.ts',
    line: 3,
    originalLine: 3,
    comments: {
      nodes: [
        {
          author: { login, __typename: login === 'greptile-apps' ? 'Bot' : 'User' },
          body: 'Finding.',
          originalCommit: { oid: 'a' },
        },
      ],
    },
  });
  const answer = (id: string, corrected = true): object => ({ id, corrected, note: `Note ${id}.` });
  const fix = (run: Run): string[] =>
    publish(
      { labels: ['factory:pr-open'] },
      { labels: FIXING },
      { ready: true, workResult: 'success', ...run }
    );

  it('answers each thread that the agent handled, and resolves a corrected one', () => {
    const [push, , , ...calls] = fix({
      threads: [thread('T_1'), thread('T_2', 'andymai'), thread('T_3')],
      answers: [answer('T_1'), answer('T_2', false), answer('T_1', false)],
    });
    expect(push).toBe(PUSH);
    expect(calls).toHaveLength(3);
    expect(calls[0]).toContain('addPullRequestReviewThreadReply');
    expect(calls[0]).toContain('id=T_1 -f body=Corrected in bbbbbbb. Note T_1.');
    expect(calls[1]).toContain('resolveReviewThread');
    expect(calls[1]).toContain('id=T_1');
    expect(calls[2]).toContain('id=T_2 -f body=Left as it is. Note T_2.');
  });

  it('writes nothing in a resolved thread, in one of a stranger, or in one of another PR', () => {
    const calls = fix({
      threads: [thread('T_1', 'greptile-apps', true), thread('T_2', 'stranger')],
      answers: [answer('T_1'), answer('T_2'), answer('T_other')],
    });
    expect(calls.join('\n')).not.toContain('graphql');
  });

  it('goes on with the next thread when a reply fails, and does not resolve the failed one', () => {
    const calls = fix({
      threads: [thread('T_1'), thread('T_2')],
      answers: [answer('T_1'), answer('T_2')],
      failedThread: 'T_1',
    }).join('\n');
    expect(calls).toContain('pushed bbbbbbb.');
    expect(calls).not.toContain('id=T_1');
    expect(calls).toContain('id=T_2 -f body=Corrected in bbbbbbb.');
  });

  it('writes in no thread when it does not push', () => {
    const calls = fix({
      threads: [thread('T_1')],
      answers: [answer('T_1')],
      lateLabels: [],
    }).join('\n');
    expect(calls).toContain('labels[]=factory:handoff');
    expect(calls).not.toContain('graphql');
  });

  it('pushes again when a push fails, also above the limit for a new PR', () => {
    const calls = publish(
      { labels: ['factory:pr-open'] },
      { labels: FIXING },
      { ready: true, workResult: 'success', failedPushes: 1, added: MAX_ADDED_LINES }
    );
    expect(calls.slice(0, 2)).toEqual([PUSH, PUSH]);
    expect(calls.at(-1)).toContain('pushed bbbbbbb.');
  });

  it('does not push again when a person took the PR over after the first push failed', () => {
    const calls = publish(
      { labels: ['factory:pr-open'] },
      { labels: FIXING },
      {
        ...{ ready: true, workResult: 'success', failedPushes: 1 },
        labelsAfterPush: [...FIXING, 'factory:handoff'],
      }
    );
    expect(calls.filter((call) => call === PUSH)).toHaveLength(1);
    expect(calls.join('\n')).toContain('The fix is ready, but I did not push it');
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
