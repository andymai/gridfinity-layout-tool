/**
 * Posts the weekly factory report as an issue, run from
 * .github/workflows/factory-report.yml, and closes the report before it.
 * FACTORY_FORCE=true posts one even when the last report is new, and
 * FACTORY_DRY_RUN=true prints the report and posts nothing.
 *
 * Usage: node scripts/factory/report.ts
 */

import {
  awaitsApproval,
  decisionPending,
  intakeSource,
  isTriageStop,
  outcomeMarker,
  triageStoppedPending,
  type IntakeOutcome,
} from './intake.core.ts';
import { LABEL, normalizeLogin, parseConfig, type FactoryConfig } from './queue.core.ts';
import {
  REPORT_WINDOW_MS,
  renderReport,
  reportDue,
  revertedPrs,
  type MergedPr,
  type ReportData,
  type Waiting,
} from './report.core.ts';
import { reviewRuns, type NamedRun } from './riskGate.core.ts';
import {
  RUN_FIELDS,
  countRounds,
  env,
  findAgentPulls,
  gh,
  ghJson,
  ghLines,
  labeledTimes,
  lastReportAt,
  listComments,
  listFiles,
  listIssues,
  note,
  repo,
  roundTimes,
  searchAgentPulls,
} from './github.ts';

interface SearchItem {
  readonly number: number;
  readonly author: string;
  readonly body: string;
}

const iso = (d: Date): string => `${d.toISOString().slice(0, 19)}Z`;

function search(query: string): SearchItem[] {
  const q = encodeURIComponent(`repo:${repo()} ${query}`);
  return ghLines<SearchItem>(
    `search/issues?q=${q}&per_page=100`,
    '.items[] | {number, author: .user.login, body: (.body // "")}'
  );
}

const WAITING_ORDER: readonly Waiting[] = [
  'handoff',
  'blocked',
  'failed',
  'decision',
  'stopped',
  'approval',
];

function handOff(issue: number, config: FactoryConfig): Waiting | null {
  const comments = listComments(issue);
  if (decisionPending(comments, config)) return 'decision';
  return triageStoppedPending(comments, config) ? 'stopped' : null;
}

function needsYou(config: FactoryConfig): ReportData['needsYou'] {
  const open = listIssues(config);
  const specFor = new Set(open.flatMap((i) => (i.intakeSource === null ? [] : [i.intakeSource])));
  const items = open.flatMap((i): { number: number; why: Waiting }[] => {
    const why: Waiting | null = i.labels.includes(LABEL.handoff)
      ? 'handoff'
      : i.labels.includes(LABEL.blocked)
        ? 'blocked'
        : i.labels.includes(LABEL.failed)
          ? 'failed'
          : awaitsApproval(i)
            ? 'approval'
            : i.labels.includes(LABEL.triaged) && i.intakeSource === null && !specFor.has(i.number)
              ? handOff(i.number, config)
              : null;
    return why === null ? [] : [{ number: i.number, why }];
  });
  return items.sort(
    (a, b) => WAITING_ORDER.indexOf(a.why) - WAITING_ORDER.indexOf(b.why) || a.number - b.number
  );
}

function gather(config: FactoryConfig, now: Date): ReportData {
  const from = new Date(now.getTime() - REPORT_WINDOW_MS);
  const range = `${iso(from)}..${iso(now)}`;
  const inWindow = (at: string): boolean => Date.parse(at) >= from.getTime();
  const by = `author:app/${config.bot.replace(/\[bot\]$/, '')}`;

  const found = findAgentPulls(`is:merged merged:${range}`);
  const merged: MergedPr[] = found.map(({ number: pr, changedLines }) => ({
    number: pr,
    files: listFiles(pr),
    fixRounds: countRounds(pr, LABEL.fixing),
    handedOff: labeledTimes(pr, LABEL.handoff).length > 0,
    outsideCommit: ghLines<string>(
      `repos/${repo()}/pulls/${pr}/commits?per_page=100`,
      '.[].author.login // ""'
    ).some((login) => normalizeLogin(login) !== config.bot),
    changedLines,
  }));
  const touched = searchAgentPulls(`updated:${range}`);
  const countLabeled = (label: string): number =>
    touched.reduce((n, pr) => n + labeledTimes(pr, label).filter(inWindow).length, 0);

  const runs = ghLines<NamedRun>(
    `repos/${repo()}/actions/workflows/factory-worker.yml/runs?created=${encodeURIComponent(range)}&per_page=100`,
    `.workflow_runs[] | ${RUN_FIELDS}`
  );
  const reviews = reviewRuns(runs, now).length;
  const subjects = ghLines<string>(
    `repos/${repo()}/commits?since=${iso(from)}&until=${iso(now)}&per_page=100`,
    '.[].commit.message | split("\\n")[0]'
  );
  const agentPrs = new Set(searchAgentPulls(''));

  const recentComments = ghLines<{ author: string; body: string; createdAt: string }>(
    `repos/${repo()}/issues/comments?since=${iso(from)}&per_page=100`,
    '.[] | {author: .user.login, body: (.body // ""), createdAt: .created_at}'
  ).filter((c) => inWindow(c.createdAt));
  const appComments = recentComments.filter((c) => normalizeLogin(c.author) === config.bot);
  const withMarker = (label: IntakeOutcome): number =>
    appComments.filter((c) => c.body.includes(outcomeMarker(label))).length;
  const isTask = (i: SearchItem): boolean => intakeSource(i.author, i.body, config.bot) !== null;

  return {
    from,
    to: now,
    workerRuns: runs.length - reviews,
    reviewRuns: reviews,
    opened: searchAgentPulls(`created:${range}`).length,
    merged,
    closedUnmerged: searchAgentPulls(`is:closed is:unmerged closed:${range}`).length,
    fixRounds: touched.reduce(
      (n, pr) => n + roundTimes(pr, LABEL.fixing).filter(inWindow).length,
      0
    ),
    handoffs: countLabeled(LABEL.handoff),
    reverted: revertedPrs(subjects, agentPrs),
    intake: {
      questions: withMarker(LABEL.asked),
      triaged: withMarker(LABEL.triaged),
      noise: withMarker(LABEL.noise),
      tasksWritten: search(`is:issue ${by} created:${range}`).filter(isTask).length,
      tasksApproved: search(`is:issue ${by} updated:${range}`)
        .filter(isTask)
        .filter((i) => labeledTimes(i.number, LABEL.queued).some(inWindow)).length,
      stopped: recentComments.filter((c) => isTriageStop(c.author, c.body)).length,
    },
    needsYou: needsYou(config),
  };
}

const config = parseConfig(process.env, env('GITHUB_REPOSITORY_OWNER'));
const now = new Date();
if (process.env.FACTORY_DRY_RUN === 'true') {
  const { title, body } = renderReport(gather(config, now));
  process.stdout.write(`# ${title}\n\n${body}`);
} else if (process.env.FACTORY_FORCE !== 'true' && !reportDue(lastReportAt(), now)) {
  note('The last report is less than 6.5 days old, so no report is posted.');
} else {
  const { title, body } = renderReport(gather(config, now));
  const created = ghJson([
    '-X',
    'POST',
    `repos/${repo()}/issues`,
    '-f',
    `title=${title}`,
    '-f',
    `body=${body}`,
    '-f',
    `labels[]=${LABEL.report}`,
  ]) as { number: number; html_url: string };
  for (const old of listIssues(config, LABEL.report)) {
    if (old.number === created.number) continue;
    gh(['api', '-X', 'PATCH', `repos/${repo()}/issues/${old.number}`, '-f', 'state=closed']);
  }
  note(`Posted the report: ${created.html_url}`);
}
