import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import type { PullSummary, Review } from './gate.core.ts';

export function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

export const repo = (): string => env('GITHUB_REPOSITORY');
export const runUrl = (): string =>
  `${env('GITHUB_SERVER_URL')}/${repo()}/actions/runs/${env('GITHUB_RUN_ID')}`;

export function parseJson(text: string, source: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch (error) {
    throw new Error(`${source} did not return valid JSON`, { cause: error });
  }
}

export function gh(args: readonly string[]): string {
  return execFileSync('gh', args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

export function git(args: readonly string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}

/** gh prints one JSON value per line with this jq filter, across every page. */
export function ghLines<T>(path: string, filter: string): T[] {
  return gh(['api', '--paginate', path, '--jq', `${filter} | tojson`])
    .split('\n')
    .filter(Boolean)
    .map((line) => parseJson(line, `gh api ${path}`) as T);
}

export function ghJson(args: readonly string[]): unknown {
  return parseJson(gh(['api', ...args]), `gh api ${args.join(' ')}`);
}

export function readIfExists(path: string): string | null {
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

export function note(line: string): void {
  process.stdout.write(`${line}\n`);
  const file = process.env.GITHUB_STEP_SUMMARY;
  if (file) appendFileSync(file, `${line}\n\n`);
}

export function addLabels(issue: number, labels: readonly string[]): void {
  if (labels.length === 0) return;
  gh([
    'api',
    '-X',
    'POST',
    `repos/${repo()}/issues/${issue}/labels`,
    ...labels.flatMap((l) => ['-f', `labels[]=${l}`]),
  ]);
}

export function removeLabel(issue: number, label: string): void {
  const path = `repos/${repo()}/issues/${issue}/labels/${encodeURIComponent(label)}`;
  try {
    execFileSync('gh', ['api', '-X', 'DELETE', path], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    if (!((error as { stderr?: string }).stderr ?? '').includes('HTTP 404')) throw error;
  }
}

export function postComment(issue: number, body: string): void {
  gh(['api', '-X', 'POST', `repos/${repo()}/issues/${issue}/comments`, '-f', `body=${body}`]);
}

/** Every time the label went on, oldest first. */
export function labeledTimes(issue: number, label: string): string[] {
  return ghLines<string>(
    `repos/${repo()}/issues/${issue}/events?per_page=100`,
    `.[] | select(.event == "labeled" and .label.name == ${JSON.stringify(label)}) | .created_at`
  );
}

export function listReviews(pr: number): Review[] {
  return ghLines<Review>(
    `repos/${repo()}/pulls/${pr}/reviews?per_page=100`,
    '.[] | {id, author: (.user.login // ""), state, commitId: (.commit_id // ""), submittedAt: (.submitted_at // "")}'
  );
}

export interface PullDetail extends PullSummary {
  readonly state: string;
  readonly nodeId: string;
}

export function fetchPull(pr: number): PullDetail {
  return ghJson([
    `repos/${repo()}/pulls/${pr}`,
    '--jq',
    '{number, state, nodeId: .node_id, author: .user.login, headRef: .head.ref, headSha: .head.sha, headRepo: (.head.repo.full_name // null), labels: [.labels[].name]}',
  ]) as PullDetail;
}
