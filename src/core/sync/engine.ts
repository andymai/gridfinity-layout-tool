import { apiFetch } from './apiFetch';
import { firewallChallenged, isFirewallChallenge } from './firewallChallenge';
import {
  enqueueMany as outboxEnqueueMany,
  getDue as outboxGetDue,
  getAll as outboxGetAll,
  isStillQueued,
  markFailure as outboxMarkFailure,
  markSuccess as outboxMarkSuccess,
  rescheduleWithoutAttempt as outboxRescheduleWithoutAttempt,
  type OutboxEntry,
} from './outbox';
import { pullFresh, waitsForBaseplate } from './poller';
import { queueEntry, unstoredSaves } from './localChanges';
import type { LocalChange, UnstoredSaves } from './localChanges';
import { isNetworkFailure } from './networkFailure';
import { parseRetryAfter, rateLimitedBackoffMs } from './retryAfter';
import { pullState } from './pullState';
import { useSyncStatusStore } from './status';
import { isKindServed } from './servedKinds';
import { refreshPendingCount } from './pendingCount';
import { followOtherTabs } from './otherTabs';
import type { OtherTabs } from './otherTabs';

const UNSERVED_HOLD_MS = 60_000;
/** Longer than the poll interval, so a pull can bring the baseplate meanwhile. */
const BASEPLATE_HOLD_MS = 60_000;
const OUTBOX_RETRY_MS = 30_000;
import type {
  AdapterChange,
  PushPlan,
  SyncAdapter,
  SyncAdapters,
  SyncKind,
} from './adapters/types';
import {
  ACCOUNT_MISMATCH_CODE,
  MISSING_DEPENDENCY_STATUS,
  PAYLOAD_KEY,
  SYNC_ACCOUNT_HEADER,
  SYNC_DELETED_AT_HEADER,
  syncPutBody,
} from '@/core/sync/payloadKey';
import { useSessionStore } from '@/core/sync/session/useSession';
import { accountOfPage } from '@/core/sync/lastSignedInUser';

type ConflictReason = 'remote-newer' | 'deleted-elsewhere' | 'quota' | 'gave-up';

export type EngineEvent =
  | { type: 'sync-error'; reason: ConflictReason; kind: SyncKind; id: string; message?: string }
  | { type: 'remote-replaced-local'; kind: SyncKind; id: string };

export type EngineEventListener = (event: EngineEvent) => void;

interface EngineState {
  adapters: SyncAdapters;
  unsubscribers: Array<() => void>;
  /** Per-(kind, id) in-flight push promise — serializes writes for the same item. */
  inFlight: Map<string, Promise<void>>;
  /** External listeners (toast surface installs one). */
  listeners: Set<EngineEventListener>;
  drainTimer: ReturnType<typeof setTimeout> | null;
  /** When `drainTimer` fires, in ms since epoch; meaningless while it is null. */
  drainDueAt: number;
  /** Set to true while `stop()` is tearing down — drainer skips its tail. */
  stopping: boolean;
  /** False from `listen()` to `start()`. */
  sending: boolean;
  /**
   * Per-(kind, id) count of consecutive tries that spent no attempt: a 429
   * without a Retry-After, a push that never reached the server, and an item or
   * an answer that this device could not read or store. Drives
   * `rateLimitedBackoffMs`'s exponent. Distinct from `OutboxEntry.attempts`,
   * which would give up on an edit made in a long outage. Cleared by any other
   * answer of the server that this device could use.
   */
  unspentRetries: Map<string, number>;
  /**
   * Changes reported in the current task, written to the outbox together. A
   * bulk write (a library folder import) reports hundreds in one task.
   */
  localBatch: LocalChange[];
  unstored: UnstoredSaves;
  otherTabs: OtherTabs;
  askingForAccount: Promise<void> | null;
}

let state: EngineState | null = null;
/**
 * Every conflict write in progress: a 409 puts the server's copy over the
 * local one. `stop()` hands it back so a wipe can wait for it. Never rejects.
 */
let conflictWrites: Promise<unknown> = Promise.resolve();

/**
 * Queue each change from now on, and send nothing before {@link start}: the
 * sign-in merge works on the same items in between. Not while the data here can
 * be of another account, or this one gets the deletes of that one.
 */
export function listen(adapters: SyncAdapters): void {
  if (state !== null) return;
  const s: EngineState = {
    adapters,
    unsubscribers: [],
    inFlight: new Map(),
    listeners: new Set(),
    drainTimer: null,
    drainDueAt: 0,
    stopping: false,
    sending: false,
    unspentRetries: new Map(),
    localBatch: [],
    unstored: unstoredSaves(),
    otherTabs: followOtherTabs(
      () => drainAndTell(s),
      (error) => reportUncaught('outbox', error)
    ),
    askingForAccount: null,
  };
  state = s;

  for (const kind of Object.keys(adapters) as SyncKind[]) {
    const adapter = adapters[kind];
    s.unsubscribers.push(adapter.subscribe((change) => queueLocalChange(s, kind, change)));
  }
}

/** Idempotent. Boot site (PR 4d) calls this on sign-in, `stop()` on sign-out. */
export function start(adapters: SyncAdapters): void {
  listen(adapters);
  const s = state;
  if (s === null || s.sending) return;
  s.sending = true;

  const sendQueued = (): void => {
    rehydrate(s).catch((error: unknown) => reportUncaught('rehydrate', error));
  };
  pullState.onQueued = sendQueued;
  pullState.onCounted = () => {
    s.otherTabs.cover().catch((error: unknown) => reportUncaught('outbox', error));
  };
  sendQueued();
}

/** Settles once a conflict write already under way has landed. */
export function stop(): Promise<void> {
  if (state !== null) {
    state.stopping = true;
    for (const off of state.unsubscribers) off();
    if (state.drainTimer !== null) clearTimeout(state.drainTimer);
    state.listeners.clear();
    state.otherTabs.stop();
    pullState.onQueued = null;
    pullState.onCounted = null;
    state = null;
  }
  // Also with no engine: the sign-in claim marks the status syncing before the
  // engine starts, and a cancelled claim leaves it for this teardown to clear.
  useSyncStatusStore.getState().reset();
  return conflictWrites.then(() => undefined);
}

export function onEngineEvent(listener: EngineEventListener): () => void {
  if (state === null) return () => {};
  state.listeners.add(listener);
  return () => state?.listeners.delete(listener);
}

/**
 * Force a drain pass. Resolves when it completes and never rejects: a drain
 * rejection (the outbox could not be read, say) is routed into the status
 * store the same way `scheduleDrain` does, not propagated. The
 * debounced-push and visibility-flush triggers call `void flushNow()`, so a
 * propagated rejection would otherwise escape as an unhandled promise rejection.
 */
export async function flushNow(): Promise<void> {
  if (state !== null) await drainAndTell(state);
}

/**
 * Read the server's changes in a pull that starts now, for a caller that knows
 * of a write there. Does nothing while the engine is off, and never rejects.
 */
export async function pullServerChanges(): Promise<void> {
  if (state === null) return;
  try {
    await pullFresh(state.adapters);
  } catch (error: unknown) {
    reportUncaught('pull', error);
  }
}

/** What waits to be sent, with the changes that the outbox did not take. */
export async function getPendingEntries(): Promise<OutboxEntry[]> {
  const queued = (await outboxGetAll()).filter((entry) => !entry.waitsFor);
  const unstored = state?.unstored.entries() ?? [];
  return [...queued.filter((entry) => state?.unstored.has(entry) !== true), ...unstored];
}

function queueLocalChange(s: EngineState, kind: SyncKind, change: AdapterChange): void {
  if (s.stopping) return;
  s.localBatch.push({ kind, change });
  if (s.localBatch.length > 1) return;
  queueMicrotask(() => {
    const batch = s.localBatch.splice(0);
    onLocalChanges(s, batch).catch((error: unknown) => reportUncaught('onLocalChange', error));
  });
}

async function onLocalChanges(s: EngineState, batch: readonly LocalChange[]): Promise<void> {
  const release = s.unstored.keep(batch, Date.now());
  try {
    await outboxEnqueueMany(batch.map(queueEntry));
    release();
  } catch (error: unknown) {
    scheduleDrain(s, OUTBOX_RETRY_MS);
    throw error;
  }
  scheduleDrain(s, 0);
  await refreshPendingCount();
  s.otherTabs.tell({ state: 'syncing' });
}

/**
 * A deletion of an item that was saved again since. The server would keep the
 * time of the deletion, and refuse the save when it comes.
 */
const isSuperseded = (s: EngineState, entry: OutboxEntry): boolean =>
  entry.op === 'delete' && s.unstored.has(entry);

// One timer serves every entry, so it keeps the earliest deadline asked of it:
// a long throttle must not hold back an entry due sooner. Waking early costs a
// drain that finds nothing due and sleeps until the soonest entry.
function scheduleDrain(s: EngineState, delayMs: number): void {
  if (s.stopping) return;
  const wait = Math.max(0, delayMs);
  const dueAt = Date.now() + wait;
  if (s.drainTimer !== null) {
    if (s.drainDueAt <= dueAt) return;
    clearTimeout(s.drainTimer);
  }
  s.drainDueAt = dueAt;
  s.drainTimer = setTimeout(() => {
    s.drainTimer = null;
    void drainAndTell(s);
  }, wait);
}

async function rehydrate(s: EngineState): Promise<void> {
  scheduleDrain(s, 0);
  await refreshPendingCount();
}

async function drainAndTell(s: EngineState): Promise<void> {
  let hasNews = true;
  try {
    hasNews = await drain(s);
  } catch (error: unknown) {
    reportUncaught('drain', error);
  }
  if (!hasNews) return;
  const { state: now, lastError } = useSyncStatusStore.getState();
  s.otherTabs.tell({ state: now, error: typeof lastError === 'string' ? lastError : undefined });
}

/** Resolves to whether it had an entry to send. */
async function drain(s: EngineState): Promise<boolean> {
  try {
    return await sendDue(s);
  } catch (error: unknown) {
    // The outbox could not be read or written, so its entries still wait, and
    // nothing in it says when to look again.
    scheduleDrain(s, OUTBOX_RETRY_MS);
    throw error;
  }
}

async function sendDue(s: EngineState): Promise<boolean> {
  // Every push would meet the same challenge. The entries stay queued and
  // drain after the page reloads.
  if (s.stopping || !s.sending || firewallChallenged()) return false;
  // A full store can refuse new entries and still give up the ones it has.
  const refusal = await s.unstored
    .queue(() => stopped(s))
    .then(
      () => null,
      (error: unknown) => ({ error })
    );
  const due = (await outboxGetDue()).filter((entry) => !isSuperseded(s, entry));
  // Held entries of a switched-off kind are not work in progress: they wait
  // without a request, and the status must still settle to idle.
  const served = due.filter((entry) => isKindServed(entry.kind));
  for (const entry of due) {
    if (!isKindServed(entry.kind)) {
      await outboxRescheduleWithoutAttempt(entry.kind, entry.id, UNSERVED_HOLD_MS);
    }
  }
  if (stopped(s)) return false;
  if (served.length > 0) {
    useSyncStatusStore.getState().beginSync();
    const sending = Promise.all(served.map((entry) => pushOne(s, entry)));
    s.otherTabs.noteSending(sending);
    await sending;
    // The status and the queue can belong to the next session by now.
    if (stopped(s)) return false;
  }
  await refreshPendingCount();
  // A pull under way sets the status itself when it ends.
  if (served.length > 0 && !stopped(s) && pullState.inFlight === null) {
    useSyncStatusStore.getState().settle();
  }
  await wakeForNextDue(s);
  if (refusal && !stopped(s)) throw refusal.error;
  return served.length > 0;
}

// A backoff can put an entry further out than the drain its failure asked for,
// so a drain that leaves entries waiting sleeps until the soonest rather than
// leaving them to the next edit, or to a pending timer set for a later one.
async function wakeForNextDue(s: EngineState): Promise<void> {
  if (s.stopping) return;
  const waiting = (await outboxGetAll()).filter((e) => !e.waitsFor && !isSuperseded(s, e));
  if (waiting.length === 0) return;
  scheduleDrain(s, Math.min(...waiting.map((entry) => entry.nextAttemptAt)) - Date.now());
}

async function pushOne(s: EngineState, entry: OutboxEntry): Promise<void> {
  const key = `${entry.kind}:${entry.id}`;
  const existing = s.inFlight.get(key);
  if (existing) return existing;

  const promise = (async () => {
    const kind: SyncKind = entry.kind;
    const adapter = s.adapters[kind];
    const unspent = s.unspentRetries.get(key);
    try {
      await sendOne(adapter, kind, entry, s);
    } catch (error: unknown) {
      // The server's answer cleared the count, but this device could not use it.
      if (unspent !== undefined) s.unspentRetries.set(key, unspent);
      if (!stopped(s)) await waitOutRejection(entry, s, error);
    } finally {
      s.inFlight.delete(key);
    }
  })();
  s.inFlight.set(key, promise);
  await promise;
}

async function sendOne(
  adapter: SyncAdapter,
  kind: SyncKind,
  entry: OutboxEntry,
  s: EngineState
): Promise<void> {
  // A drain starts its entries together, so one may meet the challenge while
  // another is still planning. Unsent entries stay queued.
  if (firewallChallenged()) {
    reportChallenged();
    return;
  }

  // Held unsent, with no attempt spent, while the server's switch for this
  // kind is off. The first manifest that lists it again queues what it lacks.
  if (!isKindServed(kind)) {
    await outboxRescheduleWithoutAttempt(entry.kind, entry.id, UNSERVED_HOLD_MS);
    scheduleDrain(s, UNSERVED_HOLD_MS);
    return;
  }

  if (entry.op === 'delete') {
    // The save can have come since this round chose its entries.
    if (isSuperseded(s, entry)) return;
    const res = await request(entry, s, {
      method: 'DELETE',
      headers: { [SYNC_DELETED_AT_HEADER]: String(entry.modifiedAt) },
    });
    // A reply landing after the stop belongs to no running session.
    if (res === null || stopped(s)) return;
    if (res.ok || res.status === 404 || res.status === 410) {
      await markPushSucceeded(entry, entry.modifiedAt);
      return;
    }
    if (res.status === 409) {
      await handleRefusedDelete(adapter, kind, entry, res, s);
      return;
    }
    await handleFailure(res, kind, entry, s);
    return;
  }

  // Read the latest snapshot at push time so a fresh edit during the
  // enqueue→push window goes out instead of a stale copy.
  // Planning can outlast the session (an inline fallback reads every mesh
  // file, and teardown fails an upload under way). Once stopped, neither its
  // push nor its failure belongs to the next account.
  const plan = await planPush(adapter, entry.id);
  if (stopped(s)) return;
  // Planning uploads meshes, and one of those uploads can meet the challenge.
  if (firewallChallenged()) {
    reportChallenged();
    return;
  }
  if (plan.status === 'skip') {
    await outboxMarkSuccess(entry, entry.modifiedAt);
    return;
  }
  if (plan.status === 'other-account') {
    await waitForAccount(entry, s);
    return;
  }
  if (plan.status === 'defer') {
    await backOff(kind, entry, s, plan.reason);
    return;
  }
  if (plan.status === 'throttle') {
    await waitOutThrottle(entry, s, plan.retryAfterMs);
    return;
  }
  const latest = plan.item;

  const body = syncPutBody(kind, latest.payload, latest.modifiedAt);

  const res = await request(entry, s, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (res === null || stopped(s)) return;

  if (res.ok) {
    await markPushSucceeded(entry, latest.modifiedAt);
    return;
  }
  if (res.status === 409) {
    await handleConflict(adapter, kind, entry, latest.modifiedAt, res, s);
    return;
  }
  if (res.status === 410) {
    // Tombstone: the server says this item was deleted on another device
    // *after* our edit. Surface a toast and drop the outbox entry —
    // the user has to re-edit (which re-enqueues) to resurrect.
    emitEngineEvent(s, {
      type: 'sync-error',
      reason: 'deleted-elsewhere',
      kind,
      id: entry.id,
    });
    await outboxMarkSuccess(entry, latest.modifiedAt);
    return;
  }
  if (res.status === 413) {
    emitEngineEvent(s, {
      type: 'sync-error',
      reason: 'quota',
      kind,
      id: entry.id,
      message: await safeReadError(res),
    });
    await outboxMarkSuccess(entry, latest.modifiedAt);
    useSyncStatusStore.getState().reportError('Quota exceeded');
    return;
  }
  if (res.status === MISSING_DEPENDENCY_STATUS) adapter.onMissing?.(await readMissing(res));
  await handleFailure(res, kind, entry, s);
}

async function request(
  entry: OutboxEntry,
  s: EngineState,
  init: RequestInit
): Promise<Response | null> {
  const headers = new Headers(init.headers);
  const account = entry.userId ?? accountOfPage();
  if (account !== null) headers.set(SYNC_ACCOUNT_HEADER, account);
  const res = await apiFetch(`/api/sync/${entry.kind}/${entry.id}`, { ...init, headers });
  if (await isForOtherAccount(res)) {
    if (!stopped(s)) await waitForAccount(entry, s);
    return null;
  }
  if (res.status !== 429) s.unspentRetries.delete(entry.key);
  return res;
}

async function isForOtherAccount(res: Response): Promise<boolean> {
  if (res.status !== 409) return false;
  try {
    const { code } = (await res.clone().json()) as { code?: unknown };
    return code === ACCOUNT_MISMATCH_CODE;
  } catch {
    // A 409 without a JSON body is not this refusal, so the caller handles it.
    return false;
  }
}

async function waitForAccount(entry: OutboxEntry, s: EngineState): Promise<void> {
  await retryUnspent(entry, s);
  if (stopped(s)) return;
  useSyncStatusStore.getState().reportOffline('Another account is signed in');
  if (s.askingForAccount !== null) return;
  s.askingForAccount = useSessionStore
    .getState()
    .refresh()
    .catch(() => undefined)
    .finally(() => {
      s.askingForAccount = null;
    });
}

/** Read through a call: an await can flip it, which narrowing cannot see. */
function stopped(s: EngineState): boolean {
  return s.stopping;
}

async function planPush(adapter: SyncAdapter, id: string): Promise<PushPlan<unknown>> {
  if (adapter.preparePush) return adapter.preparePush(id);
  const item = await adapter.get(id);
  return item ? { status: 'send', item } : { status: 'skip' };
}

async function readMissing(res: Response): Promise<string[]> {
  try {
    const { missing } = (await res.json()) as { missing?: unknown };
    return Array.isArray(missing) ? missing.filter((m): m is string => typeof m === 'string') : [];
  } catch {
    return [];
  }
}

type StoredEnvelope = Record<string, unknown> & { modifiedAt: number };

async function readStoredEnvelope(res: Response): Promise<StoredEnvelope | null> {
  try {
    const { stored } = (await res.json()) as { stored?: Partial<StoredEnvelope> | null };
    return typeof stored?.modifiedAt === 'number' ? (stored as StoredEnvelope) : null;
  } catch {
    // Without a readable copy, nothing is written here, and a later pull brings the copy.
    return null;
  }
}

async function writeStoredCopy(
  adapter: SyncAdapter,
  id: string,
  payload: unknown,
  { modifiedAt, schemaVersion }: StoredEnvelope,
  onKeptLocal?: () => void
): Promise<void> {
  const version = typeof schemaVersion === 'number' ? { schemaVersion } : {};
  const write = adapter.applyRemote({ id, payload, modifiedAt, ...version }, onKeptLocal);
  conflictWrites = Promise.all([conflictWrites, write.catch(() => undefined)]).then(
    () => undefined
  );
  await write;
}

async function handleRefusedDelete(
  adapter: SyncAdapter,
  kind: SyncKind,
  entry: OutboxEntry,
  res: Response,
  s: EngineState
): Promise<void> {
  const stored = await readStoredEnvelope(res);
  if (stopped(s)) return;
  const payload = stored?.[PAYLOAD_KEY[kind]];
  if (stored && payload !== undefined && stored.modifiedAt > entry.modifiedAt) {
    const waits = await waitsForBaseplate(s.adapters, kind, payload);
    const isDue = !waits && (await isStillQueued(entry));
    if (stopped(s)) return;
    if (isDue) await writeStoredCopy(adapter, entry.id, payload, stored);
  }
  if (stopped(s)) {
    await outboxMarkSuccess(entry, entry.modifiedAt);
    return;
  }
  pullState.lastIndexUpdatedAt = 0;
  await markPushSucceeded(entry, entry.modifiedAt);
}

async function handleConflict(
  adapter: SyncAdapter,
  kind: SyncKind,
  entry: OutboxEntry,
  pushedModifiedAt: number,
  res: Response,
  s: EngineState
): Promise<void> {
  const stored = await readStoredEnvelope(res);
  if (stopped(s)) return;
  if (stored) {
    const payload = stored[PAYLOAD_KEY[kind]];
    if (payload !== undefined) {
      const waits = await waitsForBaseplate(s.adapters, kind, payload);
      // It was here when the push read it, so it was deleted since: on this
      // device, or by the pull that looked for the baseplate. Only a layout has
      // that pull, and a design is also null when its mesh files are missing.
      const here = kind === 'layouts' ? await adapter.get(entry.id) : undefined;
      if (stopped(s)) return;
      if (here === null) {
        await markPushSucceeded(entry, entry.modifiedAt);
        return;
      }
      const replacedAt = Math.max(pushedModifiedAt, entry.modifiedAt);
      // A later pull brings this copy together with its baseplate, but it skips
      // a copy with the time of the one here. Only this entry can bring that one,
      // so it must not run out of attempts.
      if (waits && replacedAt === stored.modifiedAt) {
        await outboxRescheduleWithoutAttempt(entry.kind, entry.id, BASEPLATE_HOLD_MS);
        scheduleDrain(s, BASEPLATE_HOLD_MS);
        return;
      }
      // That pull can have written this copy too. An edit made since is not saved
      // yet, so a second write would replace it.
      const isPulled = here?.modifiedAt === stored.modifiedAt && replacedAt < stored.modifiedAt;
      const kept = { local: waits && !isPulled };
      if (!waits && !isPulled) {
        await writeStoredCopy(adapter, entry.id, payload, stored, () => {
          kept.local = true;
        });
      }
      if (!kept.local) {
        emitEngineEvent(s, { type: 'remote-replaced-local', kind, id: entry.id });
      } else if (entry.modifiedAt > stored.modifiedAt) {
        // The push went out with an earlier time than the save it was queued
        // for, so the server still needs that save.
        if (!stopped(s)) await backOff(kind, entry, s, 'Newer local copy not sent');
        return;
      }
    }
  }
  if (stopped(s)) await outboxMarkSuccess(entry, entry.modifiedAt);
  else await markPushSucceeded(entry, entry.modifiedAt);
}

async function handleFailure(
  res: Response,
  kind: SyncKind,
  entry: OutboxEntry,
  s: EngineState
): Promise<void> {
  if (isFirewallChallenge(res)) {
    reportChallenged();
    return;
  }
  if (res.status === 429) {
    await waitOutThrottle(entry, s, parseRetryAfter(res.headers.get('Retry-After')));
    return;
  }
  // 401 is handled by apiFetch (forced sign-out). Other 4xx gives up, except a
  // missing dependency, which the adapter puts on the server before the retry.
  // 5xx retries with backoff.
  const isClientError =
    res.status >= 400 &&
    res.status < 500 &&
    res.status !== 401 &&
    res.status !== MISSING_DEPENDENCY_STATUS;
  if (isClientError) {
    const message = await safeReadError(res);
    if (stopped(s)) return;
    emitEngineEvent(s, { type: 'sync-error', reason: 'gave-up', kind, id: entry.id, message });
    await outboxMarkSuccess(entry, entry.modifiedAt);
    if (stopped(s)) return;
    useSyncStatusStore.getState().reportError(`Push failed: ${message ?? `HTTP ${res.status}`}`);
    return;
  }
  await backOff(kind, entry, s, `HTTP ${res.status}`);
}

function reportChallenged(): void {
  useSyncStatusStore.getState().reportOffline('Firewall challenge');
}

async function waitOutThrottle(
  entry: OutboxEntry,
  s: EngineState,
  retryAfter: number | null
): Promise<void> {
  // `Retry-After: 0` would otherwise re-fire immediately.
  await retryUnspent(entry, s, retryAfter !== null && retryAfter > 0 ? retryAfter : undefined);
  if (stopped(s)) return;
  useSyncStatusStore.getState().reportOffline('Rate limited');
}

/** The push has no answer: the network is gone, or this device could not read or store the item. */
async function waitOutRejection(entry: OutboxEntry, s: EngineState, error: unknown): Promise<void> {
  await retryUnspent(entry, s);
  if (stopped(s)) return;
  const message = messageOf(error);
  if (isNetworkFailure(error)) useSyncStatusStore.getState().reportOffline(message);
  else useSyncStatusStore.getState().reportError(`Push failed: ${message}`);
}

/** Tries the entry again later, and spends no attempt of it. */
async function retryUnspent(entry: OutboxEntry, s: EngineState, delayMs?: number): Promise<void> {
  const prior = s.unspentRetries.get(entry.key) ?? 0;
  const wait = delayMs ?? rateLimitedBackoffMs(prior);
  if (delayMs === undefined) s.unspentRetries.set(entry.key, prior + 1);
  await outboxRescheduleWithoutAttempt(entry.kind, entry.id, wait);
  scheduleDrain(s, wait);
}

async function backOff(
  kind: SyncKind,
  entry: OutboxEntry,
  s: EngineState,
  reason: string
): Promise<void> {
  const result = await outboxMarkFailure(entry.kind, entry.id);
  if (stopped(s)) return;
  if (result === 'gave-up') {
    emitEngineEvent(s, {
      type: 'sync-error',
      reason: 'gave-up',
      kind,
      id: entry.id,
      message: reason,
    });
    useSyncStatusStore.getState().reportError(`Push failed: ${reason}`);
    return;
  }
  useSyncStatusStore.getState().reportOffline(reason);
  scheduleDrain(s, 1_000);
}

/**
 * Refresh `pendingCount` BEFORE calling `succeed()` — the status store's
 * idle/syncing transition reads pendingCount, and without this it would
 * see a stale count and stick on 'syncing' after the last item drains.
 */
async function markPushSucceeded(entry: OutboxEntry, pushedModifiedAt: number): Promise<void> {
  await outboxMarkSuccess(entry, pushedModifiedAt);
  await refreshPendingCount();
  useSyncStatusStore.getState().succeed('push');
}

async function safeReadError(res: Response): Promise<string | undefined> {
  try {
    const body = (await res.json()) as { error?: string };
    return body.error;
  } catch {
    return undefined;
  }
}

// Route fire-and-forget rejections into the status store so the UI
// surfaces them instead of letting them escape as window.unhandledrejection.
function reportUncaught(label: string, error: unknown): void {
  useSyncStatusStore.getState().reportError(`${label}: ${messageOf(error)}`);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function emitEngineEvent(s: EngineState, event: EngineEvent): void {
  for (const listener of s.listeners) {
    try {
      listener(event);
    } catch {
      /* listener errors must not break the engine */
    }
  }
}

// Test-only: peek at internal state.
export function __getEngineStateForTests(): EngineState | null {
  return state;
}
