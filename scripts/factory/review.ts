/** The steps of a review run. factory.ts starts them from factory-worker.yml. */

import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readTriageSession, renderedProblem } from './intake.core.ts';
import { isTrustedAuthor, type FactoryConfig } from './queue.core.ts';
import {
  buildReviewBrief,
  buildReviewComment,
  nextRecord,
  parseAnswer,
  repliesTo,
  reviewRecords,
  threadsForBrief,
  type ReviewRecord,
} from './review.core.ts';
import type { RiskArea } from './risk.core.ts';
import {
  areasOf,
  behindBy,
  env,
  ghJson,
  listComments,
  listOpenThreads,
  mergeBase,
  note,
  parseJson,
  postComment,
  readIfExists,
  renderMarkdown,
  repo,
  runUrl,
} from './github.ts';

interface ReviewTarget {
  readonly title: string;
  readonly body: string;
  readonly author: string;
  readonly headSha: string;
  readonly headRepo: string | null;
  readonly baseRef: string;
}

function isRewritten(last: ReviewRecord | null, headSha: string): boolean {
  if (last === null) return false;
  try {
    return behindBy(last.sha, headSha) > 0;
  } catch {
    return true;
  }
}

export function writeReviewBrief(
  pr: number,
  sha: string,
  dir: string,
  config: FactoryConfig
): void {
  const target = ghJson([
    `repos/${repo()}/pulls/${pr}`,
    '--jq',
    '{title, body: (.body // ""), author: .user.login, headSha: .head.sha, headRepo: (.head.repo.full_name // null), baseRef: .base.ref}',
  ]) as ReviewTarget;
  if (target.headRepo !== repo()) {
    throw new Error(`PR #${pr} is from a fork, and a review runs the code of the change.`);
  }
  if (target.headSha !== sha) throw new Error(`${sha} is not the head of PR #${pr} any more.`);
  if (target.baseRef !== env('FACTORY_BASE_REF')) {
    throw new Error(
      `PR #${pr} goes into ${target.baseRef}, so its files are not those of a merge.`
    );
  }
  const areas = areasOf(sha);
  if (areas.size === 0) throw new Error(`PR #${pr} touches no file of the risk list.`);
  const baseSha = mergeBase(sha);
  if (baseSha === null) throw new Error(`GitHub did not name the merge base of ${sha}.`);
  const comments = listComments(pr);
  const last = reviewRecords(comments).at(-1) ?? null;
  const isTrusted = (login: string): boolean => isTrustedAuthor(login, config);
  writeFileSync(
    join(dir, 'brief.md'),
    buildReviewBrief({
      pr,
      title: target.title,
      body: target.body,
      author: target.author,
      baseSha,
      headSha: sha,
      areas,
      last,
      rewritten: isRewritten(last, sha),
      replies: repliesTo(last, comments, isTrusted),
      threads: threadsForBrief(listOpenThreads(pr), isTrusted),
    })
  );
  appendFileSync(env('GITHUB_OUTPUT'), `areas=${[...areas.keys()].join(',')}\n`);
  note(`Wrote the review brief for PR #${pr} at ${sha}.`);
}

/** The job that posts gets the answer in one environment variable, and Linux allows 128 KB for one. */
const MAX_ANSWER_BYTES = 100_000;

/**
 * Takes the answer from the session and gives it to the next job as an output.
 * A file would not do: the code of the PR can write or link any file in the
 * work tree.
 */
export function writeAnswer(executionFile: string | undefined): void {
  const session = executionFile ? readIfExists(executionFile) : null;
  if (session === null) return;
  const { result } = readTriageSession(parseJson(session, executionFile ?? 'session'));
  if (result === null) return;
  // The JSON block is at the end. A block that this cuts has no opening fence, so it does not pass.
  let end = result;
  while (Buffer.byteLength(JSON.stringify(end)) > MAX_ANSWER_BYTES) {
    end = end.slice(Math.ceil(end.length / 10));
  }
  if (end !== result) {
    note(`The answer has ${result.length} characters. Only the last ${end.length} go on.`);
  }
  appendFileSync(env('GITHUB_OUTPUT'), `text=${JSON.stringify(end)}\n`);
}

/**
 * Posts the result, which holds the record that the gate reads. A run that
 * throws here fails, and the gate starts another one.
 */
export function postReview(pr: number, sha: string): void {
  if (process.env.FACTORY_LIMITED === 'true') {
    note(`Both Claude accounts are at their usage limit, so PR #${pr} gets its review later.`);
    return;
  }
  if (process.env.FACTORY_RUNNER_OUTDATED === 'true') {
    note(`factory/runner has an old worker file, so PR #${pr} gets its review later.`);
    return;
  }
  // GitHub shows this command on the job, and the sweep reads it from there.
  const fail = (reason: string): never => {
    process.stdout.write(`::error::${reason}\n`);
    throw new Error(reason);
  };
  const status = process.env.WORK_RESULT ?? 'unknown';
  const text = process.env.REVIEW_ANSWER;
  if (status !== 'success' || !text) {
    return fail(`The review ended with status ${status} and gave no answer.`);
  }
  const message = parseJson(text, 'REVIEW_ANSWER') as string;
  const areas = env('REVIEW_AREAS').split(',') as RiskArea[];
  const last = reviewRecords(listComments(pr)).at(-1) ?? null;
  const parsed = parseAnswer(message, areas, last?.open ?? []);
  if (!parsed.ok) return fail(parsed.reason);
  // Not run_started_at, which moves when a person runs only this job again.
  const startedAt = ghJson([
    `repos/${repo()}/actions/runs/${env('GITHUB_RUN_ID')}`,
    '--jq',
    '.created_at | tojson',
  ]) as string;
  const { answer } = parsed;
  const record = nextRecord(last, answer, sha, startedAt);
  const { merged } = ghJson([`repos/${repo()}/pulls/${pr}`, '--jq', '{merged}']) as {
    readonly merged: boolean;
  };
  const about = { record, answer, areas, merged, threads: listOpenThreads(pr) };
  const comment = (strict: boolean): string =>
    buildReviewComment({ ...about, repo: repo(), pr, runUrl: runUrl(), strict });
  const plain = comment(false);
  postComment(pr, renderedProblem(renderMarkdown(plain), repo()) === null ? plain : comment(true));
  note(`Posted the review of PR #${pr} at ${sha}: ${record.open.length} open.`);
}
