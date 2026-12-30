import { LABEL } from './queue.core.ts';

export const GATE_CHECK = 'Factory gate';
export const GREPTILE = 'greptile-apps[bot]';
export const GREPTILE_APP_ID = 867647;
/** Greptile's check on each commit it reviews. It fails below 5/5. */
export const GREPTILE_CHECK = 'Greptile Review';
/** The app that owns every check a workflow job or a GITHUB_TOKEN creates. */
export const ACTIONS_APP_ID = 15368;
/** The main ruleset's required checks, apart from the gate itself. */
export const REQUIRED_CHECKS = [
  'Conventional Commit',
  'Build',
  'Unit Tests Complete',
  'Quality',
  'Panel layout',
];

export const NUDGE_AFTER_MIN = 15;
export const HANDOFF_AFTER_MIN = 60;
export const CHECKS_STALL_MIN = 120;
export const MERGEABLE_RETRY_MIN = 5;
/** A rerun that the gate's token starts may start no workflow_run event when it ends, so the gate looks again while checks run. */
export const RERUN_WAKE_MIN = 20;

const BUSY: ReadonlySet<string> = new Set([LABEL.fix, LABEL.fixing, LABEL.handoff, LABEL.waiting]);
export const isBusy = (labels: readonly string[]): boolean => labels.some((l) => BUSY.has(l));
const FAILED: ReadonlySet<string> = new Set([
  'failure',
  'timed_out',
  'cancelled',
  'startup_failure',
]);

const FACTORY_BRANCH = /^daiku\/issue-(\d+)-\d+$/;

export function parseFactoryBranch(branch: string): number | null {
  const match = FACTORY_BRANCH.exec(branch);
  return match === null ? null : Number(match[1]);
}

export interface PullSummary {
  readonly number: number;
  readonly author: string;
  readonly headRef: string;
  readonly headSha: string;
  /** owner/name of the head repository; null when the fork is gone. */
  readonly headRepo: string | null;
  readonly labels: readonly string[];
}

/**
 * The branch decides, not the author: the App or a person can open the PR. A
 * fork can copy the branch name, so the branch must be in this repository.
 */
export function isAgentPr(pr: PullSummary, repo: string): boolean {
  return pr.headRepo === repo && parseFactoryBranch(pr.headRef) !== null;
}

export interface Review {
  readonly id: number;
  readonly author: string;
  readonly state: string;
  readonly commitId: string;
  readonly submittedAt: string;
}

export type GreptileVerdict = 'approved' | 'rejected' | 'none';

/**
 * Greptile approves only at 5/5, and only from a review pass. Its reply in a
 * thread that anyone can start is a COMMENTED review too, so a COMMENTED
 * review says nothing: a score below 5/5 shows as a failed Greptile check on
 * the commit instead.
 */
export function greptileVerdict(
  reviews: readonly Review[],
  checks: readonly CheckRun[],
  headSha: string
): GreptileVerdict {
  if (
    reviews.some((r) => r.author === GREPTILE && r.commitId === headSha && r.state === 'APPROVED')
  ) {
    return 'approved';
  }
  const check = checks.find((c) => c.name === GREPTILE_CHECK && c.appId === GREPTILE_APP_ID);
  return check?.status === 'completed' && check.conclusion === 'failure' ? 'rejected' : 'none';
}

export interface ReviewComment {
  readonly author: string;
  readonly body: string;
}

export interface ReviewThread {
  readonly id: string;
  readonly resolved: boolean;
  readonly path: string;
  readonly line: number | null;
  readonly commitId: string | null;
  readonly comments: readonly ReviewComment[];
}

type IsTrusted = (login: string) => boolean;

export function needsAnswer(thread: ReviewThread, isTrusted: IsTrusted): boolean {
  const starter = thread.comments.at(0)?.author;
  return !thread.resolved && starter !== undefined && (starter === GREPTILE || isTrusted(starter));
}

export function reviewFindings(
  threads: readonly ReviewThread[],
  headSha: string,
  isTrusted: IsTrusted
): InlineFinding[] {
  return threads
    .filter((t) => !t.resolved)
    .flatMap((t): InlineFinding[] => {
      const place = {
        path: t.path,
        line: t.line,
        earlierCommit: t.commitId === headSha ? null : t.commitId,
      };
      const [first, ...rest] = t.comments;
      const replies = rest.filter((c) => isTrusted(c.author));
      return needsAnswer(t, isTrusted)
        ? [{ ...place, ...first, thread: t.id, replies }]
        : replies.map((c) => ({ ...place, ...c, thread: null, replies: [] }));
    });
}

/** The summary that Greptile edits after each review pass; it links the commit it reviewed. */
export function greptileSummary(
  comments: readonly { readonly author: string; readonly body: string }[],
  headSha: string
): string | null {
  return (
    comments
      .filter(
        (c) =>
          c.author === GREPTILE &&
          c.body.includes('greptile_confidence_score') &&
          c.body.includes(`/commit/${headSha}`)
      )
      .at(-1)?.body ?? null
  );
}

export interface CheckRun {
  readonly name: string;
  readonly status: string;
  readonly conclusion: string | null;
  readonly appId: number;
  readonly runAttempt: number | null;
}

export type CiState =
  | { readonly kind: 'pending' }
  | { readonly kind: 'passed' }
  | {
      readonly kind: 'failed';
      readonly failed: readonly string[];
      readonly retryable: readonly string[];
    };

/** A check that another app posts under a required name counts for nothing. */
export function ciState(checks: readonly CheckRun[], required: readonly string[]): CiState {
  const own = required.map((name) =>
    checks.find((c) => c.name === name && c.appId === ACTIONS_APP_ID)
  );
  if (own.some((c) => c === undefined || c.status !== 'completed')) return { kind: 'pending' };
  const failed = own.filter(
    (c): c is CheckRun => c !== undefined && FAILED.has(c.conclusion ?? '')
  );
  if (failed.length === 0) return { kind: 'passed' };
  return {
    kind: 'failed',
    failed: failed.map((c) => c.name),
    retryable: failed.filter((c) => c.runAttempt === 1).map((c) => c.name),
  };
}

export interface MainJob {
  readonly name: string;
  readonly conclusion: string | null;
}

/** A cancelled or skipped job on main says nothing about main's code. */
export function failedOnMain(jobs: readonly MainJob[], required: readonly string[]): string[] {
  return required.filter((name) =>
    jobs.some(
      (j) => j.name === name && (j.conclusion === 'failure' || j.conclusion === 'timed_out')
    )
  );
}

export interface GateCheck {
  /** null while the gate waits. */
  readonly conclusion: 'success' | 'failure' | null;
  readonly title: string;
  readonly summary: string;
}

export type GateAction =
  | { readonly kind: 'none' }
  | { readonly kind: 'rerun'; readonly checks: readonly string[] }
  | { readonly kind: 'nudge' }
  | { readonly kind: 'fix'; readonly reason: string; readonly conflict: boolean }
  | { readonly kind: 'handoff'; readonly reason: string };

export interface GateInput {
  readonly agent: boolean;
  readonly enabled: boolean;
  readonly headSha: string;
  readonly labels: readonly string[];
  readonly greptile: GreptileVerdict;
  readonly ci: CiState;
  /** Minutes since the gate first saw the head commit. */
  readonly waitedMin: number;
  readonly nudged: boolean;
  /**
   * GitHub runs no CI on a PR that conflicts with main, so only a merge of main can move it.
   * Null until GitHub computes it, and neither a fix round nor a hand-off is safe before then.
   */
  readonly conflicted: boolean | null;
  /** Fix rounds for the review and the checks. Rounds that merged main count apart. */
  readonly fixRoundsUsed: number;
  /** Merge rounds that left the PR on the main commit it is based on now. */
  readonly conflictRoundsUsed: number;
  readonly maxFixRounds: number;
  readonly maxConflictRounds: number;
  /**
   * Required checks that failed in main's latest finished CI run. A PR's checks
   * run on its merge with main, so they fail with main, and no fix round can help.
   */
  readonly mainFailing: readonly string[];
}

const ownFailures = (input: GateInput): readonly string[] =>
  input.ci.kind === 'failed'
    ? input.ci.failed.filter((name) => !input.mainFailing.includes(name))
    : [];

const heldForMain = (input: GateInput): boolean =>
  input.ci.kind === 'failed' && ownFailures(input).length === 0;

const MERGE_ROUND_PREFIX = '<!-- factory-gate:merge-main';
const MERGE_ROUND_BASE = /<!-- factory-gate:merge-main base=([0-9a-f]{40}) -->/;

/** The gate's note on a merge round, with the main commit that the PR was based on then. */
export function mergeRoundMarker(base: string | null): string {
  return base === null ? `${MERGE_ROUND_PREFIX} -->` : `${MERGE_ROUND_PREFIX} base=${base} -->`;
}

export const isMergeRound = (comment: string): boolean => comment.includes(MERGE_ROUND_PREFIX);

/**
 * A merge round that brought main in moves the PR's merge base, so a later
 * conflict comes from newer commits on main and that round does not count. A
 * round counts when the PR is still based where it was when the round was
 * queued, or when either base is unknown.
 */
export function countConflictRounds(comments: readonly string[], base: string | null): number {
  return comments.filter(isMergeRound).filter((comment) => {
    const queuedAt = MERGE_ROUND_BASE.exec(comment)?.[1];
    return queuedAt === undefined || base === null || queuedAt === base;
  }).length;
}

const NONE: GateAction = { kind: 'none' };

export function gateCheck(input: Pick<GateInput, 'agent' | 'headSha' | 'greptile'>): GateCheck {
  const sha = input.headSha.slice(0, 7);
  if (!input.agent) {
    return {
      conclusion: 'success',
      title: 'Not an agent PR',
      summary: 'The factory gate applies only to PRs that the factory worker opens.',
    };
  }
  if (input.greptile === 'approved') {
    return {
      conclusion: 'success',
      title: `Greptile approved ${sha}`,
      summary: 'Greptile scored the head commit 5/5. The PR merges when the required checks pass.',
    };
  }
  if (input.greptile === 'rejected') {
    return {
      conclusion: 'failure',
      title: `Greptile scored ${sha} below 5/5`,
      summary: 'An agent PR merges only when Greptile scores its head commit 5/5.',
    };
  }
  return {
    conclusion: null,
    title: `Waiting for Greptile to review ${sha}`,
    summary: 'An agent PR merges only when Greptile scores its head commit 5/5.',
  };
}

export interface GateStatus {
  readonly state: 'pending' | 'success' | 'failure';
  readonly description: string;
}

/** GitHub refuses a commit status whose description is longer. */
export const STATUS_DESCRIPTION_MAX = 140;

/**
 * The gate's commit status, which goes with its check. GitHub files a check
 * run that the workflow token makes in the first Actions suite on the commit.
 * When the workflow of that suite runs again on the commit, as PR Title does
 * after a body edit, the ruleset stops counting the check and the PR stays
 * blocked with every check green. A status belongs to no suite.
 */
export function gateStatus(check: GateCheck): GateStatus {
  return {
    state: check.conclusion ?? 'pending',
    description: check.title.slice(0, STATUS_DESCRIPTION_MAX),
  };
}

export function groupByHead(pulls: readonly PullSummary[]): Map<string, PullSummary[]> {
  const groups = new Map<string, PullSummary[]>();
  for (const pr of pulls) groups.set(pr.headSha, [...(groups.get(pr.headSha) ?? []), pr]);
  return groups;
}

/**
 * A check belongs to a commit, not to a PR, and anyone can open a PR from a
 * fork whose head is an agent PR's commit. So a commit that any agent PR points
 * at gets the agent PRs' verdict, whatever other PRs point at it.
 */
export function commitGate(headSha: string, agentVerdicts: readonly GreptileVerdict[]): GateCheck {
  if (agentVerdicts.length === 0) return gateCheck({ agent: false, headSha, greptile: 'none' });
  const greptile = agentVerdicts.every((v) => v === 'approved')
    ? 'approved'
    : agentVerdicts.includes('rejected')
      ? 'rejected'
      : 'none';
  return gateCheck({ agent: true, headSha, greptile });
}

/**
 * The waited minutes at which the gate must look at the commit again when no
 * event arrives: a nudge, a hand-off, a stall, or the end of a rerun.
 */
export function nextWakeMin(input: GateInput, action: GateAction): number | null {
  if (!input.agent || !input.enabled) return null;
  if (action.kind === 'fix' || action.kind === 'handoff') return null;
  if (isBusy(input.labels)) return null;
  const nudged = input.nudged || action.kind === 'nudge';
  const marks = [
    ...(action.kind === 'rerun' ? [input.waitedMin + RERUN_WAKE_MIN] : []),
    ...(input.greptile === 'none' ? [...(nudged ? [] : [NUDGE_AFTER_MIN]), HANDOFF_AFTER_MIN] : []),
    ...(input.ci.kind === 'pending'
      ? [Math.min(input.waitedMin + RERUN_WAKE_MIN, CHECKS_STALL_MIN)]
      : []),
    ...(heldForMain(input) ? [input.waitedMin + RERUN_WAKE_MIN] : []),
  ].filter((m) => m > input.waitedMin);
  return marks.length === 0 ? null : Math.min(...marks);
}

export function nextAction(input: GateInput): GateAction {
  if (!input.agent || !input.enabled || isBusy(input.labels)) return NONE;
  if (input.conflicted === null) return NONE;
  const { ci, greptile, waitedMin } = input;
  const sha = input.headSha.slice(0, 7);

  if (input.conflicted) {
    return input.conflictRoundsUsed >= input.maxConflictRounds
      ? {
          kind: 'handoff',
          reason: `${sha} still conflicts with main after ${input.maxConflictRounds} fix rounds that did not bring in main's newer commits.`,
        }
      : { kind: 'fix', conflict: true, reason: `${sha} conflicts with main.` };
  }

  const own = ownFailures(input);
  // A rerun costs minutes; a fix round costs a commit and a new review.
  const retry = ci.kind === 'failed' ? ci.retryable.filter((name) => own.includes(name)) : [];
  if (retry.length > 0 && greptile !== 'rejected') return { kind: 'rerun', checks: retry };
  if (greptile === 'none') {
    if (waitedMin >= HANDOFF_AFTER_MIN) {
      return {
        kind: 'handoff',
        reason: `Greptile did not review ${sha} within ${HANDOFF_AFTER_MIN} minutes.`,
      };
    }
    if (waitedMin >= NUDGE_AFTER_MIN && !input.nudged) return { kind: 'nudge' };
    // Wait for the review, so that one fix round covers the review and the checks.
    if (own.length === 0 || waitedMin < NUDGE_AFTER_MIN) return NONE;
  }
  if (ci.kind === 'pending') {
    return waitedMin >= CHECKS_STALL_MIN
      ? {
          kind: 'handoff',
          reason: `The required checks did not finish on ${sha} within ${CHECKS_STALL_MIN} minutes.`,
        }
      : NONE;
  }
  if (greptile !== 'rejected' && own.length === 0) return NONE;

  const reasons = [
    ...(greptile === 'rejected' ? [`Greptile scored ${sha} below 5/5`] : []),
    ...(own.length > 0 ? [`${own.join(', ')} failed`] : []),
  ].join(', and ');
  if (input.fixRoundsUsed >= input.maxFixRounds) {
    return {
      kind: 'handoff',
      reason: `${reasons} after ${input.maxFixRounds} fix rounds.`,
    };
  }
  return { kind: 'fix', conflict: false, reason: `${reasons}.` };
}

export interface InlineFinding extends ReviewComment {
  readonly thread: string | null;
  readonly path: string;
  readonly line: number | null;
  readonly earlierCommit: string | null;
  readonly replies: readonly ReviewComment[];
}

export interface FailedJob {
  readonly name: string;
  readonly logTail: string;
}

export interface FixBriefInput {
  readonly pr: number;
  readonly round: number;
  readonly maxRounds: number;
  readonly mainSha: string;
  readonly headSha: string;
  readonly greptileSummary: string | null;
  readonly findings: readonly InlineFinding[];
  readonly failedJobs: readonly FailedJob[];
  readonly maintainerComments: readonly { readonly author: string; readonly body: string }[];
  readonly taskBrief: string;
  /** The run merges main before the agent starts: with conflicts, or cleanly when the PR is behind main. */
  readonly merge: 'none' | 'clean' | 'conflict';
  readonly mainFailing: readonly string[];
}

const MAX_TEXT = 2000;

const GREPTILE_MARKUP = [
  /<details>[\s\S]*?<\/details>/g,
  /<!--[\s\S]*?-->/g,
  /<\/?(?:a|img|sub|sup|br|p|summary|picture|source|b|strong|em|span|div)\b[^>]*>/g,
];

/**
 * Greptile wraps findings in badges, links, and a collapsed fix prompt that
 * repeats the finding. Only its own tags go, so code such as `Map<string, X>`
 * in a finding stays, and the passes repeat until no tag is left.
 */
export function cleanReviewText(text: string): string {
  let plain = text;
  for (let previous = ''; previous !== plain;) {
    previous = plain;
    for (const markup of GREPTILE_MARKUP) plain = plain.replace(markup, '');
  }
  plain = plain.replace(/\n{3,}/g, '\n\n').trim();
  return plain.length > MAX_TEXT ? `${plain.slice(0, MAX_TEXT)}...` : plain;
}

const LOG_LINES = 80;
const ANSI_COLOR = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

// CI logs carry ANSI colors, and gh 2.107 exits with an error on a response
// that holds terminal escape sequences unless this flag allows them.
export const jobLogArgs = (repo: string, jobId: string): string[] => [
  'api',
  '--allow-escape-sequences',
  `repos/${repo}/actions/jobs/${jobId}/logs`,
];

export function tailOfLog(log: string): string {
  const lines = log
    .split('\n')
    .map((l) => l.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/, '').replace(ANSI_COLOR, ''));
  const end = lines.findIndex((l) => l.startsWith('##[error]'));
  const head = end === -1 ? lines : lines.slice(0, end + 1);
  return head.slice(-LOG_LINES).join('\n').trim();
}

const THREAD_ANSWERS =
  'Answer each review thread below that has a thread id. Add `"threads": [{"id": "<thread id>", "corrected": true, "note": "<one sentence>"}]` to the ready result in .factory/result.json, with one entry for each id. Set `corrected` to true when the code is now right, also when an earlier commit corrected it, and say in `note` what changed. Set it to false when you leave the code as it is, and give the reason in `note`. The factory posts each note as a reply in its thread, and resolves the corrected threads.';

function findingParts(f: InlineFinding): string[] {
  const place = `${f.path}${f.line === null ? '' : `:${f.line}`}`;
  const facts = [
    ...(f.thread === null ? [] : [`Thread id: \`${f.thread}\`.`]),
    ...(f.earlierCommit === null
      ? []
      : [
          `This comment is on the earlier commit ${f.earlierCommit.slice(0, 7)}, so its line can be different now.`,
        ]),
  ].join(' ');
  return [
    f.author === GREPTILE ? `### ${place}` : `### ${f.author} on ${place}`,
    ...(facts === '' ? [] : [facts]),
    f.author === GREPTILE ? cleanReviewText(f.body) : f.body.trim(),
    ...f.replies.flatMap((r) => [`Reply from ${r.author}:`, r.body.trim()]),
  ];
}

export function buildFixBrief(input: FixBriefInput): string {
  const fromGreptile = input.findings.filter((f) => f.author === GREPTILE);
  const fromMaintainers = input.findings.filter((f) => f.author !== GREPTILE);
  const sha = input.headSha.slice(0, 7);
  const parts =
    input.merge === 'conflict'
      ? [
          `# Fix round for PR #${input.pr}: merge main`,
          `This branch is the factory's open PR for the task below, and it conflicts with main. The run started \`git merge ${input.mainSha}\`, and the merge waits for you. Resolve each conflict marker so that both the PR's change and main's change hold, then run the checks, \`git add\` the files, and \`git commit\` to finish the merge. Do not abort the merge. \`git diff ${input.mainSha}\` shows what the PR changes on main.`,
        ]
      : [
          `# Fix round ${input.round} of ${input.maxRounds} for PR #${input.pr}`,
          `This branch is the factory's open PR for the task below. Fix what the review and the checks found on commit ${sha}, and commit on this branch. \`git diff ${input.mainSha}...HEAD\` shows the whole PR.`,
        ];
  if (input.merge === 'clean') {
    parts.push(
      `The run merged main (\`git merge ${input.mainSha}\`) into this branch with no conflicts, and the merge waits for you. Run \`git commit --no-edit\` to finish it before you change anything. The checks below ran before this merge, so a failure that main's newer commits fix needs no change from you.`
    );
  }
  if (input.mainFailing.length > 0) {
    parts.push(
      `${input.mainFailing.join(', ')} also failed on main. A fix on main will clear that failure, so do not change this PR for it.`
    );
  }
  parts.push(
    'When a finding is wrong, leave the code as it is and give the reason in .factory/pr-body.md.',
    'The installed packages and src/i18n/locales/en.json come from main. After a change to en.ts, run `pnpm run build:en-locale`. If the PR changes the dependencies, report failed: a fix round cannot install packages.'
  );
  if (input.findings.some((f) => f.thread !== null)) parts.push(THREAD_ANSWERS);
  if (input.greptileSummary !== null || fromGreptile.length > 0) {
    parts.push(`## Greptile review of ${sha}`);
    if (input.greptileSummary !== null) parts.push(cleanReviewText(input.greptileSummary));
    parts.push(...fromGreptile.flatMap(findingParts));
  }
  if (input.failedJobs.length > 0) {
    parts.push('## Failed checks');
    for (const job of input.failedJobs) {
      parts.push(`### ${job.name}`, `\`\`\`text\n${job.logTail}\n\`\`\``);
    }
  }
  if (input.maintainerComments.length > 0 || fromMaintainers.length > 0) {
    parts.push('## Comments from maintainers on the PR');
    for (const c of input.maintainerComments) parts.push(`### ${c.author}`, c.body.trim());
    parts.push(...fromMaintainers.flatMap(findingParts));
  }
  parts.push('---', input.taskBrief.trim());
  return `${parts.join('\n\n')}\n`;
}
