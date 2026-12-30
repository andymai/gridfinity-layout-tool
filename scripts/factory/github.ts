import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import {
  failedOnMain,
  parseFactoryBranch,
  type MainJob,
  type PullSummary,
  type Review,
} from './gate.core.ts';
import { errorFingerprint, errorPlace, intakeSource } from './intake.core.ts';
import {
  LABEL,
  RESTARTED,
  parseDependsOn,
  workedRounds,
  type FactoryConfig,
  type IssueDetail,
  type IssueSummary,
  type ThreadComment,
} from './queue.core.ts';
import type { ReviewThread } from './review.core.ts';
import { riskAreas, type ChangedFile, type RiskArea } from './risk.core.ts';
import { TIMER_WORKFLOW, parseTimer, planWake, timerAt, type Timer } from './wake.core.ts';
import { runsToday, type NamedRun } from './riskGate.core.ts';

export function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

export const repo = (): string => env('GITHUB_REPOSITORY');
export const runUrl = (): string =>
  `${env('GITHUB_SERVER_URL')}/${repo()}/actions/runs/${env('GITHUB_RUN_ID')}`;

export function parseJson(text: string, source: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`${source} did not return valid JSON`, { cause: error });
  }
}

export function gh(args: readonly string[], token?: string): string {
  return execFileSync('gh', args, {
    ...(token === undefined ? {} : { env: { ...process.env, GH_TOKEN: token } }),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

export function git(args: readonly string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}

/** gh prints one JSON value per line with this jq filter, across every page. */
export function ghLines<T>(path: string, filter: string): T[] {
  return gh(['api', '--paginate', path, '--jq', `${filter} | tojson`])
    .split('\n')
    .filter(Boolean)
    .map((line) => parseJson(line, `gh api ${path}`) as T);
}

export function ghJson(args: readonly string[]): unknown {
  return parseJson(gh(['api', ...args]), `gh api ${args.join(' ')}`);
}

export function readIfExists(path: string): string | null {
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

export function note(line: string): void {
  process.stdout.write(`${line}\n`);
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) appendFileSync(file, `${line}\n\n`);
}

export function addLabels(issue: number, labels: readonly string[]): void {
  if (labels.length === 0) return;
  gh([
    'api',
    '-X',
    'POST',
    `repos/${repo()}/issues/${issue}/labels`,
    ...labels.flatMap((l) => ['-f', `labels[]=${l}`]),
  ]);
}

export function removeLabel(issue: number, label: string): void {
  const path = `repos/${repo()}/issues/${issue}/labels/${encodeURIComponent(label)}`;
  try {
    execFileSync('gh', ['api', '-X', 'DELETE', path], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    if (!((error as { stderr?: string }).stderr ?? '').includes('HTTP 404')) throw error;
  }
}

/**
 * Adds before it removes. The gate and the dispatcher read labels while the
 * other one writes, and an item with neither label looks free to them.
 */
export function swapLabel(issue: number, from: string, to: string): void {
  addLabels(issue, [to]);
  removeLabel(issue, from);
}

export function fetchLabels(issue: number): string[] {
  return ghJson([`repos/${repo()}/issues/${issue}`, '--jq', '[.labels[].name]']) as string[];
}

/**
 * A run that a newer push cancelled has no verdict, so the latest run with one counts.
 * A busy main can put more than 20 cancelled runs in front of it.
 */
export function mainFailingChecks(required: readonly string[]): string[] {
  const branch = encodeURIComponent(env('FACTORY_BASE_REF'));
  const runId = ghJson([
    `repos/${repo()}/actions/workflows/ci.yml/runs?branch=${branch}&event=push&status=completed&per_page=100`,
    '--jq',
    '[.workflow_runs[] | select(.conclusion == "success" or .conclusion == "failure") | .id][0] | tojson',
  ]) as number | null;
  if (runId === null) return [];
  const jobs = ghLines<MainJob>(
    `repos/${repo()}/actions/runs/${runId}/jobs?per_page=100`,
    '.jobs[] | {name, conclusion}'
  );
  return failedOnMain(jobs, required);
}

/** The main commit that the PR's head is based on, or null when GitHub cannot say. */
export function mergeBase(sha: string): string | null {
  try {
    const branch = encodeURIComponent(env('FACTORY_BASE_REF'));
    const base = ghJson([
      `repos/${repo()}/compare/${branch}...${sha}`,
      '--jq',
      '.merge_base_commit.sha | tojson',
    ]) as string | null;
    return typeof base === 'string' && /^[0-9a-f]{40}$/.test(base) ? base : null;
  } catch {
    note(`Could not read the merge base of ${sha}.`);
    return null;
  }
}

export function behindBy(base: string, head: string): number {
  return ghJson([`repos/${repo()}/compare/${base}...${head}`, '--jq', '.behind_by']) as number;
}

export function postComment(issue: number, body: string): void {
  gh(['api', '-X', 'POST', `repos/${repo()}/issues/${issue}/comments`, '-f', `body=${body}`]);
}

export function closeIssue(issue: number, reason: 'not_planned' | 'duplicate'): void {
  gh([
    'api',
    '-X',
    'PATCH',
    `repos/${repo()}/issues/${issue}`,
    '-f',
    'state=closed',
    '-f',
    `state_reason=${reason}`,
  ]);
}

export function labeledTimes(issue: number, label: string): string[] {
  return ghLines<string>(
    `repos/${repo()}/issues/${issue}/events?per_page=100`,
    `.[] | select(.event == "labeled" and .label.name == ${JSON.stringify(label)}) | .created_at`
  );
}

export const roundTimes = (item: number, label: string): string[] =>
  workedRounds(labeledTimes(item, label), [
    ...labeledTimes(item, LABEL.waiting),
    ...labeledTimes(item, RESTARTED),
  ]);

export const countRounds = (item: number, label: string): number => roundTimes(item, label).length;

export function listReviews(pr: number): Review[] {
  return ghLines<Review>(
    `repos/${repo()}/pulls/${pr}/reviews?per_page=100`,
    '.[] | {id, author: (.user.login // ""), state, commitId: (.commit_id // ""), submittedAt: (.submitted_at // "")}'
  );
}

export const RUN_FIELDS =
  '{id, status, conclusion, title: .display_title, createdAt: .created_at, updatedAt: .updated_at}';

/** Each run of this UTC day, and at least one page, so a failed review still counts days later. */
export function recentRuns(workflow: string, now: Date): NamedRun[] {
  const path = `repos/${repo()}/actions/workflows/${workflow}/runs?per_page=100`;
  const runs: NamedRun[] = [];
  for (let page = 1; ; page++) {
    const jq = `[.workflow_runs[] | ${RUN_FIELDS}]`;
    const next = ghJson([`${path}&page=${page}`, '--jq', jq]) as NamedRun[];
    runs.push(...next);
    if (next.length < 100 || runsToday(next, now) < next.length) return runs;
  }
}

const MAX_REASON_CHARS = 300;

/** The first error that GitHub shows on the failed jobs of a run, with a link to the run. */
export function whyFailed(runId: number): string {
  const url = `${env('GITHUB_SERVER_URL')}/${repo()}/actions/runs/${runId}`;
  try {
    const jobs = ghLines<{ id: number; name: string; conclusion: string | null }>(
      `repos/${repo()}/actions/runs/${runId}/jobs?per_page=100`,
      '.jobs[] | select(.conclusion != "success" and .conclusion != "skipped") | {id, name, conclusion}'
    );
    const errors = jobs.flatMap(({ id, name }) =>
      ghLines<string>(
        `repos/${repo()}/check-runs/${id}/annotations?per_page=100`,
        '.[] | select(.annotation_level == "failure") | .message'
      ).map((message) => `${name}: ${message.replace(/\s+/g, ' ').slice(0, MAX_REASON_CHARS)}`)
    );
    const reason =
      errors.find((error) => !error.includes(': Process completed with exit code')) ??
      jobs.map(({ name, conclusion }) => `${name}: ${conclusion ?? 'no result'}`).at(0) ??
      'GitHub shows no failed job';
    return `The last run ended with "${reason}" (${url}).`;
  } catch {
    // The check must turn red without the reason too.
    return `GitHub did not give the reason for the last run (${url}).`;
  }
}

/** A renamed file counts under its old path too, and one that only moved has an empty patch. */
const FILE_FIELDS =
  '(.patch // (if .changes == 0 then "" else null end)) as $patch | (.filename, (.previous_filename // empty)) | {path: ., patch: $patch}';

export function listFiles(pr: number): ChangedFile[] {
  return ghLines<ChangedFile>(
    `repos/${repo()}/pulls/${pr}/files?per_page=100`,
    `.[] | ${FILE_FIELDS}`
  );
}

/** GitHub names at most this many files of a commit, so a larger change counts as risky. */
const MAX_COMPARED_FILES = 300;

/** The areas of a commit and not of its PR, because a push between two requests changes a PR. */
export function areasOf(sha: string): ReadonlyMap<RiskArea, readonly string[]> {
  const files = ghJson([
    `repos/${repo()}/compare/${env('FACTORY_BASE_REF')}...${sha}?per_page=1`,
    ...['--jq', `[.files[] | ${FILE_FIELDS}]`],
  ]) as ChangedFile[];
  if (files.length < MAX_COMPARED_FILES) return riskAreas(files);
  const all: RiskArea[] = ['savedData', 'ci'];
  return new Map(all.map((area) => [area, [`${MAX_COMPARED_FILES} files or more`]]));
}

const PULL_SEARCH = `query($q: String!, $endCursor: String) {
  search(query: $q, type: ISSUE, first: 100, after: $endCursor) {
    nodes { ... on PullRequest { number headRefName isCrossRepository additions deletions } }
    pageInfo { hasNextPage endCursor }
  }
}`;

export interface FoundPull {
  readonly number: number;
  readonly changedLines: number;
}

/** The agent PRs that match, by the rule of `isAgentPr`. */
export function findAgentPulls(query: string): FoundPull[] {
  return gh([
    ...['api', 'graphql', '--paginate', '-f', `query=${PULL_SEARCH}`],
    ...['-f', `q=repo:${repo()} is:pr head:daiku/issue- ${query}`],
    '--jq',
    '.data.search.nodes[] | {number, headRef: .headRefName, fork: .isCrossRepository, changedLines: (.additions + .deletions)} | tojson',
  ])
    .split('\n')
    .filter(Boolean)
    .map(
      (line) => parseJson(line, 'gh api search') as FoundPull & { headRef: string; fork: boolean }
    )
    .filter((pr) => !pr.fork && parseFactoryBranch(pr.headRef) !== null)
    .map(({ number, changedLines }) => ({ number, changedLines }));
}

export const searchAgentPulls = (query: string): number[] =>
  findAgentPulls(query).map((pr) => pr.number);

export interface NewPull {
  readonly title: string;
  readonly head: string;
  readonly base: string;
  readonly body: string;
}

/** The owner of `FACTORY_PR_TOKEN` becomes the author. Without a token that works, the App does. */
export function createPull(pull: NewPull): { number: number; node_id: string } {
  const args = [
    ...['api', '-X', 'POST', `repos/${repo()}/pulls`],
    ...['-f', `title=${pull.title}`, '-f', `head=${pull.head}`],
    ...['-f', `base=${pull.base}`, '-f', `body=${pull.body}`],
  ];
  const open = (token?: string): { number: number; node_id: string } =>
    parseJson(gh(args, token), 'gh api pulls') as { number: number; node_id: string };
  const personal = process.env.FACTORY_PR_TOKEN;
  if (!personal) return open();
  // Only a fine-grained token can be limited to this repository and to pull requests.
  if (!personal.startsWith('github_pat_')) {
    note('`FACTORY_PR_TOKEN` is not a fine-grained token, so the App opens the PR.');
    return open();
  }
  try {
    return open(personal);
  } catch {
    note('`FACTORY_PR_TOKEN` could not open the PR, so the App opens it.');
    return open();
  }
}

export interface PullDetail extends PullSummary {
  readonly state: string;
  readonly nodeId: string;
  /** null until GitHub computes it. */
  readonly mergeable: boolean | null;
}

export function fetchPull(pr: number): PullDetail {
  return ghJson([
    `repos/${repo()}/pulls/${pr}`,
    '--jq',
    '{number, state, mergeable, nodeId: .node_id, author: .user.login, headRef: .head.ref, headSha: .head.sha, headRepo: (.head.repo.full_name // null), labels: [.labels[].name]}',
  ]) as PullDetail;
}

interface RestIssue {
  readonly number: number;
  readonly title: string;
  readonly body: string | null;
  readonly html_url: string;
  readonly user: { readonly login: string };
  readonly labels: readonly { readonly name: string }[];
  readonly assignees: readonly { readonly login: string }[];
  readonly created_at: string;
  readonly state: string;
  readonly pull_request?: unknown;
}

interface RestComment {
  readonly user: { readonly login: string };
  readonly body: string | null;
  readonly created_at: string;
}

function toSummary(issue: RestIssue, bot: string): IssueSummary {
  return {
    number: issue.number,
    author: issue.user.login,
    labels: issue.labels.map((l) => l.name),
    assignees: issue.assignees.map((a) => a.login),
    createdAt: issue.created_at,
    state: issue.state === 'closed' ? 'closed' : 'open',
    isPullRequest: issue.pull_request !== undefined,
    intakeSource: intakeSource(issue.user.login, issue.body ?? '', bot),
    errorFingerprint: errorFingerprint(issue.user.login, issue.body ?? ''),
    errorPlace: errorPlace(issue.user.login, issue.title, issue.body ?? ''),
    dependsOn: parseDependsOn(issue.body ?? ''),
  };
}

export function renderMarkdown(text: string): string {
  return gh([
    'api',
    '-X',
    'POST',
    'markdown',
    '-f',
    `text=${text}`,
    '-f',
    'mode=gfm',
    '-f',
    `context=${repo()}`,
  ]);
}

export function listIssues(
  config: FactoryConfig,
  label?: string,
  state: 'open' | 'closed' = 'open'
): IssueSummary[] {
  const filter = label === undefined ? '' : `&labels=${encodeURIComponent(label)}`;
  return ghLines<RestIssue>(
    `repos/${repo()}/issues?state=${state}&per_page=100${filter}`,
    '.[]'
  ).map((issue) => toSummary(issue, config.bot));
}

export interface PullState extends PullSummary {
  readonly merged: boolean;
}

/**
 * Open PRs come from every page. Closed PRs come from the first page only, the
 * 100 updated last, because the repository has thousands.
 */
export function listPulls(state: 'open' | 'closed'): PullState[] {
  const path = `repos/${repo()}/pulls?state=${state}&sort=updated&direction=desc&per_page=100`;
  const fields =
    '{number, author: .user.login, headRef: .head.ref, headSha: .head.sha, headRepo: (.head.repo.full_name // null), labels: [.labels[].name], merged: (.merged_at != null)}';
  return state === 'open'
    ? ghLines<PullState>(path, `.[] | ${fields}`)
    : (ghJson([path, '--jq', `[.[] | ${fields}]`]) as PullState[]);
}

export function listComments(issue: number, since?: string): ThreadComment[] {
  const after = since === undefined ? '' : `&since=${encodeURIComponent(since)}`;
  return ghLines<RestComment>(
    `repos/${repo()}/issues/${issue}/comments?per_page=100${after}`,
    '.[]'
  ).map((c) => ({ author: c.user.login, body: c.body ?? '', createdAt: c.created_at }));
}

const OPEN_THREADS = `query($owner: String!, $name: String!, $pr: Int!, $endCursor: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $pr) {
      reviewThreads(first: 100, after: $endCursor) {
        nodes {
          isResolved isOutdated path line originalLine
          comments(first: 20) { nodes {
            fullDatabaseId body author { __typename login }
            pullRequestReview { body comments { totalCount } }
          } }
        }
        pageInfo { hasNextPage endCursor }
      }
    }
  }
}`;

export function listOpenThreads(pr: number): ReviewThread[] {
  const [owner, name] = repo().split('/');
  return gh([
    ...['api', 'graphql', '--paginate', '-f', `query=${OPEN_THREADS}`],
    ...['-f', `owner=${owner}`, '-f', `name=${name}`, '-F', `pr=${pr}`],
    '--jq',
    '.data.repository.pullRequest.reviewThreads.nodes[] | select(.isResolved | not) | {id: (.comments.nodes[0].fullDatabaseId | tonumber), path, line: (.line // .originalLine), outdated: .isOutdated, comments: [.comments.nodes[] | {author: (.author.login // ""), bot: (.author.__typename == "Bot"), body, review: (.pullRequestReview | if . then {body, comments: .comments.totalCount} else null end)}]} | tojson',
  ])
    .split('\n')
    .filter(Boolean)
    .map((line) => parseJson(line, 'gh api reviewThreads') as ReviewThread);
}

export function fetchDetail(issue: number, config: FactoryConfig): IssueDetail {
  const raw = parseJson(
    gh(['api', `repos/${repo()}/issues/${issue}`]),
    'gh api issues'
  ) as RestIssue;
  return {
    ...toSummary(raw, config.bot),
    title: raw.title,
    body: raw.body ?? '',
    url: raw.html_url,
    comments: listComments(issue),
  };
}

function activeTimers(): Timer[] {
  return ['queued', 'in_progress'].flatMap((status) =>
    ghLines<{ id: number; title: string }>(
      `repos/${repo()}/actions/workflows/${TIMER_WORKFLOW}/runs?status=${status}&per_page=100`,
      '.workflow_runs[] | {id, title: .display_title}'
    ).flatMap((run) => parseTimer(run.id, run.title) ?? [])
  );
}

export function scheduleWake(workflow: string, wantAt: number | null): void {
  const plan = planWake(activeTimers(), workflow, wantAt, new Date());
  if (plan.kind === 'keep') return;
  const at = timerAt(plan.at);
  gh(['workflow', 'run', TIMER_WORKFLOW, '-f', `workflow=${workflow}`, '-f', `at=${at}`]);
  note(`${workflow} runs again at ${at}.`);
  for (const id of plan.cancel) {
    try {
      gh(['api', '-X', 'POST', `repos/${repo()}/actions/runs/${id}/cancel`]);
    } catch {
      // The timer finished between the list and the cancel.
    }
  }
}

export function lastReportAt(): string | null {
  const latest = ghJson([
    `repos/${repo()}/issues?labels=${encodeURIComponent(LABEL.report)}&state=all&per_page=1`,
  ]) as readonly { created_at: string }[];
  return latest[0]?.created_at ?? null;
}
