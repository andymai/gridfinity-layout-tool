import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseConfig } from './queue.core.ts';
import { reviewRecords } from './review.core.ts';
import { postReview, writeAnswer, writeReviewBrief } from './review.ts';

const HEAD = 'a'.repeat(40);
const OLD = 'b'.repeat(40);
const BASE = 'c'.repeat(40);

/** What the stand-in for GitHub answers. */
const state = vi.hoisted(() => ({
  posted: [] as string[],
  pull: { headSha: '', headRepo: 'owner/repo', baseRef: 'main' },
  files: ['.github/workflows/ci.yml'],
  html: '<p>ok</p>',
  comment: '',
  behind: 0,
  thread: '',
}));

vi.mock('node:child_process', () => ({
  execFileSync: (_command: string, args: readonly string[]): string => {
    const call = args.join(' ');
    if (args[3] === 'markdown') return state.html;
    if (args[1] === 'graphql') return state.thread;
    if (call.includes('-X POST')) {
      state.posted.push((args.at(-1) ?? '').replace(/^body=/, ''));
      return '';
    }
    if (call.includes('/comments?')) return state.comment;
    if (call.includes('.behind_by')) return String(state.behind);
    if (call.includes('.files[]')) {
      return JSON.stringify(state.files.map((path) => ({ path, patch: '' })));
    }
    if (call.includes('/compare/')) return JSON.stringify('c'.repeat(40));
    if (call.includes('/actions/runs/')) return JSON.stringify('2026-12-27T10:00:00Z');
    return JSON.stringify({ title: 'ci: x', body: 'Faster.', author: 'andymai', ...state.pull });
  },
}));

const ANSWER = {
  tries: { checksStillRun: 'Ran it.', stranger: 'Read it.' },
  findings: [{ title: 'It passes.', file: 'a.yml', input: 'i', result: 'r', expected: 'e' }],
};
const MESSAGE = `\`\`\`json\n${JSON.stringify(ANSWER)}\n\`\`\``;

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'factory-review-'));
  Object.assign(state, {
    posted: [],
    pull: { headSha: HEAD, headRepo: 'owner/repo', baseRef: 'main' },
    files: ['.github/workflows/ci.yml'],
    html: '<p>ok</p>',
    comment: '',
    behind: 0,
    thread: '',
  });
  vi.stubEnv('GITHUB_REPOSITORY', 'owner/repo');
  vi.stubEnv('GITHUB_SERVER_URL', 'https://github.com');
  vi.stubEnv('GITHUB_RUN_ID', '9');
  vi.stubEnv('GITHUB_OUTPUT', join(dir, 'output'));
  vi.stubEnv('GITHUB_STEP_SUMMARY', '');
  vi.stubEnv('FACTORY_BASE_REF', 'main');
  vi.stubEnv('REVIEW_AREAS', 'ci');
  vi.stubEnv('WORK_RESULT', 'success');
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe('writeReviewBrief', () => {
  const write = (): void => writeReviewBrief(7, HEAD, dir, parseConfig({}, 'andymai'));
  const brief = (): string => readFileSync(join(dir, 'brief.md'), 'utf8');
  const appThread = (commentsInReview: number): string => {
    const app = { author: 'greptile-apps', bot: true, body: 'It skips the scan.' };
    const comments = [{ ...app, review: { body: '', comments: commentsInReview } }];
    return JSON.stringify({ id: 5, path: 'a.yml', line: 3, outdated: true, comments });
  };

  it('writes the brief, and names the areas for the job that posts', () => {
    write();
    expect(brief()).toContain(`git diff ${BASE}...${HEAD}`);
    expect(readFileSync(join(dir, 'output'), 'utf8')).toBe('areas=ci\n');
  });

  it('names the new commits after a push, and the whole change after a force push', () => {
    session(MESSAGE);
    postReview(7, OLD);
    const user = { login: 'github-actions[bot]' };
    state.comment = JSON.stringify({ user, body: state.posted[0], created_at: '' });
    write();
    expect(brief()).toContain(`--not ${OLD} ${BASE}`);
    state.behind = 2;
    write();
    expect(brief()).toContain('look for faults in the whole change');
  });

  it('gives the open threads to the reviewer, and names each one in the comment', () => {
    state.thread = appThread(2);
    write();
    expect(brief()).toContain('> It skips the scan.');
    session(MESSAGE);
    postReview(7, HEAD);
    expect(state.posted[0]).toContain('/pull/7#discussion_r5), not tested');
  });

  it('leaves out a thread that starts with an answer of an app, and names it as not tested', () => {
    state.thread = appThread(1);
    write();
    expect(brief()).not.toContain('It skips the scan.');
    session(MESSAGE);
    postReview(7, HEAD);
    expect(state.posted[0]).toContain('/pull/7#discussion_r5), not tested');
    expect(state.posted[0]).not.toContain('It skips the scan.');
  });

  it('stops for a fork, an old commit, another base, and a change that is not risky', () => {
    const { pull } = state;
    state.pull = { ...pull, headRepo: 'stranger/repo' };
    expect(write).toThrow('is from a fork');
    state.pull = { ...pull, headSha: OLD };
    expect(write).toThrow('is not the head');
    state.pull = { ...pull, baseRef: 'feat/a' };
    expect(write).toThrow('goes into feat/a');
    state.pull = pull;
    state.files = ['README.md'];
    expect(write).toThrow('no file of the risk list');
  });
});

/** Takes the answer through the output file, as the two jobs do. */
const session = (result: string): void => {
  const file = join(dir, 'session.json');
  writeFileSync(file, JSON.stringify([{ type: 'result', result }]));
  const output = join(dir, 'answer');
  writeFileSync(output, '');
  vi.stubEnv('GITHUB_OUTPUT', output);
  writeAnswer(file);
  vi.stubEnv('REVIEW_ANSWER', readFileSync(output, 'utf8').replace(/^text=|\n$/g, ''));
  vi.stubEnv('GITHUB_OUTPUT', join(dir, 'output'));
};

describe('postReview', () => {
  const post = (): void => postReview(7, HEAD);

  it('posts one comment with the record of the commit', () => {
    session(MESSAGE);
    post();
    const [body = ''] = state.posted;
    const comment = { author: 'github-actions[bot]', body, createdAt: '' };
    expect(reviewRecords([comment])).toMatchObject([{ sha: HEAD, open: [{ id: 'R1' }] }]);
    expect(body).toContain('**R1: It passes.**');
    expect(body).toContain('Push a fix, or');
  });

  it('asks for a new PR when the PR merged before the review ended', () => {
    Object.assign(state.pull, { merged: true });
    session(MESSAGE);
    post();
    expect(state.posted[0]).toContain('Put a fix in a new PR.');
    expect(state.posted[0]).not.toContain('Push a fix');
  });

  it('reads the answer at the end of a long message', () => {
    session(`${'x'.repeat(50_000)}\n${MESSAGE}`);
    post();
    expect(state.posted[0]).toContain('**R1: It passes.**');
  });

  it('puts each field in code when GitHub renders one as a mention', () => {
    session(MESSAGE);
    state.html = '<a class="user-mention">@x</a>';
    post();
    expect(state.posted[0]).toContain('**R1: `It passes.`**');
  });

  it.each(['FACTORY_LIMITED', 'FACTORY_RUNNER_OUTDATED'])(
    'posts nothing with %s, and does not fail',
    (name) => {
      vi.stubEnv(name, 'true');
      expect(post).not.toThrow();
      expect(state.posted).toEqual([]);
    }
  );

  it('fails when the run failed or gave no complete answer', () => {
    expect(post).toThrow('gave no answer');
    session('All good.');
    expect(post).toThrow('no JSON block');
    session(`${MESSAGE}\n${'\u0001'.repeat(50_000)}`);
    expect(post).toThrow('no JSON block');
    expect(Buffer.byteLength(process.env.REVIEW_ANSWER ?? '')).toBeLessThan(128 * 1024);
    session('All good.');
    const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    expect(post).toThrow('no JSON block');
    expect(stdout).toHaveBeenCalledWith('::error::The answer has no JSON block.\n');
    stdout.mockRestore();
    session(MESSAGE);
    vi.stubEnv('WORK_RESULT', 'cancelled');
    expect(post).toThrow('ended with status cancelled');
    expect(state.posted).toEqual([]);
  });
});
