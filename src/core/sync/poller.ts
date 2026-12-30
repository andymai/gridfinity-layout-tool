import { pullState, resetPullState } from './pullState';
import { PAYLOAD_KEY } from './payloadKey';
import { deletesLast } from './deletesLast';
import { apiFetch } from './apiFetch';
import { firewallChallenged, isFirewallChallenge } from './firewallChallenge';
import { useSessionStore } from './session/useSession';
import { useSyncStatusStore } from './status';
import {
  GATED_KINDS,
  UNGATED_PULL_ORDER,
  isKindServed,
  noteServedKinds,
  servedGatedKinds,
} from './servedKinds';
import { enqueueUnlessNewer, getAll as outboxGetAll } from './outbox';
import { dropOutdatedDeletes } from './outdatedDeletes';
import { refreshPendingCount } from './pendingCount';
import { useLibraryStore } from '@/core/store/library';
import { yieldsToAccount } from '@/core/sync/yieldsToAccount';
import { accountOfPage } from '@/core/sync/lastSignedInUser';
import { accountHeader, askWhoIsSignedIn, isForOtherAccount } from '@/core/sync/otherAccount';
import {
  MAX_FAILURES_IN_A_ROW,
  awaitedBaseplate,
  countFailure,
  namedBaseplate,
  openGaps,
  reportLocalFailure,
} from './localFailure';
import type { Gaps, LocalFailure } from './localFailure';
import type { SyncAdapter, SyncAdapters, SyncKind } from './adapters/types';
import { createLogger } from '@/core/logger';

const log = createLogger('SyncPull');

interface IndexEntry {
  modifiedAt: number;
  sizeBytes: number;
  deletedAt?: number;
}

// Indexed by SyncKind; every kind optional, since a manifest from a server
// predating that key omits it.
type ManifestResponse = Partial<Record<SyncKind, Record<string, IndexEntry>>> & {
  indexUpdatedAt: number;
};

interface RetryFlag extends Gaps {
  /**
   * Set by a download that failed, or got an older copy, in a way the next pull
   * can mend, by every {@link LocalFailure}, and by a layout that must wait.
   */
  pending: boolean;
  readonly account: string | null;
  isRefused: boolean;
  readonly lostFiles: Set<string>;
}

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
  indexEntry: IndexEntry;
}

interface FetchedItem extends ItemFetchResponse {
  /** The server had only the copy from before the save that its index names. */
  isStale: boolean;
}

export interface PullResult {
  status: 'not-modified' | 'applied' | 'unauthorized' | 'offline' | 'error';
  applied?: number;
  /** Set on 'applied'; the value the next pull should send as If-Modified-Since. */
  indexUpdatedAt?: number;
}

/**
 * Single-flight pull. Concurrent callers (timer + on-focus) await the
 * same promise so we never send two manifest fetches at once. Never rejects.
 */
export async function pullNow(adapters: SyncAdapters): Promise<PullResult> {
  if (pullState.held) return { status: 'unauthorized' };
  if (pullState.inFlight) return pullState.inFlight;
  // A pull ended by a reset can finish after a newer one took the slot.
  const pull = run(adapters, pullState.generation).finally(() => {
    if (pullState.inFlight === pull) pullState.inFlight = null;
  });
  pullState.inFlight = pull;
  return pull;
}

/**
 * A pull that starts after this call, for a caller that knows of a newer write
 * on the server. A pull in flight can hold a manifest from before that write.
 */
export async function pullFresh(adapters: SyncAdapters): Promise<PullResult> {
  await pullState.inFlight?.catch(() => undefined);
  return pullNow(adapters);
}

/**
 * Whether a layout that arrives outside a pull must wait for its baseplate. Only
 * the manifest tells if the account has a newer one than this device, so this
 * pulls, and with no answer from the account the layout waits.
 */
export async function waitsForBaseplate(
  adapters: SyncAdapters,
  kind: SyncKind,
  payload: unknown
): Promise<boolean> {
  if (namedBaseplate(kind, payload) === undefined) return false;
  await pullFresh(adapters);
  return !pullState.hasAnswer || awaitedBaseplate(kind, payload, pullState) !== undefined;
}

/**
 * End this account's pulls: the next pull starts over, and one in flight makes
 * no further local write. Settles once every write in progress has landed.
 */
export function endPulls(): Promise<void> {
  const writing = pullState.writing;
  resetPullState();
  return writing.then(() => undefined);
}

/** {@link endPulls}, and start no pull until `release`, so none races a wipe. */
export function holdPulls(): { ended: Promise<void>; release: () => void } {
  pullState.held = true;
  return {
    ended: endPulls(),
    release: () => {
      pullState.held = false;
    },
  };
}

export function __resetForTests(): void {
  resetPullState();
  pullState.held = false;
  pullState.claiming = null;
  pullState.writing = Promise.resolve();
}

async function run(adapters: SyncAdapters, capturedGeneration: number): Promise<PullResult> {
  pullState.hasAnswer = false;
  // Beside a sign-in merge, a pull with an older manifest could put back what
  // the merge has replaced.
  if (pullState.claiming) {
    await pullState.claiming.catch(() => undefined);
    if (capturedGeneration !== pullState.generation) return { status: 'offline' };
  }
  if (useSessionStore.getState().status !== 'authenticated') {
    return { status: 'unauthorized' };
  }
  // Every poll would meet the same challenge until the page reloads.
  if (firewallChallenged()) return { status: 'offline' };

  useSyncStatusStore.getState().beginSync();

  const account = accountOfPage();
  const { listId } = useLibraryStore.getState().library;
  if (listId !== pullState.listIdOfLastPull) pullState.lastIndexUpdatedAt = 0;
  let manifestRes: Response;
  try {
    manifestRes = await apiFetch('/api/sync/manifest', {
      headers: {
        ...accountHeader(account),
        // A 304 lists no items, so nothing could be queued from it.
        ...(pullState.lastIndexUpdatedAt > 0 && ![...pullState.unqueued].some(isKindServed)
          ? {
              'If-Modified-Since': String(pullState.lastIndexUpdatedAt),
              'X-Sync-Served': servedGatedKinds().join(','),
            }
          : {}),
      },
    });
  } catch {
    if (capturedGeneration === pullState.generation) {
      useSyncStatusStore.getState().reportOffline('manifest fetch failed');
    }
    return { status: 'offline' };
  }

  if (capturedGeneration !== pullState.generation) return { status: 'offline' };

  if (manifestRes.status === 304) {
    pullState.hasAnswer = true;
    await countPending();
    if (capturedGeneration !== pullState.generation) return { status: 'offline' };
    useSyncStatusStore.getState().succeed('pull');
    return { status: 'not-modified' };
  }
  if (manifestRes.status === 401) {
    return { status: 'unauthorized' };
  }
  if (isFirewallChallenge(manifestRes)) {
    useSyncStatusStore.getState().reportOffline('Firewall challenge');
    return { status: 'offline' };
  }
  if (manifestRes.status === 429) {
    // Server throttling, not a real error. Treat as transient offline so
    // the periodic poll caller backs off — mirrors the push-side 429
    // handling in `engine.ts`.
    useSyncStatusStore.getState().reportOffline('Rate limited');
    return { status: 'offline' };
  }
  if (await isForOtherAccount(manifestRes)) return endRefused(capturedGeneration);
  if (!manifestRes.ok) {
    useSyncStatusStore.getState().reportError(`manifest ${manifestRes.status}`);
    return { status: 'error' };
  }

  const manifest = await readManifest(manifestRes);
  if (capturedGeneration !== pullState.generation) return { status: 'offline' };
  if (manifest === null) {
    useSyncStatusStore.getState().reportOffline('manifest fetch failed');
    return { status: 'offline' };
  }

  const retry: RetryFlag = {
    pending: false,
    account,
    isRefused: false,
    lostFiles: new Set(),
    ...openGaps(manifest.baseplates),
  };
  pullState.missingBaseplates = retry.missingBaseplates;
  pullState.layoutsInManifest = manifest.layouts ?? {};
  pullState.hasAnswer = true;
  let applied = 0;
  let skippedHeld = false;
  const outbox = outboxGetAll();
  for (const kind of UNGATED_PULL_ORDER) {
    const remote = manifest[kind] ?? {};
    try {
      const deleting = new Set(
        (await outbox)
          .filter((entry) => entry.kind === kind && entry.op === 'delete')
          .map((entry) => entry.id)
      );
      if (Object.keys(remote).some((id) => deleting.has(id))) skippedHeld = true;
      applied += await diffKind(adapters[kind], kind, remote, capturedGeneration, retry, deleting);
      if (retry.isRefused) return endRefused(capturedGeneration);
      await queueUnsynced(adapters[kind], kind, remote, capturedGeneration, retry);
    } catch (error: unknown) {
      noteFailure(retry, { kind, error });
    }
  }
  // A gated kind syncs only while the manifest lists it.
  // A pull ended by a reset must not restore the ended session's served kinds.
  if (capturedGeneration !== pullState.generation) return { status: 'offline' };
  for (const kind of noteServedKinds(manifest)) pullState.unqueued.add(kind);
  for (const kind of GATED_KINDS) {
    if (!isKindServed(kind)) continue;
    const remote = manifest[kind] ?? {};
    try {
      // A change held while the switch was off is newer than what the server
      // has: a held delete must not be undone by pulling the item back.
      const held = new Set(
        (await outboxGetAll()).filter((entry) => entry.kind === kind).map((entry) => entry.id)
      );
      if (Object.keys(remote).some((id) => held.has(id))) skippedHeld = true;
      applied += await diffKind(adapters[kind], kind, remote, capturedGeneration, retry, held);
      if (retry.isRefused) return endRefused(capturedGeneration);
      await queueUnsynced(adapters[kind], kind, remote, capturedGeneration, retry);
    } catch (error: unknown) {
      noteFailure(retry, { kind, error });
    }
  }

  await countPending();
  // Reset happened mid-flight — drop our results to avoid re-installing the
  // prior user's high-water mark or applying writes that belong to a session
  // that's been torn down.
  if (capturedGeneration !== pullState.generation) return { status: 'offline' };
  // Downloads stopped at the challenge, so the pull is incomplete: no
  // success, and no new watermark.
  if (firewallChallenged()) {
    useSyncStatusStore.getState().reportOffline('Firewall challenge');
    return { status: 'offline' };
  }

  // A skipped entry is read again on the next pull: if its held push gets a
  // 410, only a fresh manifest carries the delete, and a saved timestamp would
  // answer every later pull with a 304. A download that failed for a reason
  // that passes clears the timestamp: a manifest can answer 200 at an unchanged
  // timestamp (a newly served kind), so keeping the old one is not enough to
  // make the next pull read the manifest again and fetch the item.
  pullState.lastIndexUpdatedAt = retry.pending || skippedHeld ? 0 : manifest.indexUpdatedAt;
  pullState.listIdOfLastPull = listId;
  if (retry.failure) {
    reportLocalFailure(retry.failure);
    return { status: 'error' };
  }
  // A download still to retry leaves the device short of the account's items.
  useSyncStatusStore.getState().succeed(retry.pending ? undefined : 'pull');
  return { status: 'applied', applied, indexUpdatedAt: manifest.indexUpdatedAt };
}

function endRefused(generation: number): PullResult {
  if (generation === pullState.generation) {
    pullState.lastIndexUpdatedAt = 0;
    pullState.hasAnswer = false;
    askWhoIsSignedIn();
  }
  return { status: 'offline' };
}

/**
 * A pull that went well must not call the device synced while an upload of any
 * tab still waits. The last count stands when the outbox cannot be read.
 */
async function countPending(): Promise<void> {
  try {
    await refreshPendingCount();
  } catch (error: unknown) {
    log.warn('Could not count the waiting uploads', { error: String(error) });
    return;
  }
  pullState.onCounted?.();
}

function noteFailure(retry: RetryFlag, failure: LocalFailure): void {
  retry.pending = true;
  retry.failure ??= failure;
}

/**
 * Returns the count of items applied.
 *
 * Locals not in the manifest aren't our problem — push handles those.
 * A pull whose account's pulls have ended stops before its next write.
 * An item that cannot be stored is noted in `retry`, and so is a layout that
 * must wait for its baseplate. Rejects only when the local items cannot be read.
 */
async function diffKind(
  adapter: SyncAdapter,
  kind: SyncKind,
  remote: Record<string, IndexEntry>,
  generation: number,
  retry: RetryFlag,
  skip: ReadonlySet<string> = new Set()
): Promise<number> {
  const localItems = await adapter.list();
  const localById = new Map(localItems.map((item) => [item.id, item]));

  if (kind === 'baseplates') {
    // Before the loop, which can stop ahead of a baseplate that is current here.
    for (const id of retry.missingBaseplates) {
      const here = localById.get(id)?.modifiedAt;
      const isCurrent = here !== undefined && here >= remote[id].modifiedAt;
      // No pull brings a baseplate whose delete waits, so a layout must not wait for it.
      if (isCurrent || skip.has(id)) retry.missingBaseplates.delete(id);
    }
  }

  let applied = 0;
  let failuresInARow = 0;
  for (const [id, entry] of deletesLast(remote)) {
    if (generation !== pullState.generation || firewallChallenged()) break;
    if (skip.has(id)) continue;
    const localItem = localById.get(id);
    const localMtime = localItem?.modifiedAt;

    try {
      if (entry.deletedAt !== undefined) {
        if (localMtime !== undefined && localMtime <= entry.deletedAt) {
          await trackWrite(adapter.applyRemoteDelete(id, entry.deletedAt));
          applied++;
          failuresInARow = 0;
        }
        continue;
      }

      const isYielding = pullState.unqueued.has(kind) && yieldsToAccount(adapter, localItem, entry);
      if (localMtime === undefined || localMtime < entry.modifiedAt || isYielding) {
        const { isApplied, isCurrent } = await pullItem(
          adapter,
          kind,
          id,
          entry,
          generation,
          retry
        );
        // From here on, the shared state can belong to the next session.
        if (generation !== pullState.generation || retry.isRefused) break;
        if (isApplied) {
          applied++;
          failuresInARow = 0;
        }
        if (!isCurrent) continue;
      }
      if (kind === 'baseplates') retry.missingBaseplates.delete(id);
      if (kind === 'layouts') pullState.waitingLayouts.delete(id);
    } catch (error: unknown) {
      noteFailure(retry, { kind, id, error });
      failuresInARow = countFailure(failuresInARow, error);
    }
    if (failuresInARow >= MAX_FAILURES_IN_A_ROW) break;
  }
  return applied;
}

interface PullOutcome {
  isApplied: boolean;
  /** False while the account has a version that a later pull can still bring. */
  isCurrent: boolean;
}

const LATER: PullOutcome = { isApplied: false, isCurrent: false };
const NOTHING_TO_BRING: PullOutcome = { isApplied: false, isCurrent: true };

async function pullItem(
  adapter: SyncAdapter,
  kind: SyncKind,
  id: string,
  entry: IndexEntry,
  generation: number,
  retry: RetryFlag
): Promise<PullOutcome> {
  const waiting = kind === 'layouts' ? pullState.waitingLayouts.get(id) : undefined;
  if (waiting?.modifiedAt === entry.modifiedAt && retry.missingBaseplates.has(waiting.baseplate)) {
    retry.pending = true;
    return LATER;
  }
  const fetched = await fetchEnvelope(kind, id, retry.account);
  if (fetched === 'refused') {
    retry.isRefused = true;
    return LATER;
  }
  if (fetched === 'retry') {
    retry.pending = true;
    return LATER;
  }
  if (generation !== pullState.generation) return LATER;
  if (fetched === 'lost') retry.lostFiles.add(`${kind}/${id}`);
  if (!fetched || fetched === 'lost') return NOTHING_TO_BRING;
  const isCurrent = !fetched.isStale || fetched.envelope.modifiedAt >= entry.modifiedAt;
  if (fetched.isStale) {
    retry.pending = true;
    // Listed again: an edit can land during the download, and not every
    // adapter compares the times as it writes.
    const held = (await adapter.list()).find((item) => item.id === id);
    if (held && fetched.envelope.modifiedAt <= held.modifiedAt) {
      return { isApplied: false, isCurrent: held.modifiedAt >= entry.modifiedAt };
    }
    if (generation !== pullState.generation) return LATER;
  }
  const payload = fetched.envelope[PAYLOAD_KEY[kind]];
  if (payload === undefined) return NOTHING_TO_BRING;
  const baseplate = awaitedBaseplate(kind, payload, retry);
  if (baseplate !== undefined) {
    retry.pending = true;
    // An older copy can name another baseplate than the version that the index lists.
    if (!fetched.isStale) {
      pullState.waitingLayouts.set(id, { modifiedAt: entry.modifiedAt, baseplate });
    }
    return LATER;
  }
  const item = {
    id,
    payload,
    modifiedAt: fetched.envelope.modifiedAt,
    schemaVersion: fetched.envelope.schemaVersion,
  };
  const isSignInMerge = adapter.isUnchangedFromLink !== undefined && pullState.unqueued.has(kind);
  await trackWrite(
    isSignInMerge ? adapter.applyRemote(item, undefined, true) : adapter.applyRemote(item)
  );
  return { isApplied: true, isCurrent };
}

/**
 * Queue each local item the server lacks or holds older, for a kind in
 * `unqueued`. For a gated kind that first appears in a session's manifest, what
 * was saved while its sync was off reached no outbox, or was held there unsent.
 */
async function queueUnsynced(
  adapter: SyncAdapter,
  kind: SyncKind,
  remote: Record<string, IndexEntry>,
  generation: number,
  retry: RetryFlag
): Promise<void> {
  if (!pullState.unqueued.has(kind)) return;
  await dropOutdatedDeletes({ [kind]: remote }, async (write) => {
    if (generation === pullState.generation) await trackWrite(write());
  });
  const accountHasOthers = Object.values(remote).some((entry) => entry.deletedAt === undefined);
  let hasQueued = false;
  let isYielding = false;
  const listedAt = Date.now();
  try {
    for (const item of await adapter.list()) {
      // A sign-out clears the outbox; an entry queued after it would push
      // under the next account.
      if (generation !== pullState.generation) return;
      const entry = remote[item.id] as IndexEntry | undefined;
      if (!entry && accountHasOthers && adapter.isUntouched?.(item)) continue;
      const isLost = retry.lostFiles.has(`${kind}/${item.id}`);
      if (entry && !isLost && yieldsToAccount(adapter, item, entry)) {
        isYielding = true;
        continue;
      }
      const behind =
        entry === undefined ||
        (entry.deletedAt === undefined
          ? entry.modifiedAt < item.modifiedAt
          : entry.deletedAt < item.modifiedAt);
      if (behind) {
        await trackWrite(
          enqueueUnlessNewer(
            { kind, id: item.id, modifiedAt: item.modifiedAt, op: 'put' },
            listedAt
          )
        );
        hasQueued = true;
      }
    }
    const isPullDue = isYielding && retry.pending;
    if (generation === pullState.generation && !isPullDue) pullState.unqueued.delete(kind);
  } finally {
    if (hasQueued && generation === pullState.generation) pullState.onQueued?.();
  }
}

function trackWrite(write: Promise<void>): Promise<void> {
  // Settled to nothing, so a finished write's history can be collected.
  pullState.writing = Promise.all([pullState.writing, write.catch(() => undefined)]).then(
    () => undefined
  );
  return write;
}

async function readManifest(res: Response): Promise<ManifestResponse | null> {
  try {
    return (await res.json()) as ManifestResponse | null;
  } catch {
    // Cut off, like a download that failed: the next pull asks again.
    return null;
  }
}

async function fetchEnvelope(
  kind: SyncKind,
  id: string,
  account: string | null
): Promise<FetchedItem | 'retry' | 'lost' | 'refused' | null> {
  let res: Response;
  try {
    res = await apiFetch(`/api/sync/${kind}/${id}`, { headers: accountHeader(account) });
  } catch {
    return 'retry';
  }
  if (await isForOtherAccount(res)) return 'refused';
  if (res.status === 404) return 'lost';
  if (!res.ok) return res.status === 429 || res.status >= 500 ? 'retry' : null;
  try {
    const item = (await res.json()) as ItemFetchResponse;
    return { ...item, isStale: res.headers.has('X-Sync-Stale') };
  } catch {
    return 'retry';
  }
}

export { resetPullState };
