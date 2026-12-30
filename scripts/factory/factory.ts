/**
 * The factory's queue and worker bookkeeping, run from the factory workflows.
 * Runs on Node's type stripping with no install step, so it imports the core
 * module by its .ts name and talks to GitHub only through the gh and git CLIs.
 *
 * Usage:
 *   node scripts/factory/factory.ts dispatch
 *   node scripts/factory/factory.ts brief <issue>      (FACTORY_PR set: a fix round)
 *   node scripts/factory/factory.ts publish <issue>    (FACTORY_PR set: a fix round)
 *   node scripts/factory/factory.ts session <execution-file>
 *   node scripts/factory/factory.ts limit <execution-file>
 */

import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  COUNTED_PATHS,
  LABEL,
  MAX_ADDED_LINES,
  RESTARTED,
  addedLines,
  buildBrief,
  hasMaintainerReplyAfter,
  isAwaitingReply,
  choosePrTitle,
  composePrBody,
  formatSession,
  hitUsageLimit,
  summarizeSession,
  isEligibleForWork,
  isStaleRunning,
  freeWorkerSlots,
  heldTargets,
  holdReason,
  isHeld,
  isLive,
  hasUnnamedRun,
  settleUnnamedRuns,
  unnamedRunReleases,
  isTrustedAuthor,
  isWaitOver,
  normalizeLogin,
  parseConfig,
  parseResult,
  openDependencies,
  pickNext,
  withJustQueued,
  planFinish,
  settlePrOpen,
  RUNNER_NOTICE,
  resumeLabel,
  runnerNoticeDue,
  shouldAutoQueue,
  startOfUtcDay,
  takeoverReason,
  ticketStop,
  ticketWorkers,
  hasDeployMarker,
  protectedPaths,
  type AgentResult,
  type FactoryConfig,
  type IssueDetail,
  type IssueSummary,
  type LabelPlan,
  type Outcome,
  type WorkerRun,
} from './queue.core.ts';
import {
  ACTIONS_APP_ID,
  GATE_CHECK,
  REQUIRED_CHECKS,
  buildFixBrief,
  greptileSummary,
  isAgentPr,
  jobLogArgs,
  parseFactoryBranch,
  reviewFindings,
  tailOfLog,
  type FailedJob,
  type ReviewComment,
} from './gate.core.ts';
import {
  MAX_TRIAGE_ATTEMPTS,
  TRIAGE_STOPPED_MARKER,
  approvedBy,
  awaitsApproval,
  duplicateOf,
  hasReporterReplyAfter,
  lastQuestionAt,
  maintainerIsEngaged,
  postedOutcome,
  shouldTriage,
  type Reaction,
} from './intake.core.ts';
import { REPORT_WORKFLOW, reportDue } from './report.core.ts';
import { DISPATCH_WORKFLOW, dispatchWakeAt } from './wake.core.ts';
import {
  addLabels,
  behindBy,
  closeIssue,
  env,
  fetchDetail,
  fetchLabels,
  fetchPull,
  countRounds,
  createPull,
  gh,
  ghJson,
  ghLines,
  git,
  labeledTimes,
  lastReportAt,
  listComments,
  listIssues,
  listPulls,
  mainFailingChecks,
  note,
  parseJson,
  postComment,
  readIfExists,
  removeLabel,
  repo,
  runUrl,
  scheduleWake,
  swapLabel,
  type PullDetail,
  type PullState,
} from './github.ts';

const WORKER_WORKFLOW = 'factory-worker.yml';
const INTAKE_WORKFLOW = 'factory-intake.yml';
// A run's Actions cache scope is its ref. On this ref, nothing the agent job
// writes reaches the caches that main and CI restore.
const RUNNER_REF = 'factory/runner';
const MAX_FAILED_JOBS = 4;

function runsOf(workflow: string, dailyCap: number): WorkerRun[] {
  const limit = String(Math.max(50, dailyCap + 5));
  const args = [
    'run',
    'list',
    '--workflow',
    workflow,
    '--limit',
    limit,
    '--json',
    'status,createdAt,displayTitle',
  ];
  return parseJson(gh(args), 'gh run list') as WorkerRun[];
}

const workerRuns = (config: FactoryConfig): WorkerRun[] =>
  settleUnnamedRuns(
    runsOf(WORKER_WORKFLOW, Math.max(config.dailyCap, config.maxWorkers)),
    new Date()
  );

const runsSince = (runs: readonly WorkerRun[], start: Date): number =>
  runs.filter((r) => Date.parse(r.createdAt) >= start.getTime()).length;

const hasActiveRun = (runs: readonly WorkerRun[]): boolean => runs.some(isLive);

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * GitHub keeps one pending run in a concurrency group and drops the rest, so a
 * dispatch must not depend on the event that started it. It reads the state of
 * every open issue instead.
 */
function reconcile(config: FactoryConfig): IssueSummary[] {
  const queued: IssueSummary[] = [];
  for (const issue of listIssues(config)) {
    if (shouldAutoQueue(issue, config)) {
      addLabels(issue.number, [LABEL.queued]);
      queued.push(issue);
      note(`Queued #${issue.number}.`);
      continue;
    }
    if (awaitsApproval(issue)) {
      const approver = approvedBy(listReactions(issue.number), config);
      if (approver !== null) {
        swapLabel(issue.number, LABEL.proposed, LABEL.queued);
        queued.push(issue);
        note(`Queued #${issue.number}: ${approver} approved it.`);
      }
      continue;
    }
    if (issue.labels.includes(LABEL.asked)) {
      const comments = listComments(issue.number);
      const askedAt =
        lastQuestionAt(comments, config) ??
        labeledTimes(issue.number, LABEL.asked).at(-1) ??
        issue.createdAt;
      if (hasReporterReplyAfter(comments, askedAt, issue.author, config)) {
        removeLabel(issue.number, LABEL.asked);
        note(`#${issue.number} has a reply, so it goes back to triage.`);
      }
      continue;
    }
    if (!isAwaitingReply(issue, config)) continue;
    const stoppedAt = [LABEL.blocked, LABEL.failed]
      .filter((l) => issue.labels.includes(l))
      .map((l) => labeledTimes(issue.number, l).at(-1) ?? issue.createdAt)
      .sort()
      .at(-1);
    if (stoppedAt === undefined) continue;
    if (hasMaintainerReplyAfter(listComments(issue.number, stoppedAt), stoppedAt, config)) {
      addLabels(issue.number, [LABEL.queued]);
      removeLabel(issue.number, LABEL.blocked);
      removeLabel(issue.number, LABEL.failed);
      queued.push(issue);
      note(`Queued #${issue.number} again after a reply.`);
    }
  }
  return queued;
}

/** Adds before it removes: a task left with no factory label queues again. */
function applyPlan(issue: number, plan: LabelPlan): void {
  addLabels(issue, plan.add);
  for (const label of plan.remove) removeLabel(issue, label);
  if (plan.comment !== null) postComment(issue, plan.comment);
}

const agentPulls = (state: 'open' | 'closed'): PullState[] =>
  listPulls(state).filter((pr) => isAgentPr(pr, repo()));

function settleClosedPulls(config: FactoryConfig): void {
  const tasks = [
    ...listIssues(config, LABEL.prOpen),
    ...listIssues(config, LABEL.prOpen, 'closed'),
    ...listIssues(config, LABEL.failed),
  ].filter((t) => !t.isPullRequest);
  if (tasks.length === 0) return;
  const needsPulls = tasks.some((t) => t.state === 'open');
  const open = new Set(
    needsPulls ? agentPulls('open').map((pr) => parseFactoryBranch(pr.headRef)) : []
  );
  const closed = needsPulls ? agentPulls('closed') : [];
  for (const task of tasks) {
    const latest = closed.find((pr) => parseFactoryBranch(pr.headRef) === task.number) ?? null;
    const plan = settlePrOpen(task, open.has(task.number), latest);
    if (plan === null) continue;
    applyPlan(task.number, plan);
    note(
      `#${task.number}: added ${plan.add.join(', ') || 'none'}, removed ${plan.remove.join(', ')}.`
    );
  }
}

/** A run that GitHub cancels before it starts leaves its task marked running, so the task goes back in the queue. */
function requeueAbandoned(
  held: ReadonlySet<number> | 'all',
  now: Date,
  config: FactoryConfig
): void {
  const stale = [
    { label: LABEL.running, requeue: LABEL.queued },
    { label: LABEL.fixing, requeue: LABEL.fix },
  ];
  for (const { label, requeue } of stale) {
    for (const item of listIssues(config, label)) {
      const labeledAt = labeledTimes(item.number, label).at(-1) ?? item.createdAt;
      if (isStaleRunning(labeledAt, now, isHeld(item.number, held), config)) {
        swapLabel(item.number, label, requeue);
        note(`Queued #${item.number} again: it was marked ${label}, and no worker run was live.`);
      }
    }
  }
}

function startWorker(issue: number, fix?: PullDetail): void {
  const args = ['workflow', 'run', WORKER_WORKFLOW, '--ref', RUNNER_REF, '-f', `issue=${issue}`];
  if (fix !== undefined) args.push('-f', `pr=${fix.number}`, '-f', `branch=${fix.headRef}`);
  gh(args);
}

/** The next dispatch must see the new run as live, or it can start more runs than its slots. */
async function awaitWorkerListed(target: number, config: FactoryConfig): Promise<void> {
  for (let attempt = 0; attempt < 12; attempt++) {
    await sleep(5_000);
    const held = heldTargets(workerRuns(config), new Date(), config);
    if (held !== 'all' && held.has(target)) return;
  }
  note(`The worker run for #${target} did not show in the run list within 60 s.`);
}

async function awaitRunListed(workflow: string, dailyCap: number): Promise<void> {
  for (let attempt = 0; attempt < 12; attempt++) {
    await sleep(5_000);
    if (hasActiveRun(runsOf(workflow, dailyCap))) return;
  }
  note(`The new ${workflow} run did not show in the run list within 60 s.`);
}

function listReactions(issue: number): Reaction[] {
  return ghLines<Reaction>(
    `repos/${repo()}/issues/${issue}/reactions?per_page=100`,
    '.[] | {user: (.user.login // ""), content}'
  );
}

/** A duplicate needs no intake run, so it closes even while a run is live or at the cap. */
function closeDuplicates(
  open: readonly IssueSummary[],
  now: Date,
  config: FactoryConfig
): Set<number> {
  const closed = new Set<number>();
  for (const issue of open.filter((i) => shouldTriage(i, now, config))) {
    const first = duplicateOf(issue, open);
    if (first === null) continue;
    postComment(
      issue.number,
      `PostHog filed the same error in #${first}, so I close this issue as its duplicate.`
    );
    closeIssue(issue.number, 'duplicate');
    closed.add(issue.number);
    note(`Closed #${issue.number} as a duplicate of #${first}.`);
  }
  return closed;
}

/**
 * Intake runs beside the worker, in its own workflow and concurrency group, so
 * a live worker run does not hold up triage.
 */
async function dispatchIntake(now: Date, config: FactoryConfig): Promise<void> {
  const runs = runsOf(INTAKE_WORKFLOW, config.intakeDailyCap);
  const active = hasActiveRun(runs);
  for (const item of listIssues(config, LABEL.triaging)) {
    const labeledAt = labeledTimes(item.number, LABEL.triaging).at(-1) ?? item.createdAt;
    if (isStaleRunning(labeledAt, now, active, config)) {
      const posted = postedOutcome(listComments(item.number, labeledAt), labeledAt, config);
      if (posted === LABEL.noise) closeIssue(item.number, 'not_planned');
      if (posted !== null) addLabels(item.number, [posted]);
      removeLabel(item.number, LABEL.triaging);
      note(
        `#${item.number} was marked ${LABEL.triaging}, and no intake run was live.${posted === null ? '' : ` Its message is posted, so it gets ${posted}.`}`
      );
    }
  }
  const open = listIssues(config);
  const closed = closeDuplicates(open, now, config);
  if (active) return;
  if (runsSince(runs, startOfUtcDay(now)) >= config.intakeDailyCap) {
    note(`The daily cap of ${config.intakeDailyCap} intake runs is reached.`);
    return;
  }

  const specFor = new Set(open.flatMap((i) => (i.intakeSource === null ? [] : [i.intakeSource])));
  const candidates = open
    .filter((i) => !closed.has(i.number) && shouldTriage(i, now, config))
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  for (const issue of candidates) {
    if (specFor.has(issue.number)) {
      addLabels(issue.number, [LABEL.triaged]);
      note(`#${issue.number} already has an open intake task.`);
      continue;
    }
    if (maintainerIsEngaged(listComments(issue.number), config)) continue;
    if (countRounds(issue.number, LABEL.triaging) >= MAX_TRIAGE_ATTEMPTS) {
      addLabels(issue.number, [LABEL.triaged]);
      postComment(
        issue.number,
        `@${config.maintainers[0]} Triage stopped ${MAX_TRIAGE_ATTEMPTS} times without a result, so I did not write a task for this report.\n\n${TRIAGE_STOPPED_MARKER}`
      );
      continue;
    }
    addLabels(issue.number, [LABEL.triaging]);
    try {
      gh(['workflow', 'run', INTAKE_WORKFLOW, '-f', `issue=${issue.number}`]);
    } catch (error) {
      removeLabel(issue.number, LABEL.triaging);
      throw error;
    }
    note(`Started triage on #${issue.number}.`);
    await awaitRunListed(INTAKE_WORKFLOW, config.intakeDailyCap);
    return;
  }
}

/** Puts each item whose wait is over back in its queue. The factory pauses while another one waits. */
async function resumeWaiting(
  config: FactoryConfig
): Promise<{ paused: boolean; queued: IssueSummary[] }> {
  const waiting = listIssues(config, LABEL.waiting);
  const over = waiting.filter((item) =>
    isWaitOver(labeledTimes(item.number, LABEL.waiting).at(-1) ?? item.createdAt, new Date())
  );
  for (const item of over) {
    const label = resumeLabel(item, config);
    if (label === null) removeLabel(item.number, LABEL.waiting);
    else swapLabel(item.number, LABEL.waiting, label);
    note(`#${item.number} waited long enough, so it starts again.`);
  }
  // This run's own label changes start no dispatch, and the label list can lag.
  if (over.length > 0) await sleep(5_000);
  return {
    paused: over.length < waiting.length,
    queued: over.filter((item) => resumeLabel(item, config) === LABEL.queued),
  };
}

/** A queued fix round goes before new work: it finishes a PR that is already open. */
function startFixRound(config: FactoryConfig, taken: ReadonlySet<number>): number | null {
  const queued = listIssues(config, LABEL.fix)
    .filter((i) => i.isPullRequest && !taken.has(i.number))
    .sort((a, b) => a.number - b.number);
  for (const item of queued) {
    const pr = fetchPull(item.number);
    const issue = parseFactoryBranch(pr.headRef);
    if (issue !== null && taken.has(issue)) continue;
    if (pr.state !== 'open' || issue === null || !isAgentPr(pr, repo())) {
      removeLabel(pr.number, LABEL.fix);
      note(`#${pr.number} is not an open agent PR, so its fix round is dropped.`);
      continue;
    }
    let task: IssueDetail;
    try {
      task = fetchDetail(issue, config);
    } catch (error) {
      process.exitCode = 1;
      note(
        `PR #${pr.number} waits, because its task #${issue} could not be read: ${error instanceof Error ? error.message : String(error)}`
      );
      continue;
    }
    // The round of a closed task ends in a hand-off. A wait would tell nobody.
    const held = task.state === 'open' ? holdReason(task) : null;
    if (held !== null) {
      note(`PR #${pr.number} waits, because its task #${issue} ${held}.`);
      continue;
    }
    // A label that is still there gives no new event, and countRounds reads the events.
    if (item.labels.includes(LABEL.fixing)) removeLabel(item.number, LABEL.fixing);
    swapLabel(pr.number, LABEL.fix, LABEL.fixing);
    try {
      startWorker(issue, pr);
    } catch (error) {
      swapLabel(pr.number, LABEL.fixing, LABEL.fix);
      throw error;
    }
    note(`Started a fix round on PR #${pr.number}.`);
    return pr.number;
  }
  return null;
}

async function dispatch(config: FactoryConfig): Promise<void> {
  try {
    await dispatchWork(config);
  } finally {
    try {
      scheduleWake(DISPATCH_WORKFLOW, dispatchWake(config));
    } catch (error) {
      process.exitCode = 1;
      note(`Wake: ${error instanceof Error ? error.message : String(error)}`);
    }
    try {
      startReportIfDue();
    } catch (error) {
      process.exitCode = 1;
      note(`Report: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

/** The report has a Monday cron, and GitHub starts few cron runs, so the dispatcher starts it too. */
function startReportIfDue(): void {
  if (!reportDue(lastReportAt(), new Date())) return;
  if (hasActiveRun(runsOf(REPORT_WORKFLOW, 0))) return;
  gh(['workflow', 'run', REPORT_WORKFLOW]);
  note('The weekly report is due, so the report workflow starts.');
}

function dispatchWake(config: FactoryConfig): number | null {
  const now = new Date();
  const issues = listIssues(config);
  const held = [LABEL.running, LABEL.fixing, LABEL.triaging];
  const heldSince = new Map(
    issues.flatMap((issue): [number, string][] => {
      const label = held.find((l) => issue.labels.includes(l));
      if (label === undefined) return [];
      return [[issue.number, labeledTimes(issue.number, label).at(-1) ?? issue.createdAt]];
    })
  );
  const today = startOfUtcDay(now);
  const runs = workerRuns(config);
  const hasTicket = issues.some((i) => !i.isPullRequest && i.labels.includes(LABEL.queued));
  return dispatchWakeAt(
    {
      now,
      issues,
      heldSince,
      waitingSince: issues
        .filter((issue) => issue.labels.includes(LABEL.waiting))
        .map((issue) => labeledTimes(issue.number, LABEL.waiting).at(-1) ?? issue.createdAt),
      unnamedRunReleases: unnamedRunReleases(runs, now, config),
      oldPullStops: hasTicket && oldPullStop(ticketWorkers(runs, [], now), config) !== null,
      workerCapReached: runsSince(runs, today) >= config.dailyCap,
      intakeCapReached:
        runsSince(runsOf(INTAKE_WORKFLOW, config.intakeDailyCap), today) >= config.intakeDailyCap,
    },
    config
  );
}

function queuedTasks(config: FactoryConfig, justQueued: readonly IssueSummary[]): IssueSummary[] {
  const open = listIssues(config);
  const queued = withJustQueued(
    open.filter((i) => i.labels.includes(LABEL.queued)),
    justQueued
  );
  return queued.filter((task) => {
    const waitsFor = openDependencies(task, open);
    if (waitsFor.length > 0) {
      note(`#${task.number} waits for ${waitsFor.map((n) => `#${n}`).join(', ')} to close.`);
    }
    return waitsFor.length === 0;
  });
}

/** Reads the PRs again for each ticket, because the wait for a grace period can take minutes. */
function oldPullStop(building: number, config: FactoryConfig): string | null {
  const open = listIssues(config);
  const pulls = agentPulls('open').map((pr) => ({
    ...pr,
    task: open.find((i) => i.number === parseFactoryBranch(pr.headRef)) ?? null,
  }));
  const stop = (mainFails: boolean): string | null =>
    ticketStop(pulls, building, mainFails, new Date(), config);
  return stop(false) === null ? null : stop(mainIsRed());
}

function mainIsRed(): boolean {
  try {
    return mainFailingChecks(REQUIRED_CHECKS).length > 0;
  } catch (error) {
    note(`Could not read main's CI: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
}

async function dispatchWork(config: FactoryConfig): Promise<void> {
  try {
    settleClosedPulls(config);
  } catch (error) {
    process.exitCode = 1;
    note(`Settle: ${error instanceof Error ? error.message : String(error)}`);
  }
  const { paused, queued } = await resumeWaiting(config);
  const justQueued = [...reconcile(config), ...queued];

  const now = new Date();
  try {
    if (!paused) await dispatchIntake(now, config);
  } catch (error) {
    process.exitCode = 1;
    note(`Intake: ${error instanceof Error ? error.message : String(error)}`);
  }
  const runs = workerRuns(config);
  const held = heldTargets(runs, new Date(), config);
  if (!hasUnnamedRun(runs)) requeueAbandoned(held, now, config);
  if (held === 'all') {
    note('A live worker run does not say which task it works on, so nothing new starts.');
    return;
  }

  if (paused) {
    note(`A task has ${LABEL.waiting}, so nothing new starts until its wait is over.`);
    return;
  }

  let slots = freeWorkerSlots(runs, now, config);
  if (slots === 0) {
    note(
      runsSince(runs, startOfUtcDay(now)) >= config.dailyCap
        ? `The daily cap of ${config.dailyCap} worker runs is reached. The queue waits for the next UTC day.`
        : `${runs.filter(isLive).length} worker runs are live, the most at one time, so nothing new starts.`
    );
    return;
  }

  const taken = new Set(held);
  while (slots > 0) {
    const pr = startFixRound(config, taken);
    if (pr === null) break;
    taken.add(pr);
    slots--;
    await awaitWorkerListed(pr, config);
  }

  let waited = false;
  const started: number[] = [];
  let latest = runs;
  while (slots > 0) {
    const pick = pickNext(
      // After the wait the label list is current, and an old copy could undo a pause.
      queuedTasks(config, waited ? [] : justQueued).filter((task) => !taken.has(task.number)),
      new Date(),
      config
    );
    const stop =
      pick.next === null && pick.waitMs === null
        ? null
        : oldPullStop(ticketWorkers(latest, started, now), config);
    if (stop !== null) {
      note(stop);
      return;
    }
    if (pick.next === null && pick.waitMs !== null && !waited) {
      note(`The next task leaves its grace period in ${Math.ceil(pick.waitMs / 1000)} s. Waiting.`);
      await sleep(pick.waitMs + 5_000);
      waited = true;
      const fresh = workerRuns(config);
      if (heldTargets(fresh, new Date(), config) === 'all') return;
      slots = Math.min(slots, freeWorkerSlots(fresh, new Date(), config));
      latest = fresh;
      continue;
    }
    if (pick.next === null) {
      if (started.length === 0) note('No task is ready.');
      return;
    }

    const issue = pick.next.number;
    swapLabel(issue, LABEL.queued, LABEL.running);
    try {
      startWorker(issue);
    } catch (error) {
      swapLabel(issue, LABEL.running, LABEL.queued);
      throw error;
    }
    note(`Started the worker on #${issue}.`);
    taken.add(issue);
    slots--;
    started.push(issue);
    await awaitWorkerListed(issue, config);
  }
}

const fixPr = (): number => Number(process.env.FACTORY_PR ?? '0');

function fixTarget(issue: number, pr: number): PullDetail {
  const target = fetchPull(pr);
  if (
    target.state !== 'open' ||
    !isAgentPr(target, repo()) ||
    target.headRef !== env('FACTORY_BRANCH') ||
    parseFactoryBranch(target.headRef) !== issue
  ) {
    throw new Error(`PR #${pr} is not an open agent PR for #${issue} on ${env('FACTORY_BRANCH')}.`);
  }
  return target;
}

function failedJobs(sha: string): FailedJob[] {
  const failed = ghLines<{ name: string; detailsUrl: string | null }>(
    `repos/${repo()}/commits/${sha}/check-runs?filter=latest&per_page=100`,
    `.check_runs[] | select(.app.id == ${ACTIONS_APP_ID} and (.conclusion == "failure" or .conclusion == "timed_out")) | {name, detailsUrl: .details_url}`
  )
    .filter((c) => c.name !== GATE_CHECK)
    // A job that only collects other jobs' results says less than the job that failed.
    .sort((a, b) => Number(a.name.endsWith('Complete')) - Number(b.name.endsWith('Complete')))
    .slice(0, MAX_FAILED_JOBS);
  return failed.map((c) => {
    const jobId = /\/job\/(\d+)/.exec(c.detailsUrl ?? '')?.[1];
    if (jobId === undefined) return { name: c.name, logTail: '(no log)' };
    try {
      return {
        name: c.name,
        logTail: tailOfLog(gh(jobLogArgs(repo(), jobId))),
      };
    } catch {
      return { name: c.name, logTail: '(the log could not be read)' };
    }
  });
}

/**
 * Only Greptile's own review of the head commit, and text from maintainers. A
 * comment from anyone else on a public PR must not steer the worker.
 */
/** GitHub computes this on request, so a first read can be null. */
async function mergesCleanly(pr: number): Promise<boolean> {
  for (let attempt = 0; attempt < 10; attempt++) {
    const { mergeable } = fetchPull(pr);
    if (mergeable !== null) return mergeable;
    await sleep(3_000);
  }
  throw new Error(`GitHub did not say within 30 s whether PR #${pr} merges with main.`);
}

async function writeFixBrief(
  issue: number,
  pr: number,
  dir: string,
  config: FactoryConfig
): Promise<void> {
  const detail = fetchDetail(issue, config);
  if (detail.state !== 'open' || !isTrustedAuthor(detail.author, config)) {
    throw new Error(`#${issue} is not an open issue by a trusted author.`);
  }
  const held = holdReason(detail);
  if (held !== null) throw new Error(`#${issue} ${held}.`);
  const target = fixTarget(issue, pr);
  if (!target.labels.includes(LABEL.fixing)) {
    throw new Error(`PR #${pr} does not carry the ${LABEL.fixing} label.`);
  }

  const mainSha = git(['rev-parse', 'HEAD']).trim();
  // A rerun builds the old merge with main, so only a merge brings in main's fix for a check.
  const merge = !(await mergesCleanly(pr))
    ? 'conflict'
    : behindBy(mainSha, target.headSha) > 0
      ? 'clean'
      : 'none';

  const conversation = listComments(pr);
  const inline = ghLines<ReviewComment>(
    `repos/${repo()}/pulls/${pr}/comments?per_page=100`,
    '.[] | {author: .user.login, originalCommitId: .original_commit_id, inReplyTo: (.in_reply_to_id // null), path, line: (.line // .original_line), body}'
  );
  const isMaintainer = (login: string): boolean =>
    config.maintainers.includes(normalizeLogin(login));
  const maintainerComments = [
    ...conversation.filter((c) => isMaintainer(c.author)),
    ...inline
      .filter((c) => isMaintainer(c.author))
      .map((c) => ({
        author: `${c.author} on ${c.path}${c.line === null ? '' : `:${c.line}`}`,
        body: c.body,
      })),
  ];

  writeFileSync(
    join(dir, 'brief.md'),
    buildFixBrief({
      pr,
      round: countRounds(pr, LABEL.fixing),
      maxRounds: config.fixRounds,
      mainSha,
      headSha: target.headSha,
      greptileSummary: greptileSummary(conversation, target.headSha),
      findings: reviewFindings(inline, target.headSha),
      failedJobs: failedJobs(target.headSha),
      maintainerComments,
      taskBrief: buildBrief(detail, config),
      merge,
      mainFailing: mainFailingChecks(REQUIRED_CHECKS),
    })
  );
  // The work job merges main before the agent starts, so the merge never runs PR code.
  if (merge !== 'none' && process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, 'merge_main=true\n');
  }
  note(`Wrote the fix brief for PR #${pr}.`);
}

async function brief(issue: number, dir: string, config: FactoryConfig): Promise<void> {
  // A result.json that is already here would decide the run without the agent.
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  if (fixPr() > 0) {
    await writeFixBrief(issue, fixPr(), dir, config);
    return;
  }
  const detail = fetchDetail(issue, config);
  if (!isEligibleForWork(detail, config)) {
    const held = holdReason(detail);
    const reason =
      held === null
        ? `it needs an open issue by a trusted author, with the ${LABEL.running} label`
        : `it ${held}`;
    throw new Error(`#${issue} is not eligible: ${reason}.`);
  }
  writeFileSync(join(dir, 'brief.md'), buildBrief(detail, config));
  note(`Wrote the brief for #${issue}.`);
}

function fetchWork(dir: string, branch: string): string | null {
  const bundle = join(dir, 'work.bundle');
  if (!existsSync(bundle)) return null;
  git(['fetch', '--quiet', bundle, `refs/heads/${branch}:refs/heads/${branch}`]);
  return branch;
}

/**
 * After a merge of main, `start..branch` also holds main's own commits, so the
 * files compare with the merged main and the log leaves main's commits out.
 */
function refusal(start: string, branch: string, mergedMain: string | null = null): string | null {
  // Without --no-renames a rename lists only its new path, and without -z git
  // quotes unusual paths, so a protected path could pass the prefix check.
  const changed = git(['diff', '--name-only', '--no-renames', '-z', mergedMain ?? start, branch])
    .split('\0')
    .filter(Boolean);
  const blocked = protectedPaths(changed);
  if (blocked.length > 0) {
    const list = blocked.map((p) => `\`${p}\``).join(', ');
    return `The change edits ${list}. The factory does not publish changes to CI, review, deploy, or agent settings, so a person must make that part.`;
  }
  const own = mergedMain === null ? [] : [`^${mergedMain}`];
  if (hasDeployMarker(git(['log', '--format=%B', `${start}..${branch}`, ...own]))) {
    return 'A commit message contains `[preview]` or `[deploy]`. The factory does not publish work that starts a Vercel build.';
  }
  return null;
}

/** Auto-merge is safe only while the ruleset makes the gate decide the merge. */
function gateIsRequired(base: string): boolean {
  const rules = ghJson([`repos/${repo()}/rules/branches/${encodeURIComponent(base)}`]) as {
    type: string;
    parameters?: { required_status_checks?: { context: string; integration_id?: number }[] };
  }[];
  return rules.some(
    (r) =>
      r.type === 'required_status_checks' &&
      (r.parameters?.required_status_checks ?? []).some(
        (c) => c.context === GATE_CHECK && c.integration_id === ACTIONS_APP_ID
      )
  );
}

const AUTO_MERGE_ATTEMPTS = 6;

/**
 * GitHub refuses auto-merge in the short time before a new PR's required
 * checks register, so the request repeats, as in release.yml.
 */
async function enableAutoMerge(
  pr: number,
  nodeId: string,
  base: string,
  mention: string
): Promise<void> {
  if (!gateIsRequired(base)) {
    note(`Auto-merge stays off on #${pr}: ${base} does not require the ${GATE_CHECK} check.`);
    return;
  }
  for (let attempt = 1; attempt <= AUTO_MERGE_ATTEMPTS; attempt++) {
    try {
      gh([
        'api',
        'graphql',
        '-f',
        'query=mutation($id: ID!) { enablePullRequestAutoMerge(input: {pullRequestId: $id, mergeMethod: SQUASH}) { clientMutationId } }',
        '-f',
        `id=${nodeId}`,
      ]);
      note(`Turned on auto-merge for #${pr} on attempt ${attempt}.`);
      return;
    } catch {
      if (attempt < AUTO_MERGE_ATTEMPTS) await sleep(10_000);
    }
  }
  postComment(
    pr,
    `@${mention} I could not turn on auto-merge for this PR. Turn it on, or merge the PR when the ${GATE_CHECK} check and the required checks pass.`
  );
}

const PUSH_ATTEMPTS = 3;

/**
 * GitHub can answer a push with an error, such as HTTP 408, and take the same push seconds later.
 * Returns the reason when `stop` gives one before a push.
 */
async function pushBranch(
  branch: string,
  stop: () => string | null = () => null
): Promise<string | null> {
  for (let attempt = 1; ; attempt++) {
    const reason = stop();
    if (reason !== null) return reason;
    try {
      git(['push', '--quiet', 'origin', `refs/heads/${branch}:refs/heads/${branch}`]);
      return null;
    } catch (error) {
      if (attempt === PUSH_ATTEMPTS) throw error;
      note(`Push ${attempt} of ${PUSH_ATTEMPTS} failed, so the factory tries again.`);
      await sleep(attempt * 10_000);
    }
  }
}

const keepBranch = (branch: string): Promise<string> =>
  pushBranch(branch).then(
    () =>
      `The work is on the branch [\`${branch}\`](${env('GITHUB_SERVER_URL')}/${repo()}/tree/${branch}).`,
    () => `The push of the branch failed. ${KEPT}`
  );

async function openPullRequest(
  issue: IssueDetail,
  dir: string,
  result: AgentResult & { status: 'ready' },
  config: FactoryConfig
): Promise<Outcome> {
  const branch = env('FACTORY_BRANCH');
  const start = env('FACTORY_START_SHA');
  if (fetchWork(dir, branch) === null) {
    return {
      status: 'failed',
      reason: 'The worker reported the task ready, but it made no commits.',
    };
  }
  const refused = refusal(start, branch);
  if (refused !== null) return { status: 'failed', reason: refused };

  const held = holdReason(issue);
  if (held !== null) {
    const place = await keepBranch(branch);
    return {
      status: 'failed',
      reason: `The work is ready, but I opened no PR, because this issue ${held}. ${place}`,
    };
  }

  const added = addedLines(git(['diff', '--shortstat', start, branch, '--', ...COUNTED_PATHS]));
  if (added >= MAX_ADDED_LINES) {
    const place = await keepBranch(branch);
    const text = readIfExists(join(dir, 'pr-body.md'))?.trim();
    return {
      status: 'failed',
      reason: `The change adds ${added} lines, and a PR of the factory must add fewer than ${MAX_ADDED_LINES}. Tests count, and deleted lines and generated files do not. ${place} In a reply, say which part I must do first.${text ? `\n\n${text}` : ''}`,
    };
  }
  await pushBranch(branch);
  const base = env('FACTORY_BASE_REF');
  const pr = createPull({
    title: choosePrTitle(issue.title, result.title),
    head: branch,
    base,
    body: composePrBody(
      readIfExists(join(dir, 'pr-body.md')),
      issue.number,
      runUrl(),
      issue.intakeSource
    ),
  });
  // The PR exists now. A failed outcome would let a reply queue the task again
  // and open a second PR.
  try {
    await enableAutoMerge(pr.number, pr.node_id, base, config.maintainers[0] ?? '');
  } catch (error) {
    note(
      `Could not set up auto-merge for #${pr.number}: ${error instanceof Error ? error.message : String(error)}`
    );
  }
  return { status: 'pr_opened', pr: pr.number };
}

type FixOutcome =
  | { readonly status: 'pushed'; readonly sha: string }
  | { readonly status: 'handoff'; readonly reason: string };

const noResult = (what: string, takenOver: string | null = null): string =>
  `${what} ended with status \`${process.env.WORK_RESULT ?? 'unknown'}\` and wrote no valid result${takenOver === null ? '' : `, and ${takenOver}`}.`;

/** GitHub also cancels a job at its time limit, so a run that ended there does not start again either. */
const mayRestart = (labels: readonly string[]): boolean =>
  process.env.WORK_RESULT !== 'cancelled' && !labels.includes(RESTARTED);

/** One request sets both labels, so no item goes back to its queue without the mark that stops the next one. */
function startAgain(item: number, reason: string, from: string, to: string): void {
  addLabels(item, [to, RESTARTED]);
  removeLabel(item, from);
  postComment(
    item,
    `${reason} I start again by myself. If this happens again, I stop and ask you.\n\nRun log: ${runUrl()}`
  );
  note(`#${item} starts again: ${reason}`);
}

const KEPT = 'For 7 days, the commits are in the `factory-work` artifact of the run.';

/** A person takes a PR over with `factory:handoff`, or by removing `factory:fixing`. */
const isTakenOver = (task: IssueDetail, onPull: readonly string[]): boolean =>
  takeoverReason(task, onPull) !== null;

async function pushFix(
  task: IssueDetail,
  target: PullDetail,
  dir: string,
  result: AgentResult | null,
  config: FactoryConfig
): Promise<FixOutcome> {
  if (result === null) {
    const takenOver = takeoverReason(task, target.labels);
    return { status: 'handoff', reason: noResult('The fix round', takenOver) };
  }
  if (result.status === 'blocked') {
    return { status: 'handoff', reason: `The fix round needs an answer. ${result.question}` };
  }
  if (result.status === 'failed') {
    return { status: 'handoff', reason: `The fix round stopped. ${result.reason}` };
  }

  const branch = env('FACTORY_BRANCH');
  const start = env('FACTORY_START_SHA');
  // The bundle needs the PR's head commit, and the push must not replace work
  // that arrived during the round.
  git(['fetch', '--quiet', 'origin', `refs/heads/${branch}`]);
  if (git(['rev-parse', 'FETCH_HEAD']).trim() !== start) {
    return { status: 'handoff', reason: 'The branch moved during the fix round.' };
  }
  if (fetchWork(dir, branch) === null) {
    return { status: 'handoff', reason: 'The fix round made no commits.' };
  }
  const mergedMain = process.env.FACTORY_MERGED_MAIN === 'true' ? env('FACTORY_BASE_SHA') : null;
  const refused = refusal(start, branch, mergedMain);
  if (refused !== null) return { status: 'handoff', reason: refused };
  const takenOver = await pushBranch(branch, () =>
    takeoverReason(fetchDetail(task.number, config), fetchLabels(target.number))
  );
  if (takenOver !== null) {
    return {
      status: 'handoff',
      reason: `The fix is ready, but I did not push it, because ${takenOver}. ${KEPT}`,
    };
  }
  return { status: 'pushed', sha: git(['rev-parse', branch]).trim() };
}

async function publishFix(
  task: IssueDetail,
  pr: number,
  dir: string,
  config: FactoryConfig
): Promise<void> {
  const target = fixTarget(task.number, pr);
  const notes = readIfExists(join(dir, 'pr-body.md'))?.trim() || null;
  const result = parseResult(readIfExists(join(dir, 'result.json')));
  const mayStart =
    !isTakenOver(task, target.labels) && mayRestart([...task.labels, ...target.labels]);
  if (result === null && mayStart) {
    startAgain(pr, noResult('The fix round'), LABEL.fixing, LABEL.fix);
    return;
  }
  let outcome: FixOutcome;
  try {
    outcome = await pushFix(task, target, dir, result, config);
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`
    );
    outcome = {
      status: 'handoff',
      reason: `The fix was ready, but the push or a step before it failed. ${KEPT}`,
    };
  }

  if (outcome.status === 'pushed') removeLabel(target.number, LABEL.fixing);
  else swapLabel(target.number, LABEL.fixing, LABEL.handoff);
  const round = countRounds(target.number, LABEL.fixing);
  const details = notes === null ? '' : `\n\n${notes}`;
  if (outcome.status === 'pushed') {
    postComment(target.number, `Fix round ${round}: pushed ${outcome.sha.slice(0, 7)}.${details}`);
  } else {
    postComment(
      target.number,
      `@${config.maintainers[0]} I am handing this PR to you after fix round ${round}. ${outcome.reason}${details}\n\nRun log: ${runUrl()}`
    );
  }
  note(`Finished fix round ${round} on PR #${target.number}: ${outcome.status}.`);
}

function putOff(item: number, label: string, outdated: boolean, config: FactoryConfig): void {
  swapLabel(item, label, LABEL.waiting);
  note(`#${item} waits, and the factory tries it again later.`);
  if (outdated && runnerNoticeDue(listComments(item), new Date())) {
    postComment(item, `@${config.maintainers[0]} ${RUNNER_NOTICE}`);
  }
}

async function publish(issue: number, dir: string, config: FactoryConfig): Promise<void> {
  const detail = fetchDetail(issue, config);
  if (!isTrustedAuthor(detail.author, config)) {
    note(`#${issue} is not by a trusted author, so the factory leaves it alone.`);
    return;
  }
  const result = parseResult(readIfExists(join(dir, 'result.json')));
  const outdated = process.env.FACTORY_RUNNER_OUTDATED === 'true';
  if (result === null && (outdated || process.env.FACTORY_LIMITED === 'true')) {
    if (fixPr() > 0) putOff(fixPr(), LABEL.fixing, outdated, config);
    else putOff(issue, LABEL.running, outdated, config);
    return;
  }
  if (fixPr() > 0) {
    await publishFix(detail, fixPr(), dir, config);
    return;
  }

  let outcome: Outcome;
  if (result === null) {
    const reason = noResult('The worker job');
    if (isEligibleForWork(detail, config) && mayRestart(detail.labels)) {
      startAgain(issue, reason, LABEL.running, LABEL.queued);
      return;
    }
    outcome = { status: 'failed', reason };
  } else if (result.status === 'ready') {
    try {
      outcome = await openPullRequest(detail, dir, result, config);
    } catch (error) {
      process.stderr.write(
        `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`
      );
      outcome = {
        status: 'failed',
        reason: `The work was ready, but the push or the PR request failed. ${KEPT}`,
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

/** Tells the workflow to start over, or to let the task wait, unless the work was already done. */
function limit(file: string | undefined): void {
  const text = file ? readIfExists(file) : null;
  const fallback = process.env.CLAUDE_ACCOUNT === 'fallback';
  // The fallback runs only at a limit. When its agent cannot start, the limit still holds.
  if (!file || text === null ? !fallback : !hitUsageLimit(parseJson(text, file))) return;
  const dir = process.env.FACTORY_DIR;
  if (dir && parseResult(readIfExists(join(dir, 'result.json'))) !== null) return;
  appendFileSync(env('GITHUB_OUTPUT'), 'limited=true\n');
  if (!fallback) note('The run starts over with `CLAUDE_CODE_OAUTH_TOKEN_FALLBACK`.');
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
    await brief(issueArg(arg), env('FACTORY_DIR'), config);
    break;
  case 'publish':
    await publish(issueArg(arg), env('FACTORY_DIR'), config);
    break;
  case 'session':
    session(arg);
    break;
  case 'limit':
    limit(arg);
    break;
  default:
    process.stderr.write(
      'Usage: factory.ts dispatch | brief <issue> | publish <issue> | session <file> | limit <file>\n'
    );
    process.exit(2);
}
