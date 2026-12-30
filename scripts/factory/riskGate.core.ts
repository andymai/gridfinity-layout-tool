/**
 * What the Risk review check says about a pull request, and when a review
 * starts. riskGate.ts reads the state from GitHub and does what this decides.
 */

import type { CiState, GateCheck, PullSummary, RiskVerdict } from './gate.core.ts';
import { REVIEW_RUN, startOfUtcDay } from './queue.core.ts';
import type { ReviewRecord } from './review.core.ts';
import { RISK_AREA_NAME, type RiskArea } from './risk.core.ts';

export const RISK_CHECK = 'Risk review';

export const REVIEW_LABEL = {
  /** Lets one PR through without a clean review. */
  allow: 'risk-review:allow',
  /** Asks for another review after the last round, or after runs that failed. */
  again: 'risk-review:again',
} as const;

export const MAX_ROUNDS = 3;
export const MAX_FAILED_RUNS = 3;
export const MAX_LIVE_REVIEWS = 2;
export const LIMIT_RETRY_MIN = 60;
/** Longer than the time limits of all jobs of a review. A run past this has no runner, or GitHub lost it. */
export const MAX_REVIEW_MS = 2 * 60 * 60_000;
/** An admin can merge past the gate. Such a PR can still get a review for this long. */
export const MERGED_REVIEW_MS = 6 * 60 * 60_000;
/** The review starts the sweep when it ends. This covers a run that could not. */
export const REVIEW_WAKE_MIN = 20;

/**
 * What the check says about its commit, for the next sweep. Nothing changes
 * `none`, and only the label that asks for another review changes `clean`.
 * `ended` is a result without a review.
 */
export type RiskMark = 'none' | 'clean' | 'findings' | 'waits' | 'ended';

/** A job gets an external ID from GitHub, so a job with the name of the check has no mark. */
export const isMark = (value: unknown): value is RiskMark =>
  ['none', 'clean', 'findings', 'waits', 'ended'].some((mark) => mark === value);

/** Reads the check for the gate. Before the first sweep of a commit there is none, so its files decide. */
export function riskVerdict(
  shown:
    | (Pick<GateCheck, 'title' | 'summary'> & { conclusion: string | null; mark: string })
    | undefined,
  isRisky: () => boolean
): RiskVerdict {
  if (shown === undefined || !isMark(shown.mark)) return isRisky() ? 'waits' : 'passed';
  if (shown.mark === 'waits') return 'waits';
  if (shown.conclusion === 'success') return 'passed';
  return shown.conclusion === 'failure' ? { title: shown.title, summary: shown.summary } : 'waits';
}

export interface RiskPull extends PullSummary {
  readonly draft: boolean;
  /** Such a PR gets one review of its last commit, and no answer changes the result. */
  readonly merged: boolean;
  /** Merged too long ago for a new review. */
  readonly expired: boolean;
}

export function isSettled(mark: RiskMark, pull: RiskPull): boolean {
  if (pull.merged) return mark !== 'waits' && mark !== 'ended';
  return mark === 'none' || (mark === 'clean' && !pull.labels.includes(REVIEW_LABEL.again));
}

/**
 * A check belongs to a commit, and anyone can open a PR from a fork whose head
 * is a commit of this repository. That PR must not decide the check.
 */
export const pullForCheck = <P extends RiskPull>(
  pulls: readonly P[],
  repo: string
): P | undefined => pulls.find((pr) => pr.headRepo === repo) ?? pulls.at(0);

export interface ReviewRun {
  readonly id: number;
  readonly pr: number;
  readonly sha: string;
  readonly status: string;
  readonly conclusion: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export type NamedRun = Omit<ReviewRun, 'pr' | 'sha'> & { readonly title: string };

/** The review runs. One that is live for too long counts as failed, so another one starts. */
export function reviewRuns(runs: readonly NamedRun[], now: Date): ReviewRun[] {
  return runs.flatMap(({ title, ...run }) => {
    const match = REVIEW_RUN.exec(title);
    if (match === null) return [];
    const review = { ...run, pr: Number(match[1]), sha: match[2] };
    const isLost = isLive(review) && now.getTime() - Date.parse(run.createdAt) >= MAX_REVIEW_MS;
    return [isLost ? { ...review, status: 'completed', conclusion: 'timed_out' } : review];
  });
}

export const runsToday = (runs: readonly { readonly createdAt: string }[], now: Date): number =>
  runs.filter((run) => Date.parse(run.createdAt) >= startOfUtcDay(now).getTime()).length;

const isLive = (run: ReviewRun): boolean => run.status !== 'completed';

export const staleReviews = (runs: readonly ReviewRun[], pull: RiskPull): ReviewRun[] =>
  runs.filter((r) => isLive(r) && r.pr === pull.number && r.sha !== pull.headSha);

/** A run that ends well leaves a record in its PR, or it stopped at a usage limit. */
export const lastEnded = (runs: readonly ReviewRun[]): ReviewRun | undefined =>
  runs
    .filter((r) => r.conclusion === 'success')
    .sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))
    .at(-1);

/** Why no review may start now. */
export interface Hold {
  readonly why: string;
  /** Null when only a person or an event can end the wait. */
  readonly wakeMin: number | null;
}

const clock = (ms: number): string => `${new Date(ms).toISOString().slice(11, 16)} UTC`;

export function holdReason(input: {
  readonly enabled: boolean;
  readonly runnerCurrent: boolean;
  /** Only reviews: new builds must not use up the cap that holds a review back. */
  readonly runsToday: number;
  readonly dailyCap: number;
  readonly liveReviews: number;
  /** When the last review of any PR ended, if a usage limit stopped it. The limit belongs to the account. */
  readonly limitedAt: number | null;
  readonly now: Date;
}): Hold | null {
  const until = (at: number): number => Math.ceil((at - input.now.getTime()) / 60_000);
  if (!input.enabled) return { why: 'the factory is off', wakeMin: null };
  if (!input.runnerCurrent) {
    const push = 'git fetch origin && git push origin origin/main:factory/runner';
    return { why: `factory/runner has no current worker file. Run: ${push}`, wakeMin: null };
  }
  if (input.runsToday >= input.dailyCap) {
    const tomorrow = startOfUtcDay(input.now).getTime() + 24 * 60 * 60_000;
    return { why: 'the daily cap of reviews is reached', wakeMin: until(tomorrow) };
  }
  const retryAt = (input.limitedAt ?? 0) + LIMIT_RETRY_MIN * 60_000;
  if (until(retryAt) > 0) {
    const why = `Claude is at its usage limit, and the next try is at ${clock(retryAt)}`;
    return { why, wakeMin: until(retryAt) };
  }
  // After a limit, one review tries first, and the others wait for its result.
  if (input.liveReviews >= (input.limitedAt === null ? MAX_LIVE_REVIEWS : 1)) {
    return { why: 'other reviews run now', wakeMin: REVIEW_WAKE_MIN };
  }
  return null;
}

export interface LabelEvent {
  readonly label: string;
  readonly by: string;
  readonly at: string;
}

/**
 * What the two labels ask for. Someone else can add a label again after a
 * maintainer took it off, so the person who added it last must be a maintainer.
 */
export function readLabels(
  labels: readonly string[],
  events: readonly LabelEvent[],
  isMaintainer: (login: string) => boolean
): Pick<RiskInput, 'allowedBy' | 'againAt'> {
  const added = (label: string): LabelEvent | null => {
    const last = events.findLast((e) => e.label === label);
    return last !== undefined && isMaintainer(last.by) ? last : null;
  };
  return {
    allowedBy: labels.includes(REVIEW_LABEL.allow) ? (added(REVIEW_LABEL.allow)?.by ?? null) : null,
    // The sweep takes this label off when it starts the review.
    againAt: added(REVIEW_LABEL.again)?.at ?? null,
  };
}

export interface RiskInput {
  readonly pull: RiskPull;
  readonly repo: string;
  /** The review runs of this PR. */
  readonly runs: readonly ReviewRun[];
  /** The maintainer who added the allow label, while the PR has it. */
  readonly allowedBy: string | null;
  /** When a maintainer last added the label that asks for another review. */
  readonly againAt: string | null;
  readonly ci: CiState;
  /** The title that the check has now. */
  readonly shownTitle?: string | null;
  /** Reads the comments of the PR: the results, and the last reply to an open finding. */
  readonly results: () => {
    readonly records: readonly ReviewRecord[];
    readonly repliedAt: string | null;
  };
  /** Costs requests too, so the plan asks for it only when a review is due. */
  readonly hold: () => Hold | null;
}

export interface RiskPlan {
  readonly check: GateCheck;
  readonly mark: RiskMark;
  readonly start: boolean;
  readonly wakeMin: number | null;
  /** The run whose jobs say why the review failed. */
  readonly failedRun?: number;
}

/** GitHub refuses a check with a summary of more than 65,535 characters. */
const MAX_FILES_SHOWN = 20;

const someOf = (files: readonly string[]): string => {
  const more = files.length - MAX_FILES_SHOWN;
  const shown = files
    .slice(0, MAX_FILES_SHOWN)
    .map((f) => f.slice(0, 200))
    .join(', ');
  return more > 0 ? `${shown}, and ${more} more` : shown;
};

export const describeAreas = (areas: ReadonlyMap<RiskArea, readonly string[]>): string =>
  `This change touches ${[...areas]
    .map(([area, files]) => `${RISK_AREA_NAME[area]} (${someOf(files)})`)
    .join(' and ')}.`;

export function planReview(input: RiskInput): RiskPlan {
  const { pull, againAt } = input;
  const sha = pull.headSha.slice(0, 7);
  const plan = (
    conclusion: GateCheck['conclusion'],
    title: string,
    summary: string,
    rest: Partial<RiskPlan> = {}
  ): RiskPlan => ({
    check: { conclusion, title, summary },
    mark: conclusion === null ? 'waits' : 'ended',
    start: false,
    wakeMin: null,
    ...rest,
  });
  const wait = (title: string, rest?: Partial<RiskPlan>): RiskPlan =>
    plan(null, title, 'It gets a review by a Claude that did not write it.', rest);
  const askAgain = `A maintainer can ask for one more review with the label ${REVIEW_LABEL.again}, or let the PR through with ${REVIEW_LABEL.allow}.`;

  if (pull.headRepo !== input.repo) {
    return plan(
      'failure',
      'A risky change from a fork gets no review',
      `The factory does not run the code of a fork, and the label ${REVIEW_LABEL.allow} does not count here, because its author can push more commits after it. A maintainer can move the change to a branch of this repository.`
    );
  }
  if (input.allowedBy !== null) {
    return plan(
      'success',
      `${input.allowedBy} let this PR through`,
      `The PR has the label ${REVIEW_LABEL.allow}.`
    );
  }
  const here = input.runs.filter((r) => r.sha === pull.headSha);
  const running = { wakeMin: REVIEW_WAKE_MIN };
  if (here.some(isLive)) return wait(`A review of ${sha} runs`, running);
  if (!pull.merged) {
    if (pull.draft) return wait('Waiting until the PR is not a draft');
    if (input.ci.kind === 'pending') return wait('Waiting for the required checks');
    if (input.ci.kind === 'failed') return wait('Waiting until the required checks pass');
  }

  const held = (hold: Hold): RiskPlan => wait(`Waiting: ${hold.why}`, { wakeMin: hold.wakeMin });
  // A review was due at the last sweep, and only a run can change that.
  const due = !pull.expired && input.shownTitle?.startsWith('Waiting: ');
  const same = due ? input.hold() : undefined;
  if (same && input.shownTitle === `Waiting: ${same.why}`) return held(same);

  const { records, repliedAt } = input.results();
  const isAfter = (at: string | null, than: string): boolean => at !== null && at > than;
  const last = records.at(-1);
  const current = last?.sha === pull.headSha ? last : undefined;
  const clean = current !== undefined && current.open.length === 0;
  const asked =
    current !== undefined &&
    !pull.merged &&
    (isAfter(againAt, current.startedAt) || (!clean && isAfter(repliedAt, current.startedAt)));
  if (clean && !asked) {
    const where = 'The review is in a comment on the PR.';
    return plan('success', `No open fault in ${sha}`, where, { mark: 'clean' });
  }

  const lastClean = records.findLast((r) => r.open.length === 0)?.startedAt ?? '';
  const since = isAfter(againAt, lastClean) ? (againAt ?? '') : lastClean;
  const rounds = records.filter((r) => r.open.length > 0 && r.startedAt > since).length;
  const mark = current === undefined ? 'ended' : 'findings';
  if (rounds >= MAX_ROUNDS) {
    return plan(
      'failure',
      'The approach needs a new look',
      `${rounds} reviews in a row found faults, so no other review starts by itself. ${askAgain}`,
      { mark }
    );
  }
  if (current !== undefined && !asked) {
    const count = current.open.length;
    return plan(
      'failure',
      `${count === 1 ? '1 open finding' : `${count} open findings`} in ${sha}`,
      pull.merged
        ? 'The findings are in a comment on the PR. Put a fix in a new PR.'
        : `The findings are in a comment on the PR. Push a fix, or reply with evidence in a comment that starts with the ID of the finding. This was round ${rounds} of ${MAX_ROUNDS}.`,
      { mark }
    );
  }

  const from = [current?.startedAt ?? '', againAt ?? ''].sort().at(-1) ?? '';
  const failed = here
    .filter((r) => r.createdAt > from && r.conclusion !== 'success')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  if (failed.length >= MAX_FAILED_RUNS) {
    const title = `The review of ${sha} failed ${MAX_FAILED_RUNS} times`;
    return plan('failure', title, askAgain, { failedRun: failed.at(-1)?.id });
  }
  if (pull.expired) {
    const title = `No review in the ${MERGED_REVIEW_MS / 3_600_000} hours after the merge`;
    return plan('failure', title, 'No other review starts for this PR.');
  }
  const hold = same === undefined ? input.hold() : same;
  if (hold !== null) return held(hold);
  return wait(`A review of ${sha} runs`, { ...running, start: true });
}
