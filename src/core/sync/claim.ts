import { PAYLOAD_KEY } from './payloadKey';
import { apiFetch } from './apiFetch';
import { enqueue as outboxEnqueue, clearAll as outboxClearAll } from './outbox';
import { isKindServed, noteServedKinds } from './servedKinds';
import { isCountedKind } from './localItems';
import { useSyncStatusStore } from './status';
import { createLogger } from '@/core/logger';
import { runDataClear } from '@/core/storage';
import { LAST_SIGNED_IN_USER_KEY } from '@/core/storage/storageKeys';
import { wipeLocal } from './wipeLocal';
import type { SyncAdapter, SyncAdapters, SyncKind, SyncableItem } from './adapters/types';

const log = createLogger('SyncClaim');

export type AccountMismatchChoice = 'merge' | 'discard';
export type AccountMismatchPrompt = (input: {
  localCount: number;
  newUserId: string;
  newAccountLabel: string;
}) => Promise<AccountMismatchChoice>;

export type ClaimResult =
  | { status: 'merged'; pulled: number; pushed: number }
  | { status: 'discarded' }
  /** Edits of the earlier account can still be queued, so nothing may sync. */
  | { status: 'discard-failed' }
  | { status: 'unauthorized' }
  | { status: 'error'; message?: string }
  | { status: 'cancelled' };

interface ClaimContext {
  adapters: SyncAdapters;
  userId: string;
  /** Display label for the new account (typically email). */
  newAccountLabel: string;
  /** UI hook for the account-mismatch prompt. Required only if local
   *  items might exist when a different user signs in. */
  promptAccountMismatch: AccountMismatchPrompt;
}

interface IndexEntry {
  modifiedAt: number;
  sizeBytes: number;
  deletedAt?: number;
}

// Indexed by SyncKind so the merge loop can read a kind's entries without a
// per-kind branch. Every kind is optional: a manifest from a server predating
// that key omits it, and the loop falls back to an empty record.
type ManifestResponse = Partial<Record<SyncKind, Record<string, IndexEntry>>> & {
  indexUpdatedAt: number;
};

interface ItemFetchResponse {
  envelope: {
    layout?: unknown;
    design?: unknown;
    baseplate?: unknown;
    designVersion?: unknown;
    folder?: unknown;
    cutoutItem?: unknown;
    cutoutFolder?: unknown;
    settings?: unknown;
    modifiedAt: number;
    schemaVersion: number;
  };
}

/** Stops a cancelled claim at its next local write or queued push. */
class ClaimCancelled extends Error {}

/**
 * Every local write or queued push a claim makes goes through `write`, which
 * refuses once the claim is cancelled and records the one in progress, so a
 * cancel can wait for it to land before anything is wiped.
 */
interface ClaimGuard {
  readonly cancelled: boolean;
  check(): void;
  write<T>(op: () => Promise<T>): Promise<T>;
}

interface ClaimRun {
  readonly promise: Promise<ClaimResult>;
  /** Stop the claim; settles once a write it had in progress has landed. */
  cancel(): Promise<void>;
}

const inFlightByUser = new Map<string, ClaimRun>();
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
  const settled = Promise.all([cancelling, ...writes]).then(() => cleanup?.());
  cancelling = settled.catch(() => undefined);
  return settled;
}

/**
 * Merge local + cloud state once at sign-in. Single-flight per userId:
 * concurrent callers for the same user (auth flip + visibility refresh
 * racing) await the same run, but a different userId starts a fresh run
 * — preventing a fast sign-out / sign-in-as-other-user from coalescing
 * under the prior account's context.
 *
 * Idempotent re-run: a second invocation against an already-merged
 * device hits all three diff cases as no-ops and resolves with a
 * `merged` result whose pushed/pulled counts are 0.
 */
export async function runClaim(ctx: ClaimContext): Promise<ClaimResult> {
  const existing = inFlightByUser.get(ctx.userId);
  if (existing) return existing.promise;
  const earlier = cancelClaims();
  let cancelled = false;
  let writing: Promise<unknown> = Promise.resolve();
  const guard: ClaimGuard = {
    get cancelled() {
      return cancelled;
    },
    check() {
      if (cancelled) throw new ClaimCancelled();
    },
    async write(op) {
      guard.check();
      const pending = Promise.resolve(op());
      writing = pending.catch(() => undefined);
      return pending;
    },
  };
  const promise = earlier
    .then(() => execute(ctx, guard))
    .finally(() => {
      if (inFlightByUser.get(ctx.userId)?.promise === promise) inFlightByUser.delete(ctx.userId);
    });
  inFlightByUser.set(ctx.userId, {
    promise,
    cancel: () => {
      cancelled = true;
      return writing.then(() => undefined);
    },
  });
  return promise;
}

export function __resetForTests(): void {
  inFlightByUser.clear();
  cancelling = Promise.resolve();
}

async function execute(ctx: ClaimContext, guard: ClaimGuard): Promise<ClaimResult> {
  const status = useSyncStatusStore.getState();
  try {
    guard.check();
    status.beginSync();
    return await executeInner(ctx, guard);
  } catch (e) {
    // Once cancelled, the status belongs to the teardown that reset it or the
    // claim that replaced this one, even after that claim has finished. A
    // write already running at the cancel can still fail with its own error.
    if (guard.cancelled) return { status: 'cancelled' };
    status.reportError(e instanceof Error ? e.message : 'claim failed');
    return { status: 'error', message: e instanceof Error ? e.message : undefined };
  }
}

async function executeInner(ctx: ClaimContext, guard: ClaimGuard): Promise<ClaimResult> {
  // Keyed by kind rather than one binding per kind: every step below iterates
  // this, so adding a SyncKind cannot silently skip the claim.
  const kinds = Object.keys(ctx.adapters) as SyncKind[];
  const local = {} as Record<SyncKind, SyncableItem[]>;
  for (const kind of kinds) local[kind] = await ctx.adapters[kind].list();

  const localCount = kinds
    .filter(isCountedKind)
    .reduce((total, kind) => total + local[kind].length, 0);
  const lastUserId = readLastSignedInUserId();
  const accountMismatch = lastUserId !== null && lastUserId !== ctx.userId && localCount > 0;
  if (accountMismatch) {
    guard.check();
    const choice = await ctx.promptAccountMismatch({
      localCount,
      newUserId: ctx.userId,
      newAccountLabel: ctx.newAccountLabel,
    });
    guard.check();
    if (choice === 'discard') {
      // One write, so a cancel waits for all of it: halfway, the page shows
      // what storage lost. The next start claims for whoever is signed in then.
      try {
        await guard.write(() =>
          runDataClear(async () => {
            // Clear the outbox FIRST: if wipeLocal succeeds but clearOutbox
            // throws (IDB failure), the prior user's pending pushes survive
            // and would drain under the new account once the engine starts.
            // Reverse order makes the failure safe — clearing the outbox is
            // the only step that gates cross-account leakage.
            await outboxClearAll();
            await wipeLocal(ctx.adapters);
            clearLastSignedInUserId();
          })
        );
      } catch (error: unknown) {
        if (error instanceof ClaimCancelled) throw error;
        log.warn('The discard failed', { error: String(error) });
        return { status: 'discard-failed' };
      }
      return { status: 'discarded' };
    }
  }

  const manifest = await fetchManifest();
  guard.check();
  if (manifest === null) {
    persistLastSignedInUserId(ctx.userId);
    useSyncStatusStore.getState().reportOffline('manifest fetch failed during claim');
    return { status: 'error', message: 'manifest fetch failed' };
  }
  if (manifest === 'unauthorized') {
    // Persist on 401 too: a transient cookie-propagation race shouldn't
    // make the next retry re-prompt the same user as a "different account".
    persistLastSignedInUserId(ctx.userId);
    useSyncStatusStore.getState().reportError('unauthorized during claim');
    return { status: 'unauthorized' };
  }

  let pulled = 0;
  let pushed = 0;
  noteServedKinds(manifest);
  for (const kind of kinds) {
    // A gated kind the manifest leaves out is switched off on the server: the
    // poller claims it once the manifest lists it.
    if (!isKindServed(kind)) continue;
    // `?? {}` covers a manifest predating this kind's key (schema skew).
    const counts = await mergeKind(
      ctx.adapters[kind],
      kind,
      local[kind],
      manifest[kind] ?? {},
      guard
    );
    pulled += counts.pulled;
    pushed += counts.pushed;
  }

  guard.check();
  persistLastSignedInUserId(ctx.userId);
  // Not a complete pull: the merge can skip a download that failed. The
  // poller's next complete pull records it.
  useSyncStatusStore.getState().succeed();

  return {
    status: 'merged',
    pulled,
    pushed,
  };
}

function envelopePayload(kind: SyncKind, fetched: ItemFetchResponse): unknown {
  return fetched.envelope[PAYLOAD_KEY[kind]];
}

interface MergeCounts {
  pulled: number;
  pushed: number;
}

async function mergeKind(
  adapter: SyncAdapter,
  kind: SyncKind,
  local: SyncableItem[],
  remote: Record<string, IndexEntry>,
  guard: ClaimGuard
): Promise<MergeCounts> {
  const localById = new Map<string, SyncableItem>();
  for (const item of local) localById.set(item.id, item);

  let pulled = 0;
  let pushed = 0;

  for (const [id, entry] of Object.entries(remote)) {
    const localItem = localById.get(id);

    if (entry.deletedAt !== undefined) {
      if (localItem && localItem.modifiedAt < entry.deletedAt) {
        await guard.write(() => adapter.applyRemoteDelete(id));
        pulled++;
      } else if (localItem) {
        // Local edit is newer than a remote tombstone — the user
        // deleted on another device and then re-edited here.
        // Resurrect it by pushing; without this, the only-local loop
        // below skips the push (because the id is in `remote`) and
        // the local edit never reaches cloud.
        await guard.write(() =>
          outboxEnqueue({ kind, id, modifiedAt: localItem.modifiedAt, op: 'put' })
        );
        pushed++;
      }
      continue;
    }

    if (!localItem) {
      const fetched = await fetchEnvelope(kind, id);
      if (fetched) {
        const payload = envelopePayload(kind, fetched);
        if (payload !== undefined) {
          await guard.write(() =>
            adapter.applyRemote({
              id,
              payload,
              modifiedAt: fetched.envelope.modifiedAt,
              schemaVersion: fetched.envelope.schemaVersion,
            })
          );
          pulled++;
        }
      }
      continue;
    }

    if (localItem.modifiedAt < entry.modifiedAt) {
      const fetched = await fetchEnvelope(kind, id);
      if (fetched) {
        const payload = envelopePayload(kind, fetched);
        if (payload !== undefined) {
          await guard.write(() =>
            adapter.applyRemote({
              id,
              payload,
              modifiedAt: fetched.envelope.modifiedAt,
              schemaVersion: fetched.envelope.schemaVersion,
            })
          );
          pulled++;
        }
      }
      continue;
    }

    if (localItem.modifiedAt > entry.modifiedAt) {
      await guard.write(() =>
        outboxEnqueue({ kind, id, modifiedAt: localItem.modifiedAt, op: 'put' })
      );
      pushed++;
    }
  }

  for (const item of local) {
    // hasOwn (not `in`) so an id like "constructor" or "toString" can't
    // be falsely treated as present via Object.prototype.
    if (Object.hasOwn(remote, item.id)) continue;
    await guard.write(() =>
      outboxEnqueue({ kind, id: item.id, modifiedAt: item.modifiedAt, op: 'put' })
    );
    pushed++;
  }

  return { pulled, pushed };
}

async function fetchManifest(): Promise<ManifestResponse | null | 'unauthorized'> {
  let res: Response;
  try {
    res = await apiFetch('/api/sync/manifest');
  } catch {
    return null;
  }
  if (res.status === 401) return 'unauthorized';
  if (!res.ok) return null;
  try {
    return (await res.json()) as ManifestResponse;
  } catch {
    return null;
  }
}

async function fetchEnvelope(kind: SyncKind, id: string): Promise<ItemFetchResponse | null> {
  let res: Response;
  try {
    res = await apiFetch(`/api/sync/${kind}/${id}`);
  } catch {
    return null;
  }
  if (!res.ok) return null;
  try {
    return (await res.json()) as ItemFetchResponse;
  } catch {
    return null;
  }
}

function readLastSignedInUserId(): string | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return localStorage.getItem(LAST_SIGNED_IN_USER_KEY);
  } catch {
    return null;
  }
}

export function persistLastSignedInUserId(userId: string): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LAST_SIGNED_IN_USER_KEY, userId);
  } catch {
    /* private mode / quota — silent. The mismatch guard becomes
       permissive in this case (no last user → silent claim). */
  }
}

export function clearLastSignedInUserId(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(LAST_SIGNED_IN_USER_KEY);
  } catch {
    /* same caveat as persist */
  }
}
