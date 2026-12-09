export type Target = 'self' | 'cloud';

export interface RouteInput {
  selfHostedCi?: string;
  selfHostedRunners?: string;
  selfHostedShards?: string;
  eventName?: string;
  headRepo?: string;
  headRef?: string;
  repository?: string;
  runId?: string;
  workflowRef?: string;
  apiUrl?: string;
  token?: string;
}

export interface RouteDecision {
  target: Target;
  reason: string;
  /** Unfinished `gflt-ci` jobs in other runs, or null when the route never counted them. */
  busy: number | null;
  runners: number;
  shards: number;
}

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export const RUNNER_LABEL = 'gflt-ci';
/** The factory worker's branches hold agent code, which must not run on a persistent machine. */
export const FACTORY_BRANCH_PREFIX = 'daiku/';
const DEFAULT_RUNNERS = 2;
const DEFAULT_SHARDS = 2;
const PER_PAGE = 100;
const MAX_PAGES = 10;
const REQUEST_TIMEOUT_MS = 15_000;

export function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || !/^\s*\d+\s*$/.test(raw)) return fallback;
  const value = Number.parseInt(raw, 10);
  return value > 0 ? value : fallback;
}

export function workflowFile(workflowRef: string | undefined): string {
  const match = /\.github\/workflows\/([^/@]+)@/.exec(workflowRef ?? '');
  if (!match) throw new Error(`cannot read the workflow file from "${workflowRef ?? ''}"`);
  return match[1];
}

function arrayField(body: unknown, key: string, url: string): unknown[] {
  const value: unknown =
    typeof body === 'object' && body !== null ? Reflect.get(body, key) : undefined;
  if (!Array.isArray(value)) throw new Error(`${url}: the response has no "${key}" array`);
  return value;
}

async function listAll(
  get: (url: string) => Promise<unknown>,
  url: string,
  key: string
): Promise<unknown[]> {
  const items: unknown[] = [];
  const sep = url.includes('?') ? '&' : '?';
  for (let page = 1; page <= MAX_PAGES; page++) {
    const pageUrl = `${url}${sep}per_page=${PER_PAGE}&page=${page}`;
    const batch = arrayField(await get(pageUrl), key, pageUrl);
    items.push(...batch);
    if (batch.length < PER_PAGE) return items;
  }
  throw new Error(`${url}: more than ${MAX_PAGES} pages`);
}

function runId(run: unknown): number {
  const id: unknown = typeof run === 'object' && run !== null ? Reflect.get(run, 'id') : undefined;
  if (typeof id !== 'number') throw new Error('a workflow run has no numeric id');
  return id;
}

function isBusyRunnerJob(job: unknown): boolean {
  if (typeof job !== 'object' || job === null) return false;
  const status: unknown = Reflect.get(job, 'status');
  const labels: unknown = Reflect.get(job, 'labels');
  return status !== 'completed' && Array.isArray(labels) && labels.includes(RUNNER_LABEL);
}

/**
 * Counts this workflow's unfinished `gflt-ci` jobs in every run but `ownRunId`.
 * Only ci.yml asks for these runners, and listing one workflow's runs keeps the
 * call count low against the GITHUB_TOKEN limit of 1,000 requests per hour.
 */
export async function countBusyJobs(options: {
  fetch: Fetch;
  apiUrl: string;
  token: string;
  repository: string;
  workflow: string;
  ownRunId: string;
}): Promise<number> {
  const { fetch, apiUrl, token, repository, workflow, ownRunId } = options;
  const get = async (url: string): Promise<unknown> => {
    const res = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'gflt-ci-route',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    return res.json();
  };

  const runsUrl = `${apiUrl}/repos/${repository}/actions/workflows/${encodeURIComponent(workflow)}/runs`;
  // A run can change status between the two listings, so it is keyed by id.
  const runIds = new Set<number>();
  for (const status of ['in_progress', 'queued']) {
    for (const run of await listAll(get, `${runsUrl}?status=${status}`, 'workflow_runs')) {
      runIds.add(runId(run));
    }
  }
  runIds.delete(Number(ownRunId));

  let busy = 0;
  for (const id of runIds) {
    const jobs = await listAll(
      get,
      `${apiUrl}/repos/${repository}/actions/runs/${id}/jobs`,
      'jobs'
    );
    busy += jobs.filter(isBusyRunnerJob).length;
  }
  return busy;
}

export async function routeGenerators(input: RouteInput, fetch: Fetch): Promise<RouteDecision> {
  const runners = parsePositiveInt(input.selfHostedRunners, DEFAULT_RUNNERS);
  const shards = parsePositiveInt(input.selfHostedShards, DEFAULT_SHARDS);
  const cloud = (reason: string, busy: number | null = null): RouteDecision => ({
    target: 'cloud',
    reason,
    busy,
    runners,
    shards,
  });

  if (input.selfHostedCi !== 'true') return cloud('SELF_HOSTED_CI is not true');
  if (input.eventName !== 'pull_request') return cloud('not a pull request');
  const repository = input.repository;
  if (!repository || input.headRepo !== repository) {
    return cloud('the pull request comes from a fork');
  }
  if (input.headRef?.startsWith(FACTORY_BRANCH_PREFIX)) {
    return cloud('the pull request comes from the factory worker');
  }

  let busy: number;
  try {
    busy = await countBusyJobs({
      fetch,
      apiUrl: input.apiUrl ?? 'https://api.github.com',
      token: input.token ?? '',
      repository,
      workflow: workflowFile(input.workflowRef),
      ownRunId: input.runId ?? '',
    });
  } catch (error) {
    return cloud(`the job count failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  if (busy + shards <= runners) {
    return { target: 'self', reason: 'the runners have room', busy, runners, shards };
  }
  return cloud('the runners are full', busy);
}

export function formatSummary(decision: RouteDecision): string {
  const pool = decision.target === 'self' ? 'self-hosted (Mac mini)' : 'cloud';
  return [
    `### Generator shards: ${pool}`,
    '',
    `- Reason: ${decision.reason}`,
    `- Busy \`${RUNNER_LABEL}\` jobs in other runs: ${decision.busy ?? 'not counted'}`,
    `- Runners: ${decision.runners}`,
    `- Shards this run needs: ${decision.shards}`,
    '',
  ].join('\n');
}
