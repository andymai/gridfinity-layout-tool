/**
 * Sets the Risk review check on each PR into main, and starts and cancels
 * the reviews. factory-risk.yml runs it.
 */

import { setTimeout as sleep } from 'node:timers/promises';
import {
  REQUIRED_CHECKS,
  ciState,
  greptileVerdict,
  groupByHead,
  isAgentPr,
  type GateCheck,
} from './gate.core.ts';
import { isTrustedAuthor, normalizeLogin, type FactoryConfig } from './queue.core.ts';
import { repliesTo, reviewRecords } from './review.core.ts';
import {
  REVIEW_LABEL,
  REVIEW_WAKE_MIN,
  RISK_CHECK,
  describeAreas,
  holdReason,
  isSettled,
  lastEnded,
  planReview,
  pullForCheck,
  readLabels,
  reviewRuns,
  runsToday,
  staleReviews,
  type Hold,
  type NamedRun,
  type ReviewRun,
  type RiskInput,
  type RiskMark,
  type RiskPlan,
} from './riskGate.core.ts';
import { RUNNER_REF, WORKER_FILE, readRiskState, type PullState } from './riskState.ts';
import { GATE_WORKFLOW, RISK_WORKFLOW } from './wake.core.ts';
import { isShown, upsertCheck } from './checkRun.ts';
import {
  areasOf,
  gh,
  listComments,
  listReviews,
  note,
  recentRuns,
  removeLabel,
  repo,
  scheduleWake,
  whyFailed,
} from './github.ts';

const NOT_RISKY: GateCheck = {
  conclusion: 'success',
  title: 'No risky file',
  summary: 'This change touches no saved data, no CI, and no factory file.',
};

/** Each request counts, so the sweep reads only what the check of a PR still needs. */
export async function sweepRisk(
  config: FactoryConfig,
  enabled: boolean
): Promise<{ wakes: number[]; failures: number; decided: boolean }> {
  const { pulls, runnerCurrent } = readRiskState();
  const wakes: number[] = [];
  let failures = 0;
  let decided = false;
  let runs: NamedRun[] | null = null;
  const limits = new Map<number, number | null>();

  const allRuns = (): NamedRun[] => (runs ??= recentRuns(WORKER_FILE, new Date()));
  const reviews = (): ReviewRun[] => reviewRuns(allRuns(), new Date());

  const results = (pr: number): ReturnType<RiskInput['results']> => {
    const comments = listComments(pr);
    const records = reviewRecords(comments);
    const trusted = (login: string): boolean => isTrustedAuthor(login, config);
    const replies = repliesTo(records.at(-1) ?? null, comments, trusted);
    return { records, repliedAt: replies.at(-1)?.createdAt ?? null };
  };

  const limitedAt = (): number | null => {
    const last = lastEnded(reviews());
    if (last === undefined) return null;
    const known = limits.get(last.id);
    if (known !== undefined) return known;
    const posted = results(last.pr).records.some((r) => r.startedAt === last.createdAt);
    const at = posted ? null : Date.parse(last.updatedAt);
    limits.set(last.id, at);
    return at;
  };

  const hold = (pull: PullState): Hold | null => {
    if (
      !pull.merged &&
      isAgentPr(pull, repo()) &&
      greptileVerdict(listReviews(pull.number), pull.checks, pull.headSha) !== 'approved'
    ) {
      return { why: 'Greptile did not approve this commit yet', wakeMin: null };
    }
    const now = new Date();
    return holdReason({
      ...{ enabled, runnerCurrent, now, dailyCap: config.dailyCap },
      runsToday: runsToday(reviews(), now),
      liveReviews: reviews().filter((run) => run.status !== 'completed').length,
      limitedAt: limitedAt(),
    });
  };

  const plan = (pull: PullState): RiskPlan =>
    planReview({
      pull,
      repo: repo(),
      runs: reviews().filter((run) => run.pr === pull.number),
      ...readLabels(pull.labels, pull.labeled, (login) =>
        config.maintainers.includes(normalizeLogin(login))
      ),
      ci: ciState(pull.checks, REQUIRED_CHECKS),
      shownTitle: pull.shown?.title,
      results: () => results(pull.number),
      hold: () => hold(pull),
    });

  const cancelStale = (pull: PullState): void => {
    for (const { id } of staleReviews(reviews(), pull)) {
      try {
        gh(['api', '-X', 'POST', `repos/${repo()}/actions/runs/${id}/cancel`]);
        note(`#${pull.number}: cancelled review run ${id}, because a newer commit is the head.`);
      } catch {
        note(`#${pull.number}: review run ${id} of an older commit ended before the cancel.`);
      }
      runs = allRuns().map((run) =>
        run.id === id ? { ...run, status: 'completed', conclusion: 'cancelled' } : run
      );
    }
  };

  const start = async (pull: PullState): Promise<void> => {
    gh([
      ...['workflow', 'run', WORKER_FILE, '--ref', RUNNER_REF],
      ...['-f', `issue=${pull.number}`, '-f', `review=${pull.headSha}`],
    ]);
    const at = new Date().toISOString();
    const title = `Factory worker #${pull.number}, review at ${pull.headSha}`;
    const run = { id: 0, title, status: 'queued', conclusion: null, createdAt: at, updatedAt: at };
    runs = [run, ...allRuns()];
    if (pull.labels.includes(REVIEW_LABEL.again)) removeLabel(pull.number, REVIEW_LABEL.again);
    note(`#${pull.number}: started a review of ${pull.headSha.slice(0, 7)}.`);
    // The next sweep must see this run as live.
    for (let attempt = 0; attempt < 12; attempt++) {
      await sleep(5_000);
      const listed = recentRuns(WORKER_FILE, new Date());
      if (listed.some((r) => r.title === title && r.status !== 'completed')) {
        runs = listed;
        return;
      }
    }
    note(`The review of #${pull.number} did not show in the run list within 60 s.`);
  };

  const sweep = async (pull: PullState): Promise<void> => {
    const { shown } = pull;
    if (shown !== undefined && isSettled(shown.mark, pull)) return;
    cancelStale(pull);
    const publish = (check: GateCheck, mark: RiskMark): void => {
      upsertCheck(RISK_CHECK, pull.headSha, shown, check, mark);
      // The gate reads the files of a commit itself, so it did not wait for `none`.
      if (mark !== 'none' && (check.conclusion ?? shown?.conclusion)) decided = true;
    };
    const areas = shown === undefined ? areasOf(pull.headSha) : null;
    if (areas?.size === 0) {
      publish(NOT_RISKY, 'none');
      return;
    }
    const { check, mark, start: starts, wakeMin, failedRun } = plan(pull);
    if (!isShown(shown, check, mark)) {
      const about = describeAreas(areas ?? areasOf(pull.headSha));
      const why = failedRun === undefined ? '' : `${whyFailed(failedRun)} `;
      publish({ ...check, summary: `${about} ${why}${check.summary}` }, mark);
    }
    if (starts) await start(pull);
    if (wakeMin !== null) wakes.push(Date.now() + wakeMin * 60_000);
  };

  for (const group of groupByHead(pulls).values()) {
    const pull = pullForCheck(group, repo());
    if (pull === undefined) continue;
    try {
      await sweep(pull);
    } catch (error) {
      failures++;
      wakes.push(Date.now() + REVIEW_WAKE_MIN * 60_000);
      const why = error instanceof Error ? (error.stack ?? error.message) : String(error);
      process.stderr.write(`Risk review of #${pull.number}: ${why}\n`);
    }
  }
  return { wakes, failures, decided };
}

/** Only the gate can hold a merge, and no event starts it when this check changes. */
function startGate(): void {
  try {
    gh(['workflow', 'run', GATE_WORKFLOW]);
  } catch {
    note('Could not start the gate, so a timer starts it.');
    scheduleWake(GATE_WORKFLOW, Date.now());
  }
}

/** A sweep that fails sets a wake too, or a PR could wait for an event that does not come. */
export async function riskSweep(config: FactoryConfig): Promise<void> {
  const retry = Date.now() + REVIEW_WAKE_MIN * 60_000;
  const { wakes, failures, decided } = await sweepRisk(
    config,
    process.env.FACTORY_ENABLED === 'true'
  ).catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
    // Some checks can be new before the error.
    return { wakes: [retry], failures: 1, decided: true };
  });
  if (decided) startGate();
  if (wakes.length > 0) scheduleWake(RISK_WORKFLOW, Math.min(...wakes));
  if (failures > 0) process.exitCode = 1;
}
