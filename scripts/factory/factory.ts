/**
 * The factory's queue and worker bookkeeping, run from the factory workflows.
 * Runs on Node's type stripping with no install step, so it imports the core
 * module by its .ts name and talks to GitHub only through the gh and git CLIs.
 *
 * Usage:
 *   node scripts/factory/factory.ts dispatch
 *   node scripts/factory/factory.ts brief <issue>
 *   node scripts/factory/factory.ts publish <issue>
 *   node scripts/factory/factory.ts session <execution-file>
 */

import { execFileSync } from 'node:child_process';
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import {
  LABEL,
  buildBrief,
  hasMaintainerReplyAfter,
  isAwaitingReply,
  choosePrTitle,
  composePrBody,
  formatSession,
  summarizeSession,
  isEligibleForWork,
  isStaleRunning,
  isTrustedAuthor,
  parseConfig,
  parseResult,
  pickNext,
  planFinish,
  shouldAutoQueue,
  startOfUtcDay,
  hasDeployMarker,
  protectedPaths,
  type AgentResult,
  type FactoryConfig,
  type IssueDetail,
  type IssueSummary,
  type LabelPlan,
  type ThreadComment,
  type Outcome,
} from './queue.core.ts';

const WORKER_WORKFLOW = 'factory-worker.yml';
// A run's Actions cache scope is its ref. On this ref, nothing the agent job
// writes reaches the caches that main, CI, and the self-hosted runners restore.
const RUNNER_REF = 'factory/runner';

interface RestIssue {
  readonly number: number;
  readonly title: string;
  readonly body: string | null;
  readonly html_url: string;
  readonly user: { readonly login: string };
  readonly labels: readonly { readonly name: string }[];
  readonly created_at: string;
  readonly state: string;
  readonly pull_request?: unknown;
}

interface RestComment {
  readonly user: { readonly login: string };
  readonly body: string | null;
  readonly created_at: string;
}

interface RunSummary {
  readonly status: string;
  readonly createdAt: string;
}

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

const repo = (): string => env('GITHUB_REPOSITORY');
const runUrl = (): string =>
  `${env('GITHUB_SERVER_URL')}/${repo()}/actions/runs/${env('GITHUB_RUN_ID')}`;

function parseJson(text: string, source: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`${source} did not return valid JSON`, { cause: error });
  }
}

function gh(args: readonly string[]): string {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}

function git(args: readonly string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}

/** gh prints one JSON value per line with this jq filter, across every page. */
function ghLines<T>(path: string, filter: string): T[] {
  return gh(['api', '--paginate', path, '--jq', `${filter} | tojson`])
    .split('\n')
    .filter(Boolean)
    .map((line) => parseJson(line, `gh api ${path}`) as T);
}

function readIfExists(path: string): string | null {
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

function note(line: string): void {
  process.stdout.write(`${line}\n`);
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) appendFileSync(file, `${line}\n\n`);
}

function toSummary(issue: RestIssue): IssueSummary {
  return {
    number: issue.number,
    author: issue.user.login,
    labels: issue.labels.map((l) => l.name),
    createdAt: issue.created_at,
    state: issue.state === 'closed' ? 'closed' : 'open',
    isPullRequest: issue.pull_request !== undefined,
  };
}

function listIssues(label?: string): IssueSummary[] {
  const filter = label === undefined ? '' : `&labels=${encodeURIComponent(label)}`;
  return ghLines<RestIssue>(`repos/${repo()}/issues?state=open&per_page=100${filter}`, '.[]').map(
    toSummary
  );
}

function listComments(issue: number, since: string): ThreadComment[] {
  const path = `repos/${repo()}/issues/${issue}/comments?per_page=100&since=${encodeURIComponent(since)}`;
  return ghLines<RestComment>(path, '.[]').map((c) => ({
    author: c.user.login,
    body: c.body ?? '',
    createdAt: c.created_at,
  }));
}

function fetchDetail(issue: number): IssueDetail {
  const raw = parseJson(
    gh(['api', `repos/${repo()}/issues/${issue}`]),
    'gh api issues'
  ) as RestIssue;
  const comments = ghLines<RestComment>(
    `repos/${repo()}/issues/${issue}/comments?per_page=100`,
    '.[]'
  );
  return {
    ...toSummary(raw),
    title: raw.title,
    body: raw.body ?? '',
    url: raw.html_url,
    comments: comments.map((c) => ({
      author: c.user.login,
      body: c.body ?? '',
      createdAt: c.created_at,
    })),
  };
}

function addLabels(issue: number, labels: readonly string[]): void {
  if (labels.length === 0) return;
  gh([
    'api',
    '-X',
    'POST',
    `repos/${repo()}/issues/${issue}/labels`,
    ...labels.flatMap((l) => ['-f', `labels[]=${l}`]),
  ]);
}

function removeLabel(issue: number, label: string): void {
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

function applyPlan(issue: number, plan: LabelPlan): void {
  for (const label of plan.remove) removeLabel(issue, label);
  addLabels(issue, plan.add);
  if (plan.comment !== null) {
    gh([
      'api',
      '-X',
      'POST',
      `repos/${repo()}/issues/${issue}/comments`,
      '-f',
      `body=${plan.comment}`,
    ]);
  }
}

function lastLabeledAt(issue: number, label: string): string | null {
  const times = ghLines<string>(
    `repos/${repo()}/issues/${issue}/events?per_page=100`,
    `.[] | select(.event == "labeled" and .label.name == ${JSON.stringify(label)}) | .created_at`
  );
  return times.at(-1) ?? null;
}

function workerRuns(config: FactoryConfig): RunSummary[] {
  const limit = String(Math.max(50, config.dailyCap + 5));
  const args = [
    'run',
    'list',
    '--workflow',
    WORKER_WORKFLOW,
    '--limit',
    limit,
    '--json',
    'status,createdAt',
  ];
  return parseJson(gh(args), 'gh run list') as RunSummary[];
}

const hasActiveRun = (runs: readonly RunSummary[]): boolean =>
  runs.some((r) => r.status !== 'completed');

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * GitHub keeps one pending run in a concurrency group and drops the rest, so a
 * dispatch must not depend on the event that started it. It reads the state of
 * every open issue instead.
 */
function reconcile(config: FactoryConfig): void {
  for (const issue of listIssues()) {
    if (shouldAutoQueue(issue, config)) {
      addLabels(issue.number, [LABEL.queued]);
      note(`Queued #${issue.number}.`);
      continue;
    }
    if (!isAwaitingReply(issue, config)) continue;
    const stoppedAt = [LABEL.blocked, LABEL.failed]
      .filter((l) => issue.labels.includes(l))
      .map((l) => lastLabeledAt(issue.number, l) ?? issue.createdAt)
      .sort()
      .at(-1);
    if (stoppedAt === undefined) continue;
    if (hasMaintainerReplyAfter(listComments(issue.number, stoppedAt), stoppedAt, config)) {
      removeLabel(issue.number, LABEL.blocked);
      removeLabel(issue.number, LABEL.failed);
      addLabels(issue.number, [LABEL.queued]);
      note(`Queued #${issue.number} again after a reply.`);
    }
  }
}

/** A run that GitHub cancels before it starts leaves its task marked running, so the task goes back in the queue. */
function requeueAbandoned(workerActive: boolean, now: Date, config: FactoryConfig): void {
  for (const issue of listIssues(LABEL.running)) {
    const labeledAt = lastLabeledAt(issue.number, LABEL.running) ?? issue.createdAt;
    if (isStaleRunning(labeledAt, now, workerActive, config)) {
      removeLabel(issue.number, LABEL.running);
      addLabels(issue.number, [LABEL.queued]);
      note(`Queued #${issue.number} again: it was marked running, and no worker run was live.`);
    }
  }
}

async function dispatch(config: FactoryConfig): Promise<void> {
  reconcile(config);

  const now = new Date();
  const runs = workerRuns(config);
  const workerActive = hasActiveRun(runs);
  requeueAbandoned(workerActive, now, config);
  if (workerActive) {
    note('A worker run is live, so nothing new starts.');
    return;
  }

  const dayStart = startOfUtcDay(now).getTime();
  const runsToday = runs.filter((r) => Date.parse(r.createdAt) >= dayStart).length;
  if (runsToday >= config.dailyCap) {
    note(
      `The daily cap of ${config.dailyCap} worker runs is reached. The queue waits for the next UTC day.`
    );
    return;
  }

  let pick = pickNext(listIssues(LABEL.queued), now, config);
  if (pick.next === null && pick.waitMs !== null) {
    note(`The next task leaves its grace period in ${Math.ceil(pick.waitMs / 1000)} s. Waiting.`);
    await sleep(pick.waitMs + 5_000);
    if (hasActiveRun(workerRuns(config))) {
      note('A worker run started during the wait, so nothing new starts.');
      return;
    }
    pick = pickNext(listIssues(LABEL.queued), new Date(), config);
  }
  if (pick.next === null) {
    note('No task is ready.');
    return;
  }

  const issue = pick.next.number;
  removeLabel(issue, LABEL.queued);
  addLabels(issue, [LABEL.running]);
  try {
    gh(['workflow', 'run', WORKER_WORKFLOW, '--ref', RUNNER_REF, '-f', `issue=${issue}`]);
  } catch (error) {
    removeLabel(issue, LABEL.running);
    addLabels(issue, [LABEL.queued]);
    throw error;
  }
  note(`Started the worker on #${issue}.`);

  // The next dispatch must see this run as live, or it can start a second task.
  for (let attempt = 0; attempt < 12; attempt++) {
    await sleep(5_000);
    if (hasActiveRun(workerRuns(config))) return;
  }
  note('The new worker run did not show in the run list within 60 s.');
}

function brief(issue: number, dir: string, config: FactoryConfig): void {
  // A result.json that is already here would decide the run without the agent.
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const detail = fetchDetail(issue);
  if (!isEligibleForWork(detail, config)) {
    throw new Error(
      `#${issue} is not eligible: it needs an open issue by a trusted author, with the ${LABEL.running} label and no ${LABEL.optOut} label.`
    );
  }
  writeFileSync(join(dir, 'brief.md'), buildBrief(detail, config));
  note(`Wrote the brief for #${issue}.`);
}

function openPullRequest(
  issue: IssueDetail,
  dir: string,
  result: AgentResult & { status: 'ready' }
): Outcome {
  const bundle = join(dir, 'work.bundle');
  if (!existsSync(bundle)) {
    return {
      status: 'failed',
      reason: 'The worker reported the task ready, but it made no commits.',
    };
  }
  const base = env('FACTORY_BASE_SHA');
  const branch = env('FACTORY_BRANCH');
  git(['fetch', '--quiet', bundle, `refs/heads/${branch}:refs/heads/${branch}`]);

  // Without --no-renames a rename lists only its new path, and without -z git
  // quotes unusual paths, so a protected path could pass the prefix check.
  const changed = git(['diff', '--name-only', '--no-renames', '-z', base, branch])
    .split('\0')
    .filter(Boolean);
  const blocked = protectedPaths(changed);
  if (blocked.length > 0) {
    const list = blocked.map((p) => `\`${p}\``).join(', ');
    return {
      status: 'failed',
      reason: `The change edits ${list}. The factory does not publish changes to CI, review, or deploy settings, so a person must make that part.`,
    };
  }
  if (hasDeployMarker(git(['log', '--format=%B', `${base}..${branch}`]))) {
    return {
      status: 'failed',
      reason:
        'A commit message contains `[preview]` or `[deploy]`. The factory does not publish work that starts a Vercel build.',
    };
  }

  git(['push', '--quiet', 'origin', `refs/heads/${branch}:refs/heads/${branch}`]);
  const pr = parseJson(
    gh([
      'api',
      '-X',
      'POST',
      `repos/${repo()}/pulls`,
      '-f',
      `title=${choosePrTitle(issue.title, result.title)}`,
      '-f',
      `head=${branch}`,
      '-f',
      `base=${env('FACTORY_BASE_REF')}`,
      '-f',
      `body=${composePrBody(readIfExists(join(dir, 'pr-body.md')), issue.number, runUrl())}`,
    ]),
    'gh api pulls'
  ) as { number: number };
  return { status: 'pr_opened', pr: pr.number };
}

function publish(issue: number, dir: string, config: FactoryConfig): void {
  const detail = fetchDetail(issue);
  if (!isTrustedAuthor(detail.author, config)) {
    note(`#${issue} is not by a trusted author, so the factory leaves it alone.`);
    return;
  }

  const result = parseResult(readIfExists(join(dir, 'result.json')));
  let outcome: Outcome;
  if (result === null) {
    outcome = {
      status: 'failed',
      reason: `The worker job ended with status \`${process.env.WORK_RESULT ?? 'unknown'}\` and wrote no valid result.`,
    };
  } else if (result.status === 'ready') {
    try {
      outcome = openPullRequest(detail, dir, result);
    } catch (error) {
      process.stderr.write(
        `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`
      );
      outcome = {
        status: 'failed',
        reason: 'The work was ready, but the push or the PR request failed.',
      };
    }
  } else {
    outcome = result;
  }

  applyPlan(issue, planFinish(outcome, runUrl(), config));
  note(
    `Finished #${issue}: ${outcome.status}${outcome.status === 'pr_opened' ? ` (#${outcome.pr})` : ''}.`
  );
}

function session(file: string | undefined): void {
  if (!file) throw new Error('Usage: factory.ts session <execution-file>');
  const text = readIfExists(file);
  note(
    text === null
      ? 'The agent left no execution file.'
      : formatSession(summarizeSession(parseJson(text, file)))
  );
}

function issueArg(raw: string | undefined): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new Error(`Not an issue number: ${raw}`);
  return n;
}

const [command, arg] = process.argv.slice(2);
const config = parseConfig(process.env, env('GITHUB_REPOSITORY_OWNER'));

switch (command) {
  case 'dispatch':
    await dispatch(config);
    break;
  case 'brief':
    brief(issueArg(arg), env('FACTORY_DIR'), config);
    break;
  case 'publish':
    publish(issueArg(arg), env('FACTORY_DIR'), config);
    break;
  case 'session':
    session(arg);
    break;
  default:
    process.stderr.write(
      'Usage: factory.ts dispatch | brief <issue> | publish <issue> | session <file>\n'
    );
    process.exit(2);
}
