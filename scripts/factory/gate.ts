/**
 * The factory gate, run from .github/workflows/factory-gate.yml. It sets the
 * Factory gate check on the head commit of every open PR, and moves each agent
 * PR toward a merge: it reruns a failed check once, asks Greptile for a review,
 * queues a fix round, or hands the PR to a maintainer.
 *
 * Every trigger runs it from the default branch. It reads PRs only through the
 * API and never checks out their code.
 */

import { LABEL, parseConfig, type FactoryConfig } from './queue.core.ts';
import {
  ACTIONS_APP_ID,
  GATE_CHECK,
  MERGEABLE_RETRY_MIN,
  isBusy,
  REQUIRED_CHECKS,
  ciState,
  commitGate,
  countConflictRounds,
  gateStatus,
  groupByHead,
  greptileVerdict,
  isAgentPr,
  isMergeRound,
  mergeRoundMarker,
  nextAction,
  nextWakeMin,
  type CheckRun,
  type GateAction,
  type GateCheck,
  type GateStatus,
  type PullSummary,
} from './gate.core.ts';
import { DISPATCH_WORKFLOW, GATE_WORKFLOW } from './wake.core.ts';
import {
  addLabels,
  env,
  fetchLabels,
  gh,
  ghJson,
  ghLines,
  labeledTimes,
  listReviews,
  mainFailingChecks,
  note,
  postComment,
  repo,
  scheduleWake,
} from './github.ts';

interface GateRun {
  readonly id: number;
  readonly status: string;
  readonly conclusion: string | null;
  readonly title: string | null;
  readonly startedAt: string;
}

interface HeadCheck extends CheckRun {
  readonly jobId: number | null;
}

const PULL_FIELDS =
  '{number, author: .user.login, headRef: .head.ref, headSha: .head.sha, headRepo: (.head.repo.full_name // null), labels: [.labels[].name]}';

function listPulls(): PullSummary[] {
  return ghLines<PullSummary>(
    `repos/${repo()}/pulls?state=open&per_page=100`,
    `.[] | ${PULL_FIELDS}`
  );
}

function gateRuns(sha: string): GateRun[] {
  const name = encodeURIComponent(GATE_CHECK);
  return ghLines<GateRun>(
    `repos/${repo()}/commits/${sha}/check-runs?check_name=${name}&app_id=${ACTIONS_APP_ID}&filter=all&per_page=100`,
    '.check_runs[] | {id, status, conclusion, title: .output.title, startedAt: .started_at}'
  ).sort((a, b) => b.id - a.id);
}

/**
 * The gate updates its own check in place. A second run with the same name
 * would leave the ruleset to choose between two answers for one commit.
 */
function upsertCheck(sha: string, latest: GateRun | undefined, check: GateCheck): void {
  const status = check.conclusion === null ? 'in_progress' : 'completed';
  if (
    latest?.status === status &&
    latest.conclusion === check.conclusion &&
    latest.title === check.title
  ) {
    return;
  }
  const fields = [
    '-f',
    `status=${status}`,
    ...(check.conclusion === null ? [] : ['-f', `conclusion=${check.conclusion}`]),
    '-f',
    `output[title]=${check.title}`,
    '-f',
    `output[summary]=${check.summary}`,
  ];
  if (latest !== undefined) {
    try {
      gh(['api', '-X', 'PATCH', `repos/${repo()}/check-runs/${latest.id}`, ...fields]);
      return;
    } catch {
      note(`Could not update check run ${latest.id}, so the gate adds a new one.`);
    }
  }
  gh([
    'api',
    '-X',
    'POST',
    `repos/${repo()}/check-runs`,
    '-f',
    `name=${GATE_CHECK}`,
    '-f',
    `head_sha=${sha}`,
    ...fields,
  ]);
}

function upsertStatus(sha: string, check: GateCheck): void {
  const next = gateStatus(check);
  const current = ghLines<GateStatus>(
    `repos/${repo()}/commits/${sha}/statuses?per_page=100`,
    `.[] | select(.context == ${JSON.stringify(GATE_CHECK)} and .creator.login == "github-actions[bot]") | {state, description}`
  ).at(0);
  if (current?.state === next.state && current.description === next.description) return;
  gh([
    'api',
    '-X',
    'POST',
    `repos/${repo()}/statuses/${sha}`,
    '-f',
    `context=${GATE_CHECK}`,
    '-f',
    `state=${next.state}`,
    '-f',
    `description=${next.description}`,
  ]);
}

/** When a check and a status share a required name, both must pass, so they always agree. */
function publishGate(sha: string, latest: GateRun | undefined, check: GateCheck): void {
  upsertCheck(sha, latest, check);
  upsertStatus(sha, check);
}

function headChecks(sha: string): HeadCheck[] {
  const raw = ghLines<{
    name: string;
    status: string;
    conclusion: string | null;
    appId: number;
    detailsUrl: string | null;
  }>(
    `repos/${repo()}/commits/${sha}/check-runs?filter=latest&per_page=100`,
    '.check_runs[] | {name, status, conclusion, appId: .app.id, detailsUrl: .details_url}'
  );
  return raw.map((c) => {
    const jobId = /\/job\/(\d+)/.exec(c.detailsUrl ?? '')?.[1];
    const isFailedJob =
      c.appId === ACTIONS_APP_ID && c.status === 'completed' && c.conclusion !== 'success';
    const attempt =
      jobId !== undefined && isFailedJob && REQUIRED_CHECKS.includes(c.name)
        ? (ghJson([`repos/${repo()}/actions/jobs/${jobId}`]) as { run_attempt: number }).run_attempt
        : null;
    return { ...c, runAttempt: attempt, jobId: jobId === undefined ? null : Number(jobId) };
  });
}

function rerun(checks: readonly HeadCheck[], names: readonly string[]): void {
  const runIds = new Set<number>();
  for (const c of checks.filter((check) => names.includes(check.name) && check.jobId !== null)) {
    runIds.add((ghJson([`repos/${repo()}/actions/jobs/${c.jobId}`]) as { run_id: number }).run_id);
  }
  for (const id of runIds)
    gh(['api', '-X', 'POST', `repos/${repo()}/actions/runs/${id}/rerun-failed-jobs`]);
}

const nudgeMarker = (sha: string): string => `<!-- factory-gate:nudge:${sha} -->`;

function gateComments(pr: number): string[] {
  return ghLines<string>(
    `repos/${repo()}/issues/${pr}/comments?per_page=100`,
    '.[] | select(.user.login == "github-actions[bot]") | .body'
  );
}

/** The main commit that the PR's head is based on, or null when GitHub cannot say. */
function mergeBase(sha: string): string | null {
  try {
    const branch = encodeURIComponent(env('FACTORY_BASE_REF'));
    const base = ghJson([
      `repos/${repo()}/compare/${branch}...${sha}`,
      '--jq',
      '.merge_base_commit.sha | tojson',
    ]) as string | null;
    return typeof base === 'string' && /^[0-9a-f]{40}$/.test(base) ? base : null;
  } catch {
    note(`Could not read the merge base of ${sha}, so every merge round counts.`);
    return null;
  }
}

/** GitHub computes this on request, so null means not known yet. */
function mergeable(pr: number): boolean | null {
  // gh's --jq prints null as an empty line, which is not JSON.
  return ghJson([`repos/${repo()}/pulls/${pr}`, '--jq', '.mergeable | tojson']) as boolean | null;
}

function act(
  pr: PullSummary,
  action: GateAction,
  checks: readonly HeadCheck[],
  round: number,
  base: string | null,
  config: FactoryConfig
): void {
  // pr.labels comes from the list at the start of this run, and a dispatch can start a fix round since then.
  if ((action.kind === 'fix' || action.kind === 'handoff') && isBusy(fetchLabels(pr.number))) {
    note(`#${pr.number}: left alone, because a fix round or a hand-off started during this run.`);
    return;
  }
  switch (action.kind) {
    case 'none':
      return;
    case 'rerun':
      rerun(checks, action.checks);
      note(`#${pr.number}: reran ${action.checks.join(', ')} once.`);
      return;
    case 'nudge':
      postComment(pr.number, `@greptileai\n\n${nudgeMarker(pr.headSha)}`);
      note(`#${pr.number}: asked Greptile for a review.`);
      return;
    case 'fix':
      addLabels(pr.number, [LABEL.fix]);
      postComment(
        pr.number,
        action.conflict
          ? `A fix round that merges main is queued. ${action.reason}\n\n${mergeRoundMarker(base)}`
          : `Fix round ${round} of ${config.fixRounds} is queued. ${action.reason}`
      );
      note(`#${pr.number}: queued ${action.conflict ? 'a merge of main' : `fix round ${round}`}.`);
      return;
    case 'handoff':
      addLabels(pr.number, [LABEL.handoff]);
      postComment(
        pr.number,
        `@${config.maintainers[0]} I am handing this PR to you. ${action.reason}\n\nThe gate still applies: the PR merges only when Greptile scores its head commit 5/5 and the required checks pass.`
      );
      note(`#${pr.number}: handed off. ${action.reason}`);
      return;
  }
}

interface Evaluation {
  readonly actions: readonly GateAction['kind'][];
  readonly wakeAt: number | null;
}

function evaluateCommit(
  sha: string,
  pulls: readonly PullSummary[],
  config: FactoryConfig,
  enabled: boolean,
  mainFailing: readonly string[]
): Evaluation {
  const latest = gateRuns(sha).at(0);
  const agents = pulls.filter((pr) => isAgentPr(pr, repo(), config));
  if (agents.length === 0) {
    publishGate(sha, latest, commitGate(sha, []));
    return { actions: [], wakeAt: null };
  }

  const checks = headChecks(sha);
  const verdicts = agents.map((pr) => greptileVerdict(listReviews(pr.number), checks, sha));
  publishGate(sha, latest, commitGate(sha, verdicts));
  if (!enabled) return { actions: [], wakeAt: null };

  const firstSeen = latest === undefined ? Date.now() : Date.parse(latest.startedAt);
  const waitedMin = (Date.now() - firstSeen) / 60_000;
  const ci = ciState(checks, REQUIRED_CHECKS);
  const wakes: number[] = [];
  const actions = agents.map((pr, i) => {
    const greptile = verdicts[i] ?? 'none';
    const busy = isBusy(pr.labels);
    const comments = busy ? [] : gateComments(pr.number);
    const state = busy ? true : mergeable(pr.number);
    // A merge to main triggers no event on this PR, so read the state again soon.
    if (state === null) wakes.push(Date.now() + MERGEABLE_RETRY_MIN * 60_000);
    const mergeRounds = comments.filter(isMergeRound).length;
    const roundsUsed = labeledTimes(pr.number, LABEL.fixing).length - mergeRounds;
    const base = state === false ? mergeBase(sha) : null;
    const input = {
      agent: true,
      enabled,
      headSha: sha,
      labels: pr.labels,
      greptile,
      ci,
      waitedMin,
      nudged: comments.some((body) => body.includes(nudgeMarker(sha))),
      conflicted: state === null ? null : !state,
      fixRoundsUsed: roundsUsed,
      conflictRoundsUsed: countConflictRounds(comments, base),
      maxFixRounds: config.fixRounds,
      maxConflictRounds: config.conflictRounds,
      mainFailing,
    };
    const action = nextAction(input);
    act(pr, action, checks, roundsUsed + 1, base, config);
    const wakeMin = nextWakeMin(input, action);
    if (wakeMin !== null) wakes.push(firstSeen + wakeMin * 60_000);
    return action.kind;
  });
  return { actions, wakeAt: wakes.length === 0 ? null : Math.min(...wakes) };
}

const config = parseConfig(process.env, env('GITHUB_REPOSITORY_OWNER'));
const enabled = process.env.FACTORY_ENABLED === 'true';
let failures = 0;
let queuedFix = false;
const wakes: number[] = [];
let mainFailing: string[] = [];
try {
  mainFailing = enabled ? mainFailingChecks(REQUIRED_CHECKS) : [];
  if (mainFailing.length > 0)
    note(`Main fails ${mainFailing.join(', ')}, so PRs that fail only those wait.`);
} catch (error) {
  note(`Could not read main's CI: ${error instanceof Error ? error.message : String(error)}`);
}
for (const [sha, pulls] of groupByHead(listPulls())) {
  try {
    const { actions, wakeAt } = evaluateCommit(sha, pulls, config, enabled, mainFailing);
    if (actions.includes('fix')) queuedFix = true;
    if (wakeAt !== null) wakes.push(wakeAt);
  } catch (error) {
    failures++;
    const prs = pulls.map((pr) => `#${pr.number}`).join(', ');
    process.stderr.write(
      `${prs}: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`
    );
  }
}
if (queuedFix) gh(['workflow', 'run', DISPATCH_WORKFLOW]);
try {
  scheduleWake(GATE_WORKFLOW, wakes.length === 0 ? null : Math.min(...wakes));
} catch (error) {
  failures++;
  process.stderr.write(`Wake: ${error instanceof Error ? error.message : String(error)}\n`);
}
if (failures > 0) process.exit(1);
