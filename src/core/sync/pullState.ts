import type { SyncKind } from './adapters/types';
import type { PullResult } from './poller';
import { resetServedKinds } from './servedKinds';

/**
 * Pull bookkeeping kept apart from the poller so the session store can reset
 * it on sign-out without importing the poller, which reads the session store.
 */
export const pullState: {
  lastIndexUpdatedAt: number;
  listIdOfLastPull: string | undefined;
  inFlight: Promise<PullResult> | null;
  // Bumped by `resetPullState`. `run()` captures the value at call time;
  // if it changes before the run finishes, the run abandons its writes.
  // Prevents a pre-reset pull from re-installing the prior user's
  // `lastIndexUpdatedAt` after sign-out.
  generation: number;
  /** Every local write a pull has in progress, an ended pull's included. Never rejects. */
  writing: Promise<unknown>;
  /** Set while a sign-out wipe runs; no pull starts. */
  held: boolean;
  /** Set while a sign-in merge runs; a pull waits for it. */
  claiming: Promise<unknown> | null;
  /**
   * Kinds whose local items a pull has not queued yet: gated ones that are newly
   * served, and those that a sign-in merge could not read or queue.
   */
  readonly unqueued: Set<SyncKind>;
  /**
   * By id, the layout version that waits for a baseplate that this device does
   * not have, so that a pull need not download the layout to learn that again.
   */
  readonly waitingLayouts: Map<string, { modifiedAt: number; baseplate: string }>;
  /** `missingBaseplates` of the last pull or sign-in merge, kept current while it runs. */
  missingBaseplates: ReadonlySet<string>;
  layoutsInManifest: Readonly<Partial<Record<string, { readonly deletedAt?: number }>>>;
  /** Whether the account answered the last pull, so that `missingBaseplates` is current. */
  hasAnswer: boolean;
  /** Set by the engine while it runs: it sends what a pull put in the outbox. */
  onQueued: (() => void) | null;
  /** Set by the engine while it runs: a pull that works read what waits in the outbox. */
  onCounted: (() => void) | null;
} = {
  lastIndexUpdatedAt: 0,
  listIdOfLastPull: undefined,
  inFlight: null,
  generation: 0,
  writing: Promise.resolve(),
  held: false,
  claiming: null,
  unqueued: new Set(),
  waitingLayouts: new Map(),
  missingBaseplates: new Set(),
  layoutsInManifest: {},
  hasAnswer: false,
  onQueued: null,
  onCounted: null,
};

// Reset on sign-out: without this the next user's first poll would send
// the prior user's `lastIndexUpdatedAt` as `If-Modified-Since`. Bumping
// `generation` also poisons any in-flight `run()` so its late completion
// can't re-install stale state.
export function resetPullState(): void {
  pullState.lastIndexUpdatedAt = 0;
  pullState.listIdOfLastPull = undefined;
  pullState.inFlight = null;
  pullState.generation++;
  pullState.unqueued.clear();
  pullState.waitingLayouts.clear();
  pullState.missingBaseplates = new Set();
  pullState.layoutsInManifest = {};
  pullState.hasAnswer = false;
  resetServedKinds();
}
