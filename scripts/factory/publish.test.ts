import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { restartComment } from './queue.core.ts';

const ROOT = join(import.meta.dirname, '../..');
const BRANCH = 'daiku/issue-5-1';
const RUN = 'https://github.com/o/r/actions/runs/1';
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

interface Thread {
  readonly labels: readonly string[];
  readonly state?: string;
  readonly comments?: readonly { readonly author: string; readonly body: string }[];
}

/** Runs the publish step after a run that left no result, with a stand-in for gh that logs each write. */
function publish(thread: Thread, pr = 0): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'factory-publish-'));
  dirs.push(dir);
  const createdAt = '2026-12-27T17:00:00Z';
  const issue = {
    number: 5,
    title: 'fix: a thing',
    body: '',
    html_url: 'https://github.com/o/r/issues/5',
    user: { login: 'andymai' },
    labels: (pr === 0 ? thread.labels : []).map((name) => ({ name })),
    created_at: createdAt,
    state: thread.state ?? 'open',
  };
  const pull = {
    number: pr,
    state: 'open',
    author: 'andymai',
    headRef: BRANCH,
    headSha: 'a',
    headRepo: 'o/r',
    labels: thread.labels,
  };
  const comments = (thread.comments ?? []).map((c) =>
    JSON.stringify({ user: { login: c.author }, body: c.body, created_at: createdAt })
  );
  const files = { issue: JSON.stringify(issue), pull: JSON.stringify(pull), none: '' };
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  writeFileSync(join(dir, 'comments'), comments.join('\n'));
  writeFileSync(join(dir, 'log'), '');
  writeFileSync(
    join(dir, 'gh'),
    `#!/bin/bash
case "$*" in
  *"-X POST"*|*"-X DELETE"*) printf '%s\\0' "$*" >> '${dir}/log' ;;
  *issues/${pr || 5}/comments*) cat '${dir}/comments' ;;
  *issues/5/comments*|*/events*|*/timeline*) ;;
  *pulls/${pr}*) cat '${dir}/pull' ;;
  *issues/5*) cat '${dir}/issue' ;;
esac
`
  );
  chmodSync(join(dir, 'gh'), 0o755);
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
        WORK_RESULT: 'failure',
      },
      encoding: 'utf8',
    }
  );
  expect({ status, stderr }).toEqual({ status: 0, stderr: '' });
  return readFileSync(join(dir, 'log'), 'utf8').split('\0').filter(Boolean);
}

const restarted = [{ author: 'daiku-kun[bot]', body: restartComment('No result.', RUN) }];

describe('a run that ends without a result', () => {
  it('puts the task back in the queue, after the comment that counts the start', () => {
    const [comment, add, remove, ...rest] = publish({ labels: ['factory:running'] });
    expect(comment).toContain('issues/5/comments');
    expect(comment).toContain('status `failure` and wrote no valid result. I start again');
    expect(comment).toContain(RUN);
    expect(comment).not.toContain('@');
    expect(add).toContain('labels[]=factory:queued');
    expect(remove).toContain('labels/factory%3Arunning');
    expect(rest).toEqual([]);
  });

  it('stops the task the second time, and asks the maintainer', () => {
    const calls = publish({ labels: ['factory:running'], comments: restarted }).join('\n');
    expect(calls).toContain('labels[]=factory:failed');
    expect(calls).toContain('@andymai I stopped without a pull request.');
    expect(calls).not.toContain('factory:queued');
  });

  it('counts only its own comment as a start', () => {
    const comments = [{ author: 'stranger', body: restarted[0].body }];
    expect(publish({ labels: ['factory:running'], comments })[1]).toContain('factory:queued');
  });

  it.each([
    ['a closed task', { labels: ['factory:running'], state: 'closed' }],
    ['a task that needs a design', { labels: ['factory:running', 'needs-design'] }],
  ])('does not start %s again', (_name, thread) => {
    expect(publish(thread).join('\n')).not.toContain('factory:queued');
  });

  it('starts a fix round again one time, and then hands the PR over', () => {
    const [comment, add, remove] = publish({ labels: ['factory:fixing'] }, 9);
    expect(comment).toContain('issues/9/comments');
    expect(comment).toContain('The fix round ended with status `failure`');
    expect(add).toContain('labels[]=factory:fix');
    expect(remove).toContain('labels/factory%3Afixing');
    const second = publish({ labels: ['factory:fixing'], comments: restarted }, 9).join('\n');
    expect(second).toContain('labels[]=factory:handoff');
    expect(second).toContain('@andymai I am handing this PR to you');
  });
});
