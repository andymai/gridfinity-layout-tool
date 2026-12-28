import { gh, note, repo } from './github.ts';
import type { ShownCheck } from './riskGate.core.ts';

export interface OwnCheck {
  readonly id: number;
  readonly status: string;
  readonly conclusion: string | null;
  readonly title: string | null;
  readonly externalId?: string;
}

export const isShown = (
  latest: OwnCheck | undefined,
  check: ShownCheck,
  externalId?: string
): boolean =>
  latest !== undefined &&
  latest.status === (check.conclusion === null ? 'in_progress' : 'completed') &&
  latest.conclusion === check.conclusion &&
  latest.title === check.title &&
  latest.externalId === externalId;

/**
 * Updates the check in place. A second run with the same name would leave the
 * ruleset to choose between two answers for one commit.
 */
export function upsertCheck(
  name: string,
  sha: string,
  latest: OwnCheck | undefined,
  check: ShownCheck,
  externalId?: string
): void {
  if (isShown(latest, check, externalId)) return;
  const status = check.conclusion === null ? 'in_progress' : 'completed';
  const fields = [
    ...['-f', `status=${status}`],
    ...(check.conclusion === null ? [] : ['-f', `conclusion=${check.conclusion}`]),
    ...(externalId === undefined ? [] : ['-f', `external_id=${externalId}`]),
    ...['-f', `output[title]=${check.title}`],
    ...['-f', `output[summary]=${check.summary}`],
  ];
  if (latest !== undefined) {
    try {
      gh(['api', '-X', 'PATCH', `repos/${repo()}/check-runs/${latest.id}`, ...fields]);
      return;
    } catch {
      note(`Could not update check run ${latest.id}, so the gate adds a new one.`);
    }
  }
  gh([
    ...['api', '-X', 'POST', `repos/${repo()}/check-runs`],
    ...['-f', `name=${name}`, '-f', `head_sha=${sha}`, ...fields],
  ]);
}
