/**
 * What GitHub knows about each pull request into main that is open or merged a
 * short time ago, in one GraphQL query. The gate shares a small budget of REST
 * requests with every workflow of the repository, and GraphQL has a budget of
 * its own.
 */

import { ACTIONS_APP_ID, type CheckRun } from './gate.core.ts';
import type { OwnCheck } from './checkRun.ts';
import { env, ghJson, ghLines, repo } from './github.ts';
import {
  MERGED_REVIEW_MS,
  REVIEW_MODE,
  RISK_CHECK,
  type LabelEvent,
  type RiskMark,
  type RiskPull,
} from './riskGate.core.ts';

export const WORKER_FILE = 'factory-worker.yml';
export const RUNNER_REF = 'factory/runner';

const PULLS = `query($owner: String!, $name: String!, $base: String!, $mainFile: String!, $runnerFile: String!) {
  repository(owner: $owner, name: $name) {
    mainFile: object(expression: $mainFile) { oid }
    runnerFile: object(expression: $runnerFile) { oid }
    open: pullRequests(states: OPEN, baseRefName: $base, first: 100, orderBy: {field: UPDATED_AT, direction: DESC}) { nodes { ...pull } }
    merged: pullRequests(states: MERGED, baseRefName: $base, first: 50, orderBy: {field: UPDATED_AT, direction: DESC}) { nodes { ...pull } }
  }
}
fragment pull on PullRequest {
  number isDraft mergedAt headRefName headRefOid
  author { __typename login }
  headRepository { nameWithOwner }
  labels(first: 100) { nodes { name } }
  timelineItems(itemTypes: LABELED_EVENT, last: 100) {
    nodes { ... on LabeledEvent { createdAt actor { __typename login } label { name } } }
  }
  commits(last: 1) { nodes { commit { oid statusCheckRollup { contexts(first: 100) {
    pageInfo { hasNextPage }
    nodes { ... on CheckRun { databaseId name status conclusion title externalId checkSuite { app { databaseId } } } }
  } } } } }
}`;

interface Actor {
  readonly __typename: string;
  readonly login: string;
}

interface CheckNode {
  /** Missing on a commit status, which is not a check. */
  readonly databaseId?: number;
  readonly name: string;
  readonly status: string;
  readonly conclusion: string | null;
  readonly title: string | null;
  readonly externalId: string | null;
  readonly checkSuite: { readonly app: { readonly databaseId: number } | null };
}

interface Nodes<T> {
  readonly nodes: readonly T[];
}

interface LabeledNode {
  readonly createdAt: string;
  readonly actor: Actor | null;
  readonly label: { readonly name: string };
}

interface Commit {
  readonly oid: string;
  readonly statusCheckRollup: {
    readonly contexts: Nodes<CheckNode> & { readonly pageInfo: { readonly hasNextPage: boolean } };
  } | null;
}

interface PullNode {
  readonly number: number;
  readonly isDraft: boolean;
  readonly mergedAt: string | null;
  readonly headRefName: string;
  readonly headRefOid: string;
  readonly author: Actor | null;
  readonly headRepository: { readonly nameWithOwner: string } | null;
  readonly labels: Nodes<{ readonly name: string }>;
  readonly timelineItems: Nodes<LabeledNode>;
  readonly commits: Nodes<{ readonly commit: Commit }>;
}

interface Repository {
  readonly mainFile: { readonly oid: string } | null;
  readonly runnerFile: { readonly oid: string } | null;
  readonly open: Nodes<PullNode>;
  readonly merged: Nodes<PullNode>;
}

type Check = CheckRun & OwnCheck;

export interface PullState extends RiskPull {
  readonly labeled: readonly LabelEvent[];
  readonly checks: readonly CheckRun[];
  /** The Risk review check that the last sweep set on the head commit. */
  readonly shown?: OwnCheck & { readonly mark: RiskMark };
}

export interface RiskState {
  readonly pulls: readonly PullState[];
  /** The worker stops at once when factory/runner has an older worker file than main. */
  readonly runnerCurrent: boolean;
}

/** REST puts `[bot]` after the name of an app, and GraphQL does not. */
const loginOf = (actor: Actor | null): string =>
  actor === null ? '' : `${actor.login}${actor.__typename === 'Bot' ? '[bot]' : ''}`;

function checksOf(pull: PullNode): Check[] {
  const commit = pull.commits.nodes.at(0)?.commit;
  const contexts = commit?.statusCheckRollup?.contexts;
  if (commit?.oid !== pull.headRefOid || contexts?.pageInfo.hasNextPage) {
    return ghLines<Check>(
      `repos/${repo()}/commits/${pull.headRefOid}/check-runs?filter=latest&per_page=100`,
      '.check_runs[] | {id, name, status, conclusion, title: .output.title, externalId: .external_id, appId: .app.id, runAttempt: null}'
    );
  }
  return (contexts?.nodes ?? []).flatMap((node) =>
    node.databaseId === undefined
      ? []
      : {
          id: node.databaseId,
          name: node.name,
          status: node.status.toLowerCase(),
          conclusion: node.conclusion?.toLowerCase() ?? null,
          title: node.title,
          externalId: node.externalId ?? '',
          appId: node.checkSuite.app?.databaseId ?? 0,
          runAttempt: null,
        }
  );
}

/** A job gets an external ID from GitHub, so a job with the name of the check has no mark. */
const isMark = (value: unknown): value is RiskMark =>
  ['none', 'clean', 'findings', 'waits'].some((mark) => mark === value);

/** A review can end after the last hour in which one can start, and its result still counts. */
const isUndecided = (pull: PullNode): boolean =>
  (pull.commits.nodes.at(0)?.commit.statusCheckRollup?.contexts.nodes ?? []).some(
    (node) => node.externalId === 'waits' && node.status !== 'COMPLETED'
  );

export function readRiskState(): RiskState {
  const [owner, name] = repo().split('/');
  const base = env('FACTORY_BASE_REF');
  const file = `.github/workflows/${WORKER_FILE}`;
  const variables = {
    owner,
    name,
    base,
    mainFile: `${base}:${file}`,
    runnerFile: `${RUNNER_REF}:${file}`,
  };
  const fields = Object.entries({ query: PULLS, ...variables });
  const answer = ghJson(['graphql', ...fields.flatMap(([k, v]) => ['-f', `${k}=${v}`])]) as {
    readonly data: { readonly repository: Repository };
  };
  const { mainFile, runnerFile, open, merged } = answer.data.repository;
  // While no PR waits for its review, one can merge before the review starts.
  const since = REVIEW_MODE === 'watch' ? Date.now() - MERGED_REVIEW_MS : Infinity;
  const isExpired = ({ mergedAt }: PullNode): boolean =>
    mergedAt !== null && Date.parse(mergedAt) <= since;
  const late = merged.nodes.filter((pull) => !isExpired(pull) || isUndecided(pull));
  const pulls = [...open.nodes, ...late].map((pull): PullState => {
    // A commit can have more than one run of a check, and the newest one counts.
    const checks = checksOf(pull).sort((a, b) => b.id - a.id);
    const shown = checks.find(
      (c) => c.name === RISK_CHECK && c.appId === ACTIONS_APP_ID && isMark(c.externalId)
    );
    return {
      number: pull.number,
      author: loginOf(pull.author),
      headRef: pull.headRefName,
      headSha: pull.headRefOid,
      headRepo: pull.headRepository?.nameWithOwner ?? null,
      labels: pull.labels.nodes.map((label) => label.name),
      draft: pull.isDraft,
      merged: pull.mergedAt !== null,
      expired: isExpired(pull),
      labeled: pull.timelineItems.nodes.map(({ label, actor, createdAt }) => ({
        label: label.name,
        by: loginOf(actor),
        at: createdAt,
      })),
      checks,
      ...(isMark(shown?.externalId) ? { shown: { ...shown, mark: shown.externalId } } : {}),
    };
  });
  return { pulls, runnerCurrent: mainFile !== null && mainFile.oid === runnerFile?.oid };
}
