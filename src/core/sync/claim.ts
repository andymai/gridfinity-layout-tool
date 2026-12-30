import { PAYLOAD_KEY } from './payloadKey';
import { deletesLast } from './deletesLast';
import { apiFetch } from './apiFetch';
import { cancelClaims, inFlightByUser } from './claimRuns';
import { listen } from './engine';
import {
  discardDeletesOfNoAccount,
  enqueueUnlessNewer,
  getAll,
  isDeleteQueued,
} from '@/core/sync/outbox';
import { dropOutdatedDeletes, holdDeletes } from './outdatedDeletes';
import { GATED_KINDS, UNGATED_PULL_ORDER, isKindServed, noteServedKinds } from './servedKinds';
import { isCountedKind } from './localItems';
import { useSyncStatusStore } from './status';
import {
  MAX_FAILURES_IN_A_ROW,
  awaitedBaseplate,
  countFailure,
  openGaps,
  reportLocalFailure,
} from './localFailure';
import type { Gaps } from './localFailure';
import { pullState } from './pullState';
import { createLogger } from '@/core/logger';
import { extractErrorMessage } from '@/core/storage/errorUtils';
import { ClearRefusedError } from '@/core/storage/dataCleared';
import { persistLastSignedInUserId, readLastSignedInUserId } from './lastSignedInUser';
import { settleProvisionalDeletes } from '@/core/sync/provisionalDeletes';
import { runWipe } from './wipeLocal';
import { yieldsToAccount } from '@/core/sync/yieldsToAccount';
import { accountHeader, askWhoIsSignedIn, isForOtherAccount } from '@/core/sync/otherAccount';
import type { SyncAdapter, SyncAdapters, SyncKind, SyncableItem } from './adapters/types';

export { __resetForTests, cancelClaims } from './claimRuns';

const log = createLogger('SyncClaim');

const DROP_RETRY_MS = 5_000;

export type AccountMismatchChoice = 'merge' | 'discard';
export type AccountMismatchPrompt = (input: {
  /** Null when a counted kind could not be read. */
  localCount: number | null;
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
  readonly write: <T>(op: () => Promise<T>) => Promise<T>;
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
  if (!isOfAnotherAccount(ctx.userId)) listenAs(ctx);
  const promise = earlier
    .then(() => execute(ctx, guard))
    .finally(() => {
      if (inFlightByUser.get(ctx.userId)?.promise === promise) inFlightByUser.delete(ctx.userId);
      if (pullState.claiming === promise) pullState.claiming = null;
    });
  pullState.claiming = promise;
  inFlightByUser.set(ctx.userId, {
    promise,
    cancel: () => {
      cancelled = true;
      return writing.then(() => undefined);
    },
  });
  return promise;
}

/** Whether the data here, and each entry in the outbox that names no account, is of another account. */
function isOfAnotherAccount(userId: string): boolean {
  const lastUserId = readLastSignedInUserId();
  return lastUserId !== null && lastUserId !== userId;
}

/**
 * An entry in the outbox gets the noted account, so that is noted before the first
 * one. A page that closes from here on leaves the entries to that account.
 */
function listenAs(ctx: ClaimContext): void {
  persistLastSignedInUserId(ctx.userId);
  listen(ctx.adapters);
}

/**
 * A delete that a version before `OutboxEntry.userId` queued. Both accounts can
 * have the item, and nobody deleted it from this one. Tries until it can, while
 * the pulls wait for this claim: after a restart, the next page would ask the
 * person again and could meet the same error.
 */
async function dropDeletesOfNoAccount(userId: string, guard: ClaimGuard): Promise<void> {
  // Another tab can take the device over meanwhile, and what waits is then of this account.
  while (isOfAnotherAccount(userId)) {
    try {
      return await guard.write(discardDeletesOfNoAccount);
    } catch (error: unknown) {
      guard.check();
      useSyncStatusStore.getState().reportError(extractErrorMessage(error));
      await new Promise((resolve) => setTimeout(resolve, DROP_RETRY_MS));
    }
  }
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
  // this, and `payloadKey.test.ts` checks that it holds each SyncKind.
  const kinds: readonly SyncKind[] = [...UNGATED_PULL_ORDER, ...GATED_KINDS];
  await guard.write(() => settleProvisionalDeletes(ctx.userId));
  const local = {} as Record<SyncKind, SyncableItem[]>;
  const unread = new Map<SyncKind, unknown>();
  const listedAt = Date.now();
  for (const kind of kinds) {
    try {
      local[kind] = await ctx.adapters[kind].list();
    } catch (error: unknown) {
      local[kind] = [];
      unread.set(kind, error);
    }
  }

  const counted = kinds.filter(isCountedKind);
  const localCount = counted.some((kind) => unread.has(kind))
    ? null
    : counted.reduce((total, kind) => total + local[kind].length, 0);
  // A later pull sends what cannot be read now, so that needs the answer too.
  if (isOfAnotherAccount(ctx.userId) && localCount !== 0) {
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
        const wiped = await guard.write(() => runWipe(ctx.adapters, () => !guard.cancelled));
        if (!wiped) return { status: 'cancelled' };
      } catch (error: unknown) {
        if (error instanceof ClaimCancelled) throw error;
        // The clear that runs starts this page again, and the next start finishes the discard.
        if (error instanceof ClearRefusedError) return { status: 'cancelled' };
        log.warn('The discard failed', { error: String(error) });
        return { status: 'discard-failed' };
      }
      return { status: 'discarded' };
    }
  }
  await dropDeletesOfNoAccount(ctx.userId, guard);
  guard.check();
  listenAs(ctx);

  const manifest = await fetchManifest(ctx.userId);
  guard.check();
  if (manifest === null || manifest === 'refused') {
    if (manifest === 'refused') askWhoIsSignedIn();
    else useSyncStatusStore.getState().reportOffline('manifest fetch failed during claim');
    // This claim queued nothing, and only the next start claims again.
    for (const kind of kinds) pullState.unqueued.add(kind);
    await holdDeletes(listedAt, guard.write);
    return { status: 'error', message: 'manifest fetch failed' };
  }
  if (manifest === 'unauthorized') {
    useSyncStatusStore.getState().reportError('unauthorized during claim');
    return { status: 'unauthorized' };
  }

  let pulled = 0;
  let pushed = 0;
  let deletes: WaitingDeletes = {};
  try {
    await dropOutdatedDeletes(manifest, guard.write);
    deletes = await waitingDeletes();
  } catch (error: unknown) {
    // Any item that is not here can be one whose delete waits.
    for (const kind of kinds) if (!unread.has(kind)) unread.set(kind, error);
  }
  guard.check();
  const gaps = openGaps(manifest.baseplates);
  for (const id of deletes.baseplates ?? []) gaps.missingBaseplates.delete(id);
  pullState.missingBaseplates = gaps.missingBaseplates;
  noteServedKinds(manifest);
  for (const kind of kinds) {
    // A gated kind the manifest leaves out is switched off on the server: the
    // poller claims it once the manifest lists it.
    if (!isKindServed(kind)) continue;
    // Merged as if it were empty, its items would never reach the account.
    if (unread.has(kind)) {
      gaps.failure ??= { kind, error: unread.get(kind) };
      pullState.unqueued.add(kind);
      continue;
    }
    // `?? {}` covers a manifest predating this kind's key (schema skew).
    const counts = await mergeKind(
      ctx.adapters[kind],
      kind,
      ctx.userId,
      { items: local[kind], listedAt },
      manifest[kind] ?? {},
      deletes[kind] ?? new Set(),
      guard,
      gaps
    );
    if (counts === 'refused') {
      guard.check();
      for (const each of kinds) pullState.unqueued.add(each);
      askWhoIsSignedIn();
      return { status: 'error', message: 'another account is signed in' };
    }
    pulled += counts.pulled;
    pushed += counts.pushed;
  }

  guard.check();
  if (gaps.failure) {
    reportLocalFailure(gaps.failure);
    return { status: 'error', message: extractErrorMessage(gaps.failure.error) };
  }
  // Not a complete pull: the merge can skip a download that failed. The
  // poller's next complete pull records it.
  useSyncStatusStore.getState().succeed();

  return {
    status: 'merged',
    pulled,
    pushed,
  };
}

type WaitingDeletes = Partial<Record<SyncKind, Set<string>>>;

async function waitingDeletes(): Promise<WaitingDeletes> {
  const byKind: WaitingDeletes = {};
  for (const entry of await getAll()) {
    if (entry.op === 'delete') (byKind[entry.kind] ??= new Set()).add(entry.id);
  }
  return byKind;
}

function envelopePayload(kind: SyncKind, fetched: ItemFetchResponse): unknown {
  return fetched.envelope[PAYLOAD_KEY[kind]];
}

interface MergeCounts {
  pulled: number;
  pushed: number;
}

/**
 * An item that this device cannot store or queue is noted in `gaps`, and the
 * rest goes on. A later pull brings what is not stored here.
 */
async function mergeKind(
  adapter: SyncAdapter,
  kind: SyncKind,
  userId: string,
  local: { items: SyncableItem[]; listedAt: number },
  remote: Record<string, IndexEntry>,
  deleting: ReadonlySet<string>,
  guard: ClaimGuard,
  gaps: Gaps
): Promise<MergeCounts | 'refused'> {
  const localById = new Map<string, SyncableItem>();
  for (const item of local.items) localById.set(item.id, item);

  let pulled = 0;
  let pushed = 0;
  let failuresInARow = 0;
  const answer = { isRefused: false };

  const noteFailure = (id: string, error: unknown): void => {
    // Also a write that was running at the cancel: the claim ends as cancelled.
    if (guard.cancelled) throw error;
    gaps.failure ??= { kind, id, error };
  };

  const push = async (item: SyncableItem): Promise<void> => {
    try {
      await guard.write(() =>
        enqueueUnlessNewer(
          { kind, id: item.id, modifiedAt: item.modifiedAt, op: 'put' },
          local.listedAt
        )
      );
      pushed++;
    } catch (error: unknown) {
      noteFailure(item.id, error);
      pullState.unqueued.add(kind);
    }
  };

  const pull = async (id: string, write: () => Promise<boolean>): Promise<void> => {
    if (failuresInARow >= MAX_FAILURES_IN_A_ROW) return;
    try {
      if (!(await write())) return;
      pulled++;
      failuresInARow = 0;
    } catch (error: unknown) {
      noteFailure(id, error);
      failuresInARow = countFailure(failuresInARow, error);
    }
  };

  const download = async (id: string, listedAt: number): Promise<boolean> => {
    const fetched = await fetchEnvelope(kind, id, userId);
    if (fetched === 'refused') {
      answer.isRefused = true;
      return false;
    }
    const payload = fetched && envelopePayload(kind, fetched);
    if (!fetched || payload === undefined) return false;
    const baseplate = awaitedBaseplate(kind, payload, gaps);
    if (baseplate !== undefined) {
      guard.check();
      // An older copy can name another baseplate than the version that the index lists.
      if (fetched.envelope.modifiedAt >= listedAt) {
        pullState.waitingLayouts.set(id, { modifiedAt: listedAt, baseplate });
      }
      return false;
    }
    // The item can be deleted while its download runs.
    if (await isDeleteQueued(kind, id)) return false;
    const kept = { local: false };
    await guard.write(() =>
      adapter.applyRemote(
        {
          id,
          payload,
          modifiedAt: fetched.envelope.modifiedAt,
          schemaVersion: fetched.envelope.schemaVersion,
        },
        () => {
          kept.local = true;
        },
        true
      )
    );
    const save = kept.local ? await adapter.get(id) : null;
    // The server can still send the version from before an overwrite.
    const here = save?.modifiedAt ?? fetched.envelope.modifiedAt;
    if (kind === 'baseplates' && here >= listedAt) gaps.missingBaseplates.delete(id);
    if (save) {
      await push(save);
      return false;
    }
    return true;
  };

  // The engine of this tab does not hear of a save from another tab, so one that
  // an adapter keeps is sent from here.
  for (const [id, entry] of deletesLast(remote)) {
    const localItem = localById.get(id);

    const { deletedAt } = entry;
    if (deletedAt !== undefined) {
      if (localItem && localItem.modifiedAt <= deletedAt) {
        await pull(id, async () => {
          await guard.write(() => adapter.applyRemoteDelete(id, deletedAt));
          const save = await adapter.get(id);
          if (!save || save.modifiedAt <= deletedAt) return true;
          await push(save);
          return false;
        });
      } else if (localItem) {
        // Local edit is newer than a remote tombstone — the user
        // deleted on another device and then re-edited here.
        // Resurrect it by pushing; without this, the only-local loop
        // below skips the push (because the id is in `remote`) and
        // the local edit never reaches cloud.
        await push(localItem);
      }
      continue;
    }

    const isYielding = yieldsToAccount(adapter, localItem, entry);
    if (!localItem || localItem.modifiedAt < entry.modifiedAt || isYielding) {
      // The local list can be older than a delete from another tab.
      if (deleting.has(id)) continue;
      const pulledBefore = pulled;
      await pull(id, () => download(id, entry.modifiedAt));
      guard.check();
      if (answer.isRefused) return 'refused';
      if (isYielding && pulled === pulledBefore) pullState.unqueued.add(kind);
      continue;
    }

    if (kind === 'baseplates') gaps.missingBaseplates.delete(id);
    if (localItem.modifiedAt > entry.modifiedAt) await push(localItem);
  }

  const accountHasOthers = Object.entries(remote).some(
    ([id, entry]) => entry.deletedAt === undefined && !deleting.has(id)
  );
  for (const item of local.items) {
    // hasOwn (not `in`) so an id like "constructor" or "toString" can't
    // be falsely treated as present via Object.prototype.
    if (Object.hasOwn(remote, item.id)) continue;
    if (accountHasOthers && adapter.isUntouched?.(item)) continue;
    await push(item);
  }

  return { pulled, pushed };
}

async function fetchManifest(
  userId: string
): Promise<ManifestResponse | null | 'unauthorized' | 'refused'> {
  let res: Response;
  try {
    res = await apiFetch('/api/sync/manifest', { headers: accountHeader(userId) });
  } catch {
    return null;
  }
  if (res.status === 401) return 'unauthorized';
  if (await isForOtherAccount(res)) return 'refused';
  if (!res.ok) return null;
  try {
    return (await res.json()) as ManifestResponse;
  } catch {
    return null;
  }
}

async function fetchEnvelope(
  kind: SyncKind,
  id: string,
  userId: string
): Promise<ItemFetchResponse | 'refused' | null> {
  let res: Response;
  try {
    res = await apiFetch(`/api/sync/${kind}/${id}`, { headers: accountHeader(userId) });
  } catch {
    return null;
  }
  if (await isForOtherAccount(res)) return 'refused';
  if (!res.ok) return null;
  try {
    return (await res.json()) as ItemFetchResponse;
  } catch {
    return null;
  }
}
