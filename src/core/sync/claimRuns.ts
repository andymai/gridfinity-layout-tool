import type { ClaimResult } from './claim';
import { pullState } from './pullState';

/**
 * The sign-in merges in flight. Kept apart from `claim.ts`, because the session
 * store and the sign-out need only {@link cancelClaims}, and the app loads both
 * at its start.
 */
interface ClaimRun {
  readonly promise: Promise<ClaimResult>;
  /** Stop the claim; settles once a write it had in progress has landed. */
  cancel(): Promise<void>;
}

export const inFlightByUser = new Map<string, ClaimRun>();
/**
 * Every cancelled claim's write in progress and the cleanup run after it, so
 * a later cancel or claim waits for them too. Never rejects.
 */
let cancelling: Promise<void> = Promise.resolve();

/**
 * Stop every claim in flight before its next local write or queued push, and
 * settle once any write they had in progress has landed and `cleanup` has run.
 * Awaited before local data is wiped or another account's claim starts: a
 * claim resuming from a fetch, or finishing a write, would otherwise put the
 * prior account's items back. The next claim waits for `cleanup` too, so a
 * clear passed here cannot delete what that claim queues. A claim waiting on
 * the network is not waited for.
 */
export function cancelClaims(cleanup?: () => Promise<void>): Promise<void> {
  const writes = [...inFlightByUser.values()].map((run) => run.cancel());
  inFlightByUser.clear();
  pullState.claiming = null;
  const settled = Promise.all([cancelling, ...writes]).then(() => cleanup?.());
  cancelling = settled.catch(() => undefined);
  return settled;
}

export function __resetForTests(): void {
  inFlightByUser.clear();
  pullState.claiming = null;
  cancelling = Promise.resolve();
}
