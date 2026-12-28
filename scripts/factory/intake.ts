/**
 * Factory intake, run from .github/workflows/factory-intake.yml: one triage of
 * an issue that a person outside the project opened.
 *
 * Usage:
 *   node scripts/factory/intake.ts prompt <issue>    (writes the prompt to GITHUB_OUTPUT)
 *   node scripts/factory/intake.ts publish <issue>   (EXECUTION_FILE: the agent session)
 */

import { randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildTriagePrompt,
  composeSpecBody,
  specLabel,
  isBot,
  outcomeMarker,
  parseSkillDescription,
  parseTriage,
  postedText,
  readTriageSession,
  renderedProblem,
  sessionHadOnlyTriageTools,
  triageKind,
  type IntakeOutcome,
  type SkillEntry,
  type TriageResult,
} from './intake.core.ts';
import {
  LABEL,
  hitUsageLimit,
  holdingLabel,
  isTrustedAuthor,
  parseConfig,
  type FactoryConfig,
  type IssueDetail,
} from './queue.core.ts';
import {
  addLabels,
  closeIssue,
  env,
  fetchDetail,
  gh,
  labeledTimes,
  note,
  parseJson,
  postComment,
  removeLabel,
  renderMarkdown,
  repo,
  swapLabel,
} from './github.ts';

function triageTarget(issue: number, config: FactoryConfig): IssueDetail {
  const detail = fetchDetail(issue, config);
  if (
    detail.state !== 'open' ||
    detail.isPullRequest ||
    isTrustedAuthor(detail.author, config) ||
    (isBot(detail.author) && detail.errorFingerprint === null) ||
    !detail.labels.includes(LABEL.triaging)
  ) {
    throw new Error(`#${issue} is not an open outside or error report marked ${LABEL.triaging}.`);
  }
  return detail;
}

function readSkills(): SkillEntry[] {
  const root = '.claude/skills';
  return readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(root, d.name, 'SKILL.md')))
    .flatMap((d) => {
      const description = parseSkillDescription(
        readFileSync(join(root, d.name, 'SKILL.md'), 'utf8')
      );
      return description === null ? [] : [{ name: d.name, description }];
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function readFeatures(): string[] {
  return readdirSync('src/features', { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}

const askedBefore = (issue: number): boolean => labeledTimes(issue, LABEL.asked).length > 0;

function writePrompt(issue: number, config: FactoryConfig): void {
  const detail = triageTarget(issue, config);
  const prompt = buildTriagePrompt(
    detail,
    { skills: readSkills(), features: readFeatures(), askedBefore: askedBefore(issue) },
    config
  );
  // The report is text from anyone, so a fixed delimiter could end the value early.
  const delimiter = `PROMPT_${randomUUID()}`;
  appendFileSync(env('GITHUB_OUTPUT'), `prompt<<${delimiter}\n${prompt}\n${delimiter}\n`);
  note(`Wrote a triage prompt of ${prompt.length} characters for #${issue}.`);
}

/**
 * The message goes first: a label without its message would strand the report.
 * The triaging label goes last: while an open issue keeps it, the dispatcher
 * finishes a stopped run from the message's marker.
 */
function finish(issue: number, label: IntakeOutcome, message: string): void {
  postComment(issue, `${message}\n\n${outcomeMarker(label)}`);
  addLabels(issue, [label]);
  if (label === LABEL.noise) closeIssue(issue, 'not_planned');
  removeLabel(issue, LABEL.triaging);
}

function publish(issue: number, config: FactoryConfig): void {
  const file = process.env.EXECUTION_FILE ?? '';
  if (file === '' || !existsSync(file)) {
    note(`The triage session left no record, so #${issue} waits for another try.`);
    return;
  }
  const messages = parseJson(readFileSync(file, 'utf8'), 'the execution file');
  if (hitUsageLimit(messages)) {
    swapLabel(issue, LABEL.triaging, LABEL.waiting);
    note(`#${issue} waits, and its triage starts again later.`);
    return;
  }
  const session = readTriageSession(messages);
  if (!sessionHadOnlyTriageTools(session.init)) {
    const tools =
      session.init === null
        ? 'unknown'
        : [...session.init.tools, ...session.init.mcpServers].join(', ');
    throw new Error(`The triage session had tools (${tools}), so nothing it wrote is posted.`);
  }
  if (session.result === null) {
    note(`The triage session gave no answer, so #${issue} waits for another try.`);
    return;
  }

  const current = fetchDetail(issue, config);
  const held = holdingLabel(current.labels);
  if (current.state !== 'open' || held !== null) {
    removeLabel(issue, LABEL.triaging);
    const change = current.state !== 'open' ? 'closed' : `got ${held}`;
    note(`#${issue} ${change} during triage, so nothing is posted.`);
    return;
  }
  const detail = triageTarget(issue, config);
  const maintainer = `@${config.maintainers[0]}`;
  const kind = triageKind(detail);
  const parsed = parseTriage(session.result, askedBefore(issue), repo(), kind);
  const text = postedText(parsed, issue, kind);
  const problem = text === null ? null : renderedProblem(renderMarkdown(text), repo());
  const result: TriageResult = problem === null ? parsed : { status: 'invalid', reason: problem };
  switch (result.status) {
    case 'spec': {
      const created = parseJson(
        gh([
          'api',
          '-X',
          'POST',
          `repos/${repo()}/issues`,
          '-f',
          `title=${result.title}`,
          '-f',
          `body=${composeSpecBody(result.body, issue, kind)}`,
          '-f',
          `labels[]=${specLabel(kind)}`,
        ]),
        'gh api issues'
      ) as { number: number };
      finish(
        issue,
        LABEL.triaged,
        kind === 'error'
          ? `I wrote this error up as task #${created.number}, and the factory queued it.`
          : `Thanks for the report. I wrote it up as task #${created.number}. A maintainer reviews the task before any work starts.`
      );
      note(`${kind === 'error' ? 'Queued' : 'Proposed'} #${created.number} for #${issue}.`);
      return;
    }
    case 'question':
      finish(
        issue,
        LABEL.asked,
        `@${detail.author} Thanks for the report. I have one question before I can write it up as a task.\n\n${result.question}`
      );
      note(`Asked the reporter of #${issue} a question.`);
      return;
    case 'decision':
      finish(
        issue,
        LABEL.triaged,
        `${maintainer} This ${kind === 'error' ? 'error' : 'report'} needs your decision before the factory can take it.\n\n${result.reason}`
      );
      note(`#${issue} needs a decision.`);
      return;
    case 'noise':
      finish(
        issue,
        LABEL.noise,
        `I close this error report, because it shows no fault that a change to the app can fix.\n\n${result.reason}`
      );
      note(`Closed #${issue} as noise.`);
      return;
    // The label stays, so the dispatcher clears it as stale and triages again,
    // up to MAX_TRIAGE_ATTEMPTS. The answer goes to the log only, because the
    // step summary renders Markdown. JSON keeps it on one line, so its text
    // cannot start a line with a workflow command.
    case 'invalid':
      note(
        `The triage answer for #${issue} failed a check, so #${issue} waits for another try. ${result.reason}`
      );
      process.stdout.write(`The answer: ${JSON.stringify(session.result)}\n`);
      return;
  }
}

const [command, arg] = process.argv.slice(2) as [string | undefined, string | undefined];
const config = parseConfig(process.env, env('GITHUB_REPOSITORY_OWNER'));
const issue = Number(arg);
if (!Number.isInteger(issue) || issue <= 0) throw new Error(`Not an issue number: ${arg ?? ''}`);
switch (command) {
  case 'prompt':
    writePrompt(issue, config);
    break;
  case 'publish':
    publish(issue, config);
    break;
  default:
    throw new Error(`Unknown command: ${command ?? ''}`);
}
