/**
 * What the Risk review check says about a pull request, and when a review
 * starts. riskGate.ts reads the state from GitHub and does what this decides.
 */

import type { CiState, GateCheck, PullSummary } from './gate.core.ts';
import type { ReviewRecord } from './review.core.ts';
import { RISK_AREA_NAME, type RiskArea } from './risk.core.ts';

export const RISK_CHECK = 'Risk review';

export type ShownCheck = Omit<GateCheck, 'conclusion'> & {
  readonly conclusion: GateCheck['conclusion'] | 'neutral';
};

export const REVIEW_LABEL = {
  /** Lets one PR through without a clean review. */
  allow: 'risk-review:allow',
  /** Asks for another review after the last round, or after runs that failed. */
  again: 'risk-review:again',
} as const;

export const MAX_ROUNDS = 3;
export const MAX_FAILED_RUNS = 3;
/** The review starts the sweep when it ends. This covers a run that could not. */
export const REVIEW_WAKE_MIN = 20;

/**
 * What the check says about its commit, for the next sweep. Nothing changes
 * `none`, and only the label that asks for another review changes `clean`.
 */
export type RiskMark = 'none' | 'clean' | 'findings' | 'waits';

export interface RiskPull extends PullSummary {
  readonly draft: boolean;
}

export interface ReviewRun {
  readonly id: number;
  readonly pr: number;
  readonly sha: string;
  readonly status: string;
  readonly conclusion: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

const isLive = (run: ReviewRun): boolean => run.status !== 'completed';

/** Why no review may start now. */
export interface Hold {
  readonly why: string;
  /** Null when only a person or an event can end the wait. */
  readonly wakeMin: number | null;
}

export interface LabelEvent {
  readonly label: string;
  readonly by: string;
  readonly at: string;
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
    mark: 'waits',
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
  if (pull.draft) return wait('Waiting until the PR is not a draft');
  if (input.ci.kind === 'pending') return wait('Waiting for the required checks');
  if (input.ci.kind === 'failed') return wait('Waiting until the required checks pass');

  const held = (hold: Hold): RiskPlan => wait(`Waiting: ${hold.why}`, { wakeMin: hold.wakeMin });
  // A review was due at the last sweep, and only a run can change that.
  const same = input.shownTitle?.startsWith('Waiting: ') ? input.hold() : undefined;
  if (same && input.shownTitle === `Waiting: ${same.why}`) return held(same);

  const { records, repliedAt } = input.results();
  const isAfter = (at: string | null, than: string): boolean => at !== null && at > than;
  const last = records.at(-1);
  const current = last?.sha === pull.headSha ? last : undefined;
  const clean = current !== undefined && current.open.length === 0;
  const asked =
    current !== undefined &&
    (isAfter(againAt, current.startedAt) || (!clean && isAfter(repliedAt, current.startedAt)));
  if (clean && !asked) {
    const where = 'The review is in a comment on the PR.';
    return plan('success', `No open fault in ${sha}`, where, { mark: 'clean' });
  }

  const lastClean = records.findLast((r) => r.open.length === 0)?.startedAt ?? '';
  const since = isAfter(againAt, lastClean) ? (againAt ?? '') : lastClean;
  const rounds = records.filter((r) => r.open.length > 0 && r.startedAt > since).length;
  const mark = current === undefined ? 'waits' : 'findings';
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
      `The findings are in a comment on the PR. Push a fix, or reply with evidence in a comment that starts with the ID of the finding. This was round ${rounds} of ${MAX_ROUNDS}.`,
      { mark }
    );
  }

  const from = [current?.startedAt ?? '', againAt ?? ''].sort().at(-1) ?? '';
  const failed = here.filter((r) => r.createdAt > from && r.conclusion !== 'success').length;
  if (failed >= MAX_FAILED_RUNS) {
    return plan(
      'failure',
      `The review of ${sha} failed ${MAX_FAILED_RUNS} times`,
      `The run logs of factory-worker.yml say why. ${askAgain}`
    );
  }
  const hold = same === undefined ? input.hold() : same;
  if (hold !== null) return held(hold);
  return wait(`A review of ${sha} runs`, { ...running, start: true });
}
