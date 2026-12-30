export const LABEL = {
  queued: 'factory:queued',
  running: 'factory:running',
  prOpen: 'factory:pr-open',
  failed: 'factory:failed',
  blocked: 'agent-blocked',
  optOut: 'needs-design',
  fix: 'factory:fix',
  fixing: 'factory:fixing',
  waiting: 'factory:waiting',
  handoff: 'factory:handoff',
  triaging: 'factory:triaging',
  asked: 'factory:asked',
  triaged: 'factory:triaged',
  proposed: 'factory:proposed',
  noise: 'factory:noise',
  report: 'factory:report',
} as const;

/**
 * Marks an item whose run left no result and started again by itself, which happens one time.
 * It is not a state: an item with only this label is free.
 */
export const RESTARTED = 'factory:restarted';

export const HOLD_LABELS: readonly string[] = [LABEL.optOut, 'feature'];

/** Completes a sentence that starts with the issue: a hold label, or a person who does the work. */
export function holdReason({
  labels,
  assignees,
}: {
  readonly labels: readonly string[];
  readonly assignees: readonly string[];
}): string | null {
  const label = HOLD_LABELS.find((l) => labels.includes(l));
  if (label !== undefined) return `has the ${label} label`;
  const assignee = assignees.at(0);
  return assignee === undefined ? null : `is assigned to ${assignee}`;
}

export const isHeldBack = (issue: IssueSummary): boolean => holdReason(issue) !== null;

const STATE_LABELS: ReadonlySet<string> = new Set([...Object.values(LABEL), ...HOLD_LABELS]);

export const hasFactoryLabel = (labels: readonly string[]): boolean =>
  labels.some((l) => STATE_LABELS.has(l));

/** Unlabeled work sorts between medium and low. */
const PRIORITY_RANK: Readonly<Record<string, number>> = {
  'priority: critical': 0,
  'priority: high': 1,
  'priority: medium': 2,
  'priority: low': 4,
};
const DEFAULT_PRIORITY_RANK = 3;

export interface FactoryConfig {
  /** People whose issues and comments the worker may read. */
  readonly maintainers: readonly string[];
  /** The App's bot login, as the REST API spells it. */
  readonly bot: string;
  readonly dailyCap: number;
  readonly maxWorkers: number;
  /** Time after an issue opens before the worker may start, so a needs-design label can land first. */
  readonly graceMinutes: number;
  /** Time after which a factory:running label with no live worker run counts as abandoned. */
  readonly staleMinutes: number;
  /** Fix rounds on an agent PR before the factory hands it to a maintainer. */
  readonly fixRounds: number;
  /** Merge rounds that leave an agent PR on the same main commit, before a hand-off. */
  readonly conflictRounds: number;
  readonly intakeDailyCap: number;
}

export interface IssueSummary {
  readonly number: number;
  readonly author: string;
  readonly labels: readonly string[];
  readonly assignees: readonly string[];
  readonly createdAt: string;
  readonly state: 'open' | 'closed';
  readonly isPullRequest: boolean;
  /** For a task that intake wrote from an outside report: that report's issue. */
  readonly intakeSource: number | null;
  /** For an error report that PostHog filed: the error's fingerprint. */
  readonly errorFingerprint: string | null;
  /** For an error report: the title and the code lines, equal for the same error in two browsers. */
  readonly errorPlace: string | null;
  /** Issues and PRs that the body names in `Depends on #N`. */
  readonly dependsOn: readonly number[];
}

export interface ThreadComment {
  readonly author: string;
  readonly body: string;
  readonly createdAt: string;
}

export interface IssueDetail extends IssueSummary {
  readonly title: string;
  readonly body: string;
  readonly url: string;
  readonly comments: readonly ThreadComment[];
}

export type AgentResult =
  | { readonly status: 'ready'; readonly title: string | null }
  | { readonly status: 'blocked'; readonly question: string }
  | { readonly status: 'failed'; readonly reason: string };

export type Outcome =
  | { readonly status: 'pr_opened'; readonly pr: number }
  | { readonly status: 'blocked'; readonly question: string }
  | { readonly status: 'failed'; readonly reason: string };

export interface LabelPlan {
  readonly add: readonly string[];
  readonly remove: readonly string[];
  readonly comment: string | null;
}

/**
 * GitHub names an App author `daiku-kun[bot]` in REST payloads and `app/daiku-kun`
 * in gh's JSON. Both must match, or the App's own issues lose their trust.
 */
export function normalizeLogin(login: string): string {
  return login.startsWith('app/') ? `${login.slice('app/'.length)}[bot]` : login;
}

export function isTrustedAuthor(login: string, config: FactoryConfig): boolean {
  const normalized = normalizeLogin(login);
  return normalized === config.bot || config.maintainers.includes(normalized);
}

export function parseConfig(
  env: Readonly<Record<string, string | undefined>>,
  repoOwner: string
): FactoryConfig {
  const list = (env.FACTORY_MAINTAINERS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    maintainers: list.length > 0 ? list : [repoOwner],
    bot: env.FACTORY_BOT?.trim() || 'daiku-kun[bot]',
    dailyCap: positiveInt(env.FACTORY_DAILY_CAP, 25),
    maxWorkers: positiveInt(env.FACTORY_MAX_WORKERS, 1),
    graceMinutes: positiveInt(env.FACTORY_GRACE_MINUTES, 10),
    staleMinutes: positiveInt(env.FACTORY_STALE_MINUTES, 15),
    fixRounds: positiveInt(env.FACTORY_FIX_ROUNDS, 2),
    conflictRounds: positiveInt(env.FACTORY_CONFLICT_ROUNDS, 2),
    intakeDailyCap: positiveInt(env.FACTORY_INTAKE_DAILY_CAP, 10),
  };
}

function positiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

/**
 * An intake task never queues by itself: a model wrote it from a stranger's
 * text, so it waits for a maintainer's approval (see intake.core.ts).
 */
export function shouldAutoQueue(issue: IssueSummary, config: FactoryConfig): boolean {
  return (
    issue.state === 'open' &&
    !issue.isPullRequest &&
    isTrustedAuthor(issue.author, config) &&
    issue.intakeSource === null &&
    !hasFactoryLabel(issue.labels) &&
    !isHeldBack(issue)
  );
}

export function isAwaitingReply(issue: IssueSummary, config: FactoryConfig): boolean {
  return (
    issue.state === 'open' &&
    !issue.isPullRequest &&
    isTrustedAuthor(issue.author, config) &&
    (issue.labels.includes(LABEL.blocked) || issue.labels.includes(LABEL.failed)) &&
    !isHeldBack(issue)
  );
}

export function hasMaintainerReplyAfter(
  comments: readonly ThreadComment[],
  since: string,
  config: FactoryConfig
): boolean {
  const sinceMs = Date.parse(since);
  return comments.some(
    (c) =>
      config.maintainers.includes(normalizeLogin(c.author)) && Date.parse(c.createdAt) > sinceMs
  );
}

function isReady(issue: IssueSummary, config: FactoryConfig): boolean {
  return (
    issue.state === 'open' &&
    !issue.isPullRequest &&
    isTrustedAuthor(issue.author, config) &&
    issue.labels.includes(LABEL.queued) &&
    !isHeldBack(issue)
  );
}

function priorityRank(labels: readonly string[]): number {
  const ranks = labels.flatMap((l) => (Object.hasOwn(PRIORITY_RANK, l) ? [PRIORITY_RANK[l]] : []));
  return ranks.length > 0 ? Math.min(...ranks) : DEFAULT_PRIORITY_RANK;
}

export interface Pick {
  readonly next: IssueSummary | null;
  /** Milliseconds until the first queued issue leaves its grace period, when nothing is ready now. */
  readonly waitMs: number | null;
}

export function parseDependsOn(body: string): number[] {
  const refs = [
    ...body.matchAll(/\bdepends on\s+((?:#\d+(?:\s*,\s*(?:and\s+)?|\s+and\s+)?)+)/gi),
  ].flatMap((m) => [...m[1].matchAll(/#(\d+)/g)].map((n) => Number(n[1])));
  return [...new Set(refs)];
}

/** `open` must list every open issue and PR: a dependency that it leaves out counts as closed. */
export function openDependencies(task: IssueSummary, open: readonly IssueSummary[]): number[] {
  const openNumbers = new Set(open.filter((i) => i.state === 'open').map((i) => i.number));
  return task.dependsOn.filter((n) => n !== task.number && openNumbers.has(n));
}

export function pickNext(issues: readonly IssueSummary[], now: Date, config: FactoryConfig): Pick {
  const graceMs = config.graceMinutes * 60_000;
  const ready = issues.filter((i) => isReady(i, config));
  const due = ready
    .filter((i) => now.getTime() - Date.parse(i.createdAt) >= graceMs)
    .sort(
      (a, b) =>
        priorityRank(a.labels) - priorityRank(b.labels) ||
        Date.parse(a.createdAt) - Date.parse(b.createdAt)
    );
  if (due.length > 0) return { next: due[0], waitMs: null };
  if (ready.length === 0) return { next: null, waitMs: null };
  const soonest = Math.min(...ready.map((i) => Date.parse(i.createdAt) + graceMs));
  return { next: null, waitMs: Math.max(0, soonest - now.getTime()) };
}

const REQUEUED_FROM: ReadonlySet<string> = new Set([
  LABEL.proposed,
  LABEL.blocked,
  LABEL.failed,
  LABEL.waiting,
]);

/** The label list can lag a label that this run just added. */
export function withJustQueued(
  listed: readonly IssueSummary[],
  justQueued: readonly IssueSummary[]
): IssueSummary[] {
  const seen = new Set(listed.map((i) => i.number));
  return [
    ...listed,
    ...justQueued
      .filter((i) => !seen.has(i.number))
      .map((i) => ({
        ...i,
        labels: [...i.labels.filter((l) => !REQUEUED_FROM.has(l)), LABEL.queued],
      })),
  ];
}

export function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function isStaleRunning(
  labeledAt: string,
  now: Date,
  live: boolean,
  config: FactoryConfig
): boolean {
  return !live && now.getTime() - Date.parse(labeledAt) >= config.staleMinutes * 60_000;
}

/** How long a task waits after a usage limit, or for a new factory/runner. */
export const RETRY_AFTER_MS = 60 * 60_000;

export const isWaitOver = (waitingSince: string, now: Date): boolean =>
  now.getTime() - Date.parse(waitingSince) >= RETRY_AFTER_MS;

/** The label that puts a waiting item back in its queue. Triage takes a report with no label. */
export function resumeLabel(item: IssueSummary, config: FactoryConfig): string | null {
  if (item.isPullRequest) return LABEL.fix;
  return isTrustedAuthor(item.author, config) ? LABEL.queued : null;
}

/** A round that ended in a wait or left no result did no work. The times are in order, as GitHub lists them. */
export const workedRounds = (started: readonly string[], lost: readonly string[]): string[] =>
  started.filter((at, i) => {
    const next = started.at(i + 1);
    return !lost.some((w) => w >= at && (next === undefined || w < next));
  });

/** Only a person can update factory/runner, so a task that waits for it says so. */
export const RUNNER_NOTICE =
  'The `factory/runner` branch is behind `main`. Run `git fetch origin && git push origin origin/main:factory/runner`. This task starts again by itself.';

export const runnerNoticeDue = (comments: readonly ThreadComment[], now: Date): boolean =>
  !comments.some(
    (c) =>
      c.body.includes(RUNNER_NOTICE) && now.getTime() - Date.parse(c.createdAt) < 24 * 60 * 60_000
  );

export interface WorkerRun {
  readonly status: string;
  readonly createdAt: string;
  readonly displayTitle: string;
}

export const isLive = (run: WorkerRun): boolean => run.status !== 'completed';

/**
 * GitHub's record of a new run can stop at its creation: `queued`, with no jobs
 * and the workflow's name in place of its own. The run can still work, so its
 * task must not start again before the run is past `MAX_RUN_MS`.
 */
const isUnnamed = (run: WorkerRun): boolean =>
  run.status === 'queued' && !run.displayTitle.includes('#');

export const hasUnnamedRun = (runs: readonly WorkerRun[]): boolean => runs.some(isUnnamed);

const ageMs = (run: WorkerRun, now: Date): number => now.getTime() - Date.parse(run.createdAt);

/** Longer than the time limits of all jobs in factory-worker.yml together. */
export const MAX_RUN_MS = 5 * 60 * 60_000;

/** An unnamed run past `MAX_RUN_MS` is over. It still counts toward the daily cap. */
export const settleUnnamedRuns = (runs: readonly WorkerRun[], now: Date): WorkerRun[] =>
  runs.map((run) =>
    isUnnamed(run) && ageMs(run, now) >= MAX_RUN_MS ? { ...run, status: 'completed' } : run
  );

const holdsAll = (run: WorkerRun, now: Date, config: FactoryConfig): boolean =>
  !isUnnamed(run) || ageMs(run, now) < config.staleMinutes * 60_000;

/** When each unnamed run next frees something: first the queue, then its slot and its task. */
export const unnamedRunReleases = (
  runs: readonly WorkerRun[],
  now: Date,
  config: FactoryConfig
): number[] =>
  runs
    .filter(isUnnamed)
    .map(
      (run) =>
        Date.parse(run.createdAt) +
        (holdsAll(run, now, config) ? config.staleMinutes * 60_000 : MAX_RUN_MS)
    );

/**
 * The issues and PRs that live worker runs hold, read from the run names. A
 * live run with no number in its name holds everything, because a run from an
 * older factory-worker.yml does not say which task it works on. An unnamed run
 * that stays `queued` holds everything only for `staleMinutes`, and then a slot.
 */
export function heldTargets(
  runs: readonly WorkerRun[],
  now: Date,
  config: FactoryConfig
): ReadonlySet<number> | 'all' {
  const held = new Set<number>();
  for (const run of runs.filter(isLive)) {
    const numbers = [...run.displayTitle.matchAll(/#(\d+)/g)].map((m) => Number(m[1]));
    if (numbers.length === 0 && holdsAll(run, now, config)) return 'all';
    for (const n of numbers) held.add(n);
  }
  return held;
}

export const isHeld = (target: number, held: ReadonlySet<number> | 'all'): boolean =>
  held === 'all' || held.has(target);

export function freeWorkerSlots(
  runs: readonly WorkerRun[],
  now: Date,
  config: FactoryConfig
): number {
  const today = startOfUtcDay(now).getTime();
  const startedToday = runs.filter((r) => Date.parse(r.createdAt) >= today).length;
  return Math.max(
    0,
    Math.min(config.maxWorkers - runs.filter(isLive).length, config.dailyCap - startedToday)
  );
}

export const KEEP_WORKER_AFTER_MS = 60 * 60_000;
export const STOP_TICKETS_AFTER_MS = 2 * 60 * 60_000;

export interface AgentPull {
  readonly number: number;
  readonly createdAt: string;
  readonly labels: readonly string[];
  /** Null when no open issue has its number. */
  readonly task: IssueSummary | null;
}

/**
 * Live runs that build a new ticket. An unnamed run can be one, so it counts.
 * GitHub can list a run late, so a ticket that this dispatch started counts
 * until a run of it from after `since` shows.
 */
export function ticketWorkers(
  runs: readonly WorkerRun[],
  started: readonly number[],
  since: Date
): number {
  const recent = runs.filter((run) => Date.parse(run.createdAt) >= since.getTime());
  const late = started.filter((n) => !recent.some((run) => run.displayTitle.endsWith(` #${n}`)));
  const live = runs.filter((run) => isLive(run) && !/, fix #\d+$/.test(run.displayTitle));
  return live.length + late.length;
}

/**
 * The factory cannot move these now, so if they counted, one of them would stop
 * the queue. A fix round does not push when its task is not open.
 */
const isStuck = ({ labels, task }: AgentPull): boolean =>
  [LABEL.handoff, LABEL.waiting].some((l) => labels.includes(l)) ||
  task === null ||
  isHeldBack(task);

/**
 * Why no new ticket may start now, or null when one may. `building` is the count
 * of `ticketWorkers`. While main fails a required check, no PR can merge, so an
 * old one must not stop the ticket that repairs main.
 */
export function ticketStop(
  pulls: readonly AgentPull[],
  building: number,
  mainFails: boolean,
  now: Date,
  config: FactoryConfig
): string | null {
  const oldest = pulls
    .filter((pr) => !isStuck(pr))
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .at(0);
  if (oldest === undefined) return null;
  const age = now.getTime() - Date.parse(oldest.createdAt);
  const why = `No new ticket starts, because PR #${oldest.number} is open for ${Math.floor(age / 60_000)} minutes`;
  if (age > STOP_TICKETS_AFTER_MS && !mainFails) return `${why} and must finish first.`;
  const keepsWorker = age > KEEP_WORKER_AFTER_MS && config.maxWorkers > 1;
  return keepsWorker && building >= config.maxWorkers - 1
    ? `${why}, so one worker stays free for a fix round.`
    : null;
}

export function isEligibleForWork(issue: IssueSummary, config: FactoryConfig): boolean {
  return (
    issue.state === 'open' &&
    !issue.isPullRequest &&
    isTrustedAuthor(issue.author, config) &&
    issue.labels.includes(LABEL.running) &&
    !isHeldBack(issue)
  );
}

export function takeoverReason(task: IssueSummary, onPull: readonly string[]): string | null {
  if (task.state !== 'open') return 'its task is closed';
  const held = holdReason(task);
  if (held !== null) return `its task ${held}`;
  if (onPull.includes(LABEL.handoff) || !onPull.includes(LABEL.fixing)) {
    return 'a person took this PR over';
  }
  return null;
}

/**
 * The worker's whole brief. Comments from untrusted authors are left out: on a
 * public repo, anyone can comment, and their text must not steer the worker.
 */
export function buildBrief(issue: IssueDetail, config: FactoryConfig): string {
  const thread = issue.comments
    .filter((c) => isTrustedAuthor(c.author, config))
    .map((c) => `### ${normalizeLogin(c.author)}, ${c.createdAt}\n\n${c.body.trim()}`);
  const parts = [
    `# Task #${issue.number}: ${issue.title}`,
    `Source: ${issue.url}. Author: ${normalizeLogin(issue.author)}. Comments from other people are left out on purpose.`,
    issue.body.trim() || '_The issue has no body._',
  ];
  if (thread.length > 0) parts.push('## Thread', ...thread);
  return `${parts.join('\n\n')}\n`;
}

export function parseResult(raw: string | null): AgentResult | null {
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  if (v.status === 'ready') {
    return {
      status: 'ready',
      title: typeof v.title === 'string' && v.title.trim() ? v.title.trim() : null,
    };
  }
  if (v.status === 'blocked' && typeof v.question === 'string' && v.question.trim()) {
    return { status: 'blocked', question: v.question.trim() };
  }
  if (v.status === 'failed' && typeof v.reason === 'string' && v.reason.trim()) {
    return { status: 'failed', reason: v.reason.trim() };
  }
  return null;
}

/** The same rule as the Conventional Commit check in .github/workflows/pr-title.yml. */
const CONVENTIONAL_TITLE =
  /^(feat|fix|perf|a11y|i18n|refactor|chore|test|docs|style|ci|build|revert)(\([^)]+\))?!?: (?![A-Z]).+$/;

export function isConventionalTitle(title: string): boolean {
  return CONVENTIONAL_TITLE.test(title);
}

export function choosePrTitle(issueTitle: string, agentTitle: string | null): string {
  if (isConventionalTitle(issueTitle)) return issueTitle;
  if (agentTitle !== null && isConventionalTitle(agentTitle)) return agentTitle;
  return issueTitle;
}

export function composePrBody(
  agentBody: string | null,
  issue: number,
  runUrl: string,
  intakeSource: number | null = null
): string {
  const body = agentBody?.trim() || '_The worker wrote no PR body._';
  const links = [issue, ...(intakeSource === null ? [] : [intakeSource])]
    .filter((n) => !closingPattern(n).test(body))
    .map((n) => `\n\nCloses #${n}`)
    .join('');
  return `${body}${links}\n\n<sub>Opened by the factory worker. Run: ${runUrl}</sub>\n`;
}

const closingPattern = (issue: number): RegExp =>
  new RegExp(`\\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)(?::\\s*|\\s+)#${issue}\\b`, 'i');

/** A PR of the factory adds fewer lines than this, tests included. */
export const MAX_ADDED_LINES = 400;

/** Git pathspecs that leave out the files that a tool writes. The worker prompt has the same ones. */
export const COUNTED_PATHS: readonly string[] = [
  '.',
  ':(exclude)pnpm-lock.yaml',
  ':(exclude)*.snap',
  ':(exclude)skills/gridfinity-layout-tool/references/tools.md',
];

/** Reads the output of `git diff --shortstat`, which leaves out a count of zero. */
export const addedLines = (shortstat: string): number =>
  Number(/(\d+) insertion/.exec(shortstat)?.[1] ?? 0);

/**
 * CI, review, deploy, and agent settings, and the worker's own scratch folder.
 * A branch in this repository runs its own copy of the CI settings, and a fix
 * round starts the agent on the PR's branch with that branch's agent settings,
 * so agent work that changes them goes to a person instead.
 */
export function protectedPaths(paths: readonly string[]): string[] {
  return paths.filter(
    (p) =>
      p.startsWith('.github/') ||
      p.startsWith('.factory/') ||
      /^\.claude\/settings[^/]*\.json$/.test(p) ||
      p.startsWith('.claude/hooks/') ||
      p.startsWith('.claude/agents/') ||
      p === '.mcp.json' ||
      p === 'vercel.json' ||
      /^scripts\/vercel-[^/]*$/.test(p)
  );
}

/**
 * scripts/vercel-ignore.sh builds a branch for `[preview]` and main for `[deploy]`,
 * and squash merges keep the commit messages. A Vercel build gets secrets, so
 * agent work must not start one before a person reviews it.
 */
export function hasDeployMarker(commitMessages: string): boolean {
  return commitMessages.includes('[preview]') || commitMessages.includes('[deploy]');
}

export function planFinish(outcome: Outcome, runUrl: string, config: FactoryConfig): LabelPlan {
  const mention = `@${config.maintainers[0]}`;
  const retry = 'Reply here, and I will pick the task up again.';
  if (outcome.status === 'pr_opened') {
    return { add: [LABEL.prOpen], remove: [LABEL.running], comment: null };
  }
  if (outcome.status === 'blocked') {
    return {
      add: [LABEL.blocked],
      remove: [LABEL.running],
      comment: `${mention} I need an answer before I can finish this task.\n\n${outcome.question}\n\n${retry}`,
    };
  }
  return {
    add: [LABEL.failed],
    remove: [LABEL.running],
    comment: `${mention} I stopped without a pull request. ${outcome.reason}\n\nRun log: ${runUrl}\n\n${retry}`,
  };
}

export interface ClosedPull {
  readonly number: number;
  readonly merged: boolean;
}

/**
 * The labels of a task marked factory:pr-open or factory:failed. `latest` is
 * its most recent closed agent PR. A merged PR closes its task a moment later,
 * and an open task with no factory label queues again, so only a closed task
 * loses the label after a merge. A reopened PR takes its task back from
 * factory:failed, or a reply would start a second PR.
 */
export function settlePrOpen(
  task: IssueSummary,
  hasOpenPr: boolean,
  latest: ClosedPull | null
): LabelPlan | null {
  const prOpen = task.labels.includes(LABEL.prOpen);
  if (task.state === 'closed') {
    return prOpen ? { add: [], remove: [LABEL.prOpen], comment: null } : null;
  }
  if (hasOpenPr) {
    return task.labels.includes(LABEL.failed)
      ? { add: [LABEL.prOpen], remove: [LABEL.failed], comment: null }
      : null;
  }
  if (!prOpen || latest === null || latest.merged) return null;
  return {
    add: [LABEL.failed],
    remove: [LABEL.prOpen],
    comment: `PR #${latest.number} closed without a merge, so this task stopped. Reply here, and I will pick the task up again.`,
  };
}

export interface SessionSummary {
  readonly permissionMode: string | null;
  readonly turns: number | null;
  readonly costUsd: number | null;
  readonly denials: readonly string[];
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

function describeDenial(denial: unknown): string | null {
  const d = asRecord(denial);
  if (d === null || typeof d.tool_name !== 'string') return null;
  const input = asRecord(d.tool_input);
  const target = [input?.command, input?.file_path, input?.path].find(
    (v): v is string => typeof v === 'string'
  );
  if (target === undefined) return d.tool_name;
  const line = target.replace(/\s+/g, ' ').trim();
  return `${d.tool_name}: ${line.length > 120 ? `${line.slice(0, 117)}...` : line}`;
}

/**
 * The action hides the agent's transcript. Its execution file still holds the
 * permission mode that the session started in and each tool call that was
 * denied: a session that cannot use auto mode starts in Manual without an
 * error, and Manual denies every edit.
 */
export function summarizeSession(messages: unknown): SessionSummary {
  const list = Array.isArray(messages) ? messages.map(asRecord) : [];
  const init = list.find((m) => m?.type === 'system' && m.subtype === 'init');
  const result = list.filter((m) => m?.type === 'result').at(-1);
  const denials = Array.isArray(result?.permission_denials) ? result.permission_denials : [];
  return {
    permissionMode: typeof init?.permissionMode === 'string' ? init.permissionMode : null,
    turns: typeof result?.num_turns === 'number' ? result.num_turns : null,
    costUsd: typeof result?.total_cost_usd === 'number' ? result.total_cost_usd : null,
    denials: denials.flatMap((d: unknown) => describeDenial(d) ?? []),
  };
}

/**
 * True when the Claude account's usage limit ended the session. The error field
 * of the last message names it. The text counts too, because the field is not
 * certain on every pinned version.
 */
export function hitUsageLimit(messages: unknown): boolean {
  const list = Array.isArray(messages) ? messages.map(asRecord) : [];
  const last = (type: string) => list.filter((m) => m?.type === type).at(-1);
  const result = last('result');
  if (result !== undefined && result?.is_error !== true) return false;
  return (
    last('assistant')?.error === 'rate_limit' ||
    (typeof result?.result === 'string' && /^You.ve hit your .*limit/.test(result.result))
  );
}

export function formatSession(session: SessionSummary): string {
  const cost = session.costUsd === null ? 'unknown' : `$${session.costUsd.toFixed(2)}`;
  const lines = [
    `Agent session: permission mode ${session.permissionMode ?? 'unknown'}, ${session.turns ?? 'unknown'} turns, cost ${cost}.`,
  ];
  if (session.denials.length > 0) {
    lines.push(
      '',
      `Denied tool calls (${session.denials.length}):`,
      ...session.denials.map((d) => `- ${d.replaceAll('`', "'")}`)
    );
  }
  return lines.join('\n');
}
