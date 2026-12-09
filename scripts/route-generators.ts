/**
 * Picks the runner pool for this CI run's generator shards: `self` when the
 * self-hosted `gflt-ci` runners have room for them, `cloud` otherwise. Writes
 * `target=<pool>` to $GITHUB_OUTPUT and the decision to the job summary.
 *
 * A failed job count routes to the cloud. Runs on Node's type stripping, with
 * no install step.
 *
 * Usage: node scripts/route-generators.ts
 */

import { appendFileSync } from 'node:fs';
import { formatSummary, routeGenerators } from './route-generators.core.ts';

const env = process.env;

const decision = await routeGenerators(
  {
    selfHostedCi: env.SELF_HOSTED_CI,
    selfHostedRunners: env.SELF_HOSTED_RUNNERS,
    selfHostedShards: env.SELF_HOSTED_SHARDS,
    eventName: env.GITHUB_EVENT_NAME,
    headRepo: env.HEAD_REPO,
    headRef: env.HEAD_REF,
    repository: env.GITHUB_REPOSITORY,
    runId: env.GITHUB_RUN_ID,
    workflowRef: env.GITHUB_WORKFLOW_REF,
    apiUrl: env.GITHUB_API_URL,
    token: env.GITHUB_TOKEN,
  },
  fetch
);

const summary = formatSummary(decision);
process.stdout.write(summary);
if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `target=${decision.target}\n`);
if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summary);
