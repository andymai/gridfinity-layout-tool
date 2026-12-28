export const REPORT_WORKFLOW = 'factory-report.yml';
const DAY_MS = 24 * 60 * 60_000;
export const REPORT_WINDOW_MS = 7 * DAY_MS;
/** The Monday cron and the dispatcher both start the report, so either one may run first. */
export const REPORT_MIN_GAP_MS = REPORT_WINDOW_MS - DAY_MS / 2;

export type Tier = 'dark' | 'lit' | 'litPlan' | 'other';

const PLAN_PATHS: readonly RegExp[] = [
  /^api\/auth\//,
  /^api\/oauth\//,
  /^api\/sync\//,
  /^api\/share/,
  /^api\/kofi-webhook/,
  /^src\/core\/cqrs\//,
  /^src\/core\/storage\//,
  /^src\/features\/generation\//,
  /^\.github\//,
  /^\.claude\//,
  /^scripts\/doc-budget\.json$/,
  /(^|\/)__snapshots__\//,
  /\.snap$/,
];
const LIT_PATHS: readonly RegExp[] = [/^src\/features\//, /^src\/shell\//, /^src\/design-system\//];
const isTest = (path: string): boolean => /\.test\.tsx?$/.test(path) || path.startsWith('e2e/');
const isDoc = (path: string): boolean => path.endsWith('.md') || path.startsWith('docs/');

export function tierOf(files: readonly string[]): Tier {
  if (files.some((f) => PLAN_PATHS.some((r) => r.test(f)))) return 'litPlan';
  const code = files.filter((f) => !isTest(f) && !isDoc(f));
  if (code.some((f) => LIT_PATHS.some((r) => r.test(f)))) return 'lit';
  return code.length === 0 ? 'dark' : 'other';
}

export function reportDue(lastReportAt: string | null, now: Date): boolean {
  return lastReportAt === null || now.getTime() - Date.parse(lastReportAt) >= REPORT_MIN_GAP_MS;
}

/**
 * A revert commit's subject quotes the reverted squash subject, which ends in
 * its PR number. A squash subject ends in its own PR number too, so a revert
 * PR's number is dropped before the search.
 */
export function revertedPrs(subjects: readonly string[], agentPrs: ReadonlySet<number>): number[] {
  const reverted = subjects
    .filter((s) => /^revert\b/i.test(s))
    .map((s) => s.replace(/\s*\(#\d+\)\s*$/, ''))
    .flatMap((s) => [...s.matchAll(/#(\d+)/g)].map((m) => Number(m[1])))
    .filter((n) => agentPrs.has(n));
  return [...new Set(reverted)].sort((a, b) => a - b);
}

export interface MergedPr {
  readonly number: number;
  readonly files: readonly string[];
  readonly fixRounds: number;
  readonly handedOff: boolean;
  /** A commit that the factory App did not author, a commit with no linked account included. */
  readonly outsideCommit: boolean;
  readonly changedLines: number;
}

/** The aim for a task is below 150 changed lines, and 400 is its maximum. */
const SIZES: readonly { readonly name: string; readonly holds: (lines: number) => boolean }[] = [
  { name: 'Below 150', holds: (lines) => lines < 150 },
  { name: '150 to 400', holds: (lines) => lines >= 150 && lines <= 400 },
  { name: 'Above 400', holds: (lines) => lines > 400 },
];

export type Waiting = 'handoff' | 'blocked' | 'failed' | 'decision' | 'stopped' | 'approval';

export interface ReportData {
  readonly from: Date;
  readonly to: Date;
  readonly workerRuns: number;
  readonly opened: number;
  readonly merged: readonly MergedPr[];
  readonly closedUnmerged: number;
  readonly fixRounds: number;
  readonly handoffs: number;
  readonly reverted: readonly number[];
  readonly intake: {
    readonly questions: number;
    readonly triaged: number;
    readonly noise: number;
    readonly tasksWritten: number;
    readonly tasksApproved: number;
    readonly stopped: number;
  };
  readonly needsYou: readonly { readonly number: number; readonly why: Waiting }[];
}

const WHY: Readonly<Record<Waiting, string>> = {
  handoff: 'the factory handed this PR to you.',
  blocked: 'the agent asked a question and stopped.',
  failed: 'the worker stopped without a PR.',
  decision: 'intake asks for your decision.',
  stopped: 'triage stopped with no result, so no task exists.',
  approval: 'this intake task waits for your 👍.',
};

const TIER_NAME: Readonly<Record<Tier, string>> = {
  dark: 'Dark',
  lit: 'Lit',
  litPlan: 'Lit + plan',
  other: 'Other',
};

const day = (d: Date): string => d.toISOString().slice(0, 10);

const table = (rows: readonly (readonly [string, string | number])[]): string[] => [
  '| Item | Count |',
  '| --- | ---: |',
  ...rows.map(([item, count]) => `| ${item} | ${count} |`),
];

export function renderReport(d: ReportData): { title: string; body: string } {
  const firstPass = d.merged.filter((pr) => pr.fixRounds === 0).length;
  const factoryOnly = d.merged.filter((pr) => !pr.outsideCommit).length;
  const tiers = (['dark', 'lit', 'litPlan', 'other'] as const).map((tier) => {
    const prs = d.merged.filter((pr) => tierOf(pr.files) === tier);
    return `| ${TIER_NAME[tier]} | ${prs.length} | ${prs.filter((pr) => pr.fixRounds === 0).length} | ${prs.filter((pr) => pr.outsideCommit).length} | ${prs.filter((pr) => pr.handedOff).length} |`;
  });
  const sizes = SIZES.map(({ name, holds }) => {
    const prs = d.merged.filter((pr) => holds(pr.changedLines));
    const first = prs.filter((pr) => pr.fixRounds === 0).length;
    const share = prs.length === 0 ? '-' : `${Math.round((100 * first) / prs.length)}%`;
    return `| ${name} | ${prs.length} | ${first} | ${share} | ${prs.filter((pr) => pr.outsideCommit).length} |`;
  });
  const lines = [
    `Factory activity from ${day(d.from)} to ${day(d.to)} (UTC). The next report closes this issue.`,
    '',
    '### Needs you',
    '',
    ...(d.needsYou.length === 0
      ? ['Nothing waits for you.']
      : d.needsYou.map((item) => `- [ ] #${item.number}: ${WHY[item.why]}`)),
    '',
    '### Worker',
    '',
    ...table([
      ['Worker runs', d.workerRuns],
      ['Agent PRs opened', d.opened],
      ['Agent PRs merged', d.merged.length],
      ['Merged with no fix round', `${firstPass} of ${d.merged.length}`],
      ['Merged with factory commits only', `${factoryOnly} of ${d.merged.length}`],
      ['Fix rounds started', d.fixRounds],
      ['PRs handed off', d.handoffs],
      ['Agent PRs closed with no merge', d.closedUnmerged],
      ['Agent PRs reverted', d.reverted.length],
    ]),
    ...(d.reverted.length === 0
      ? []
      : ['', `Reverted: ${d.reverted.map((n) => `#${n}`).join(', ')}.`]),
    '',
    '### Merged agent PRs by size',
    '',
    '| Changed lines | Merged | No fix round | Share | Outside commit |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...sizes,
    '',
    '### Merged agent PRs by tier',
    '',
    '| Tier | Merged | No fix round | Outside commit | Handed off |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...tiers,
    '',
    'Dark: docs and tests only. Lit: `src/features`, `src/shell`, and `src/design-system`. Lit + plan: auth, sync, share, Ko-fi, CQRS, storage, generation, `.github`, `.claude`, the doc budget, and snapshots. A PR takes the highest tier of its files. A test or doc file outside the lit + plan paths is dark. An outside commit is one that the factory did not author.',
    ...(d.merged.length === 0
      ? []
      : [
          '',
          ...d.merged.map(
            (pr) =>
              `- #${pr.number}: ${TIER_NAME[tierOf(pr.files)].toLowerCase()}, ${pr.fixRounds === 1 ? '1 fix round' : `${pr.fixRounds} fix rounds`}${pr.outsideCommit ? ', outside commit' : ''}${pr.handedOff ? ', handed off' : ''}.`
          ),
        ]),
    '',
    '### Intake',
    '',
    ...table([
      ['Reports triaged', d.intake.questions + d.intake.triaged + d.intake.noise],
      ['Tasks written', d.intake.tasksWritten],
      ['Questions to reporters', d.intake.questions],
      ['Reports sent to a maintainer', Math.max(0, d.intake.triaged - d.intake.tasksWritten)],
      ['Errors closed as noise', d.intake.noise],
      ['Intake tasks approved', d.intake.tasksApproved],
      ['Triage stopped with no result', d.intake.stopped],
    ]),
  ];
  return { title: `Factory report: ${day(d.from)} to ${day(d.to)}`, body: `${lines.join('\n')}\n` };
}
