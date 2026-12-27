import { apiFetch } from './apiFetch';
import { firewallChallenged, isFirewallChallenge } from './firewallChallenge';
import {
  enqueueMany as outboxEnqueueMany,
  getDue as outboxGetDue,
  getAll as outboxGetAll,
  markFailure as outboxMarkFailure,
  markSuccess as outboxMarkSuccess,
  rescheduleWithoutAttempt as outboxRescheduleWithoutAttempt,
  type OutboxEntry,
} from './outbox';
import { pullFresh, waitsForBaseplate } from './poller';
import { parseRetryAfter, rateLimitedBackoffMs } from './retryAfter';
import { pullState } from './pullState';
import { useSyncStatusStore } from './status';
import type { SyncState } from './status';
import { isKindServed } from './servedKinds';
import { refreshPendingCount } from './pendingCount';

const UNSERVED_HOLD_MS = 60_000;
/** Longer than the poll interval, so a pull can bring the baseplate meanwhile. */
const BASEPLATE_HOLD_MS = 60_000;
const OUTBOX_CHANNEL = 'gflt-sync-outbox';
/** How long past its time an upload waits for the tab that queued it. */
const OTHER_TAB_GRACE_MS = 5_000;
import type {
  AdapterChange,
  PushPlan,
  SyncAdapter,
  SyncAdapters,
  SyncKind,
} from './adapters/types';
import { MISSING_DEPENDENCY_STATUS, PAYLOAD_KEY, syncPutBody } from './payloadKey';

type ConflictReason = 'remote-newer' | 'deleted-elsewhere' | 'quota' | 'gave-up';

export type EngineEvent =
  | { type: 'sync-error'; reason: ConflictReason; kind: SyncKind; id: string; message?: string }
  | { type: 'remote-replaced-local'; kind: SyncKind; id: string };

export type EngineEventListener = (event: EngineEvent) => void;

/**
 * What a tab tells the others after it changed the outbox that they all share.
 * The tab that made a change uploads it, and the others show its status.
 */
interface OutboxNews {
  readonly state: SyncState;
  readonly error?: string;
}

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
  /** Set while an upload of any tab waits, see `coverOtherTabs`. */
  coverTimer: ReturnType<typeof setTimeout> | null;
  /** Set to true while `stop()` is tearing down — drainer skips its tail. */
  stopping: boolean;
  /**
   * Per-(kind, id) count of consecutive 429s without a server-provided
   * Retry-After. Drives `rateLimitedBackoffMs`'s exponent. Distinct from
   * `OutboxEntry.attempts` — that field is intentionally not bumped for
   * rate-limit responses so they don't burn the gave-up budget. Cleared
   * on any non-429 outcome for the same item.
   */
  rateLimitedRetries: Map<string, number>;
  /**
   * Changes reported in the current task, written to the outbox together. A
   * bulk write (a library folder import) reports hundreds in one task.
   */
  localBatch: Array<{ kind: SyncKind; change: AdapterChange }>;
  /** Null in a browser without `BroadcastChannel`: each pull reads the outbox too. */
  otherTabs: BroadcastChannel | null;
}

let state: EngineState | null = null;
/**
 * Every conflict write in progress: a 409 puts the server's copy over the
 * local one. `stop()` hands it back so a wipe can wait for it. Never rejects.
 */
let conflictWrites: Promise<unknown> = Promise.resolve();

/** Idempotent. Boot site (PR 4d) calls this on sign-in, `stop()` on sign-out. */
export function start(adapters: SyncAdapters): void {
  if (state !== null) return;
  const s: EngineState = {
    adapters,
    unsubscribers: [],
    inFlight: new Map(),
    listeners: new Set(),
    drainTimer: null,
    drainDueAt: 0,
    coverTimer: null,
    stopping: false,
    rateLimitedRetries: new Map(),
    localBatch: [],
    otherTabs:
      typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(OUTBOX_CHANNEL),
  };
  state = s;
  s.otherTabs?.addEventListener('message', ({ data }: MessageEvent<OutboxNews>) => {
    followOtherTab(s, data).catch((error: unknown) => reportUncaught('outbox', error));
  });

  for (const kind of Object.keys(adapters) as SyncKind[]) {
    const adapter = adapters[kind];
    s.unsubscribers.push(adapter.subscribe((change) => queueLocalChange(s, kind, change)));
  }

  const sendQueued = (): void => {
    rehydrate(s).catch((error: unknown) => reportUncaught('rehydrate', error));
  };
  pullState.onQueued = sendQueued;
  pullState.onCounted = () => {
    coverOtherTabs(s).catch((error: unknown) => reportUncaught('outbox', error));
  };
  sendQueued();
}

/** Settles once a conflict write already under way has landed. */
export function stop(): Promise<void> {
  if (state !== null) {
    state.stopping = true;
    for (const off of state.unsubscribers) off();
    if (state.drainTimer !== null) clearTimeout(state.drainTimer);
    if (state.coverTimer !== null) clearTimeout(state.coverTimer);
    state.listeners.clear();
    state.otherTabs?.close();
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
 * rejection (typically a network `TypeError: Failed to fetch`) is routed into
 * the status store the same way `scheduleDrain` does, not propagated. The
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

export async function getPendingEntries(): Promise<OutboxEntry[]> {
  return outboxGetAll();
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

async function onLocalChanges(
  s: EngineState,
  batch: ReadonlyArray<{ kind: SyncKind; change: AdapterChange }>
): Promise<void> {
  await outboxEnqueueMany(
    batch.map(({ kind, change }) => ({
      kind,
      id: change.id,
      modifiedAt: change.modifiedAt,
      op: change.kind,
    }))
  );
  await refreshPendingCount();
  tellOtherTabs(s, { state: 'syncing' });
  scheduleDrain(s, 0);
}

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
  await refreshPendingCount();
  scheduleDrain(s, 0);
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
  tellOtherTabs(s, { state: now, error: typeof lastError === 'string' ? lastError : undefined });
}

/** Resolves to whether it had an entry to send. */
async function drain(s: EngineState): Promise<boolean> {
  // Every push would meet the same challenge. The entries stay queued and
  // drain after the page reloads.
  if (s.stopping || firewallChallenged()) return false;
  const due = await outboxGetDue();
  // Held entries of a switched-off kind are not work in progress: they wait
  // without a request, and the status must still settle to idle.
  const served = due.filter((entry) => isKindServed(entry.kind));
  for (const entry of due) {
    if (!isKindServed(entry.kind)) {
      await outboxRescheduleWithoutAttempt(entry.kind, entry.id, UNSERVED_HOLD_MS);
    }
  }
  if (served.length > 0) {
    useSyncStatusStore.getState().beginSync();
    await Promise.all(served.map((entry) => pushOne(s, entry)));
  }
  await refreshPendingCount();
  await wakeForNextDue(s);
  return served.length > 0;
}

function tellOtherTabs(s: EngineState, news: OutboxNews): void {
  if (!s.stopping) s.otherTabs?.postMessage(news);
}

async function followOtherTab(s: EngineState, news: OutboxNews): Promise<void> {
  await refreshPendingCount();
  // After a send that an error stopped, such as a lost network, a try from here
  // would end the same way and be news again. The next pull that works looks.
  if (news.state !== 'error') await coverOtherTabs(s);
  // A pull under way reads the outbox and settles the status when it ends.
  if (s.stopping || pullState.inFlight) return;
  const status = useSyncStatusStore.getState();
  if (news.state === 'offline') status.reportOffline(news.error);
  else if (news.state === 'error' && news.error !== undefined) status.reportError(news.error);
  else if (status.pendingCount > 0) status.beginSync();
  else status.succeed('push');
}

/**
 * A tab can close before it has sent what it queued, so each tab sends what
 * still waits some time after it was due. An open tab has sent its entry by then,
 * or put it off, and its news starts the wait again.
 */
async function coverOtherTabs(s: EngineState): Promise<void> {
  const dueAt = await nextAttemptAt();
  if (s.stopping) return;
  if (s.coverTimer !== null) clearTimeout(s.coverTimer);
  s.coverTimer = null;
  if (dueAt === null) return;
  s.coverTimer = setTimeout(
    () => {
      s.coverTimer = null;
      void drainAndTell(s);
    },
    Math.max(0, dueAt - Date.now()) + OTHER_TAB_GRACE_MS
  );
}

/** When the soonest entry is due, or null with an empty outbox. */
async function nextAttemptAt(): Promise<number | null> {
  const waiting = await outboxGetAll();
  return waiting.length === 0 ? null : Math.min(...waiting.map((entry) => entry.nextAttemptAt));
}

// A backoff can put an entry further out than the drain its failure asked for,
// so a drain that leaves entries waiting sleeps until the soonest rather than
// leaving them to the next edit, or to a pending timer set for a later one.
async function wakeForNextDue(s: EngineState): Promise<void> {
  if (s.stopping) return;
  const dueAt = await nextAttemptAt();
  if (dueAt !== null) scheduleDrain(s, dueAt - Date.now());
}

async function pushOne(s: EngineState, entry: OutboxEntry): Promise<void> {
  const key = `${entry.kind}:${entry.id}`;
  const existing = s.inFlight.get(key);
  if (existing) return existing;

  const promise = (async () => {
    const kind: SyncKind = entry.kind;
    const adapter = s.adapters[kind];
    try {
      await sendOne(adapter, kind, entry, s);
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
  const url = `/api/sync/${kind}/${entry.id}`;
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
    const res = await apiFetch(url, { method: 'DELETE' });
    // A reply landing after the stop belongs to no running session.
    if (stopped(s)) return;
    if (res.ok || res.status === 404 || res.status === 410) {
      s.rateLimitedRetries.delete(`${entry.kind}:${entry.id}`);
      await markPushSucceeded(entry, entry.modifiedAt);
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
  const plan = await planPush(adapter, entry.id).catch((error: unknown) => {
    if (stopped(s)) return null;
    throw error;
  });
  if (stopped(s) || plan === null) return;
  // Planning uploads meshes, and one of those uploads can meet the challenge.
  if (firewallChallenged()) {
    reportChallenged();
    return;
  }
  if (plan.status === 'skip') {
    await outboxMarkSuccess(entry, entry.modifiedAt);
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

  const res = await apiFetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (stopped(s)) return;

  if (res.ok) {
    s.rateLimitedRetries.delete(`${entry.kind}:${entry.id}`);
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

async function handleConflict(
  adapter: SyncAdapter,
  kind: SyncKind,
  entry: OutboxEntry,
  pushedModifiedAt: number,
  res: Response,
  s: EngineState
): Promise<void> {
  let stored: (Record<string, unknown> & { modifiedAt?: number }) | null;
  try {
    const body = (await res.json()) as {
      stored?: Record<string, unknown> & { modifiedAt?: number };
    };
    stored = body.stored ?? null;
  } catch {
    stored = null;
  }
  if (stopped(s)) return;
  if (stored && typeof stored.modifiedAt === 'number') {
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
        const copy = {
          id: entry.id,
          payload,
          modifiedAt: stored.modifiedAt,
          ...(typeof stored.schemaVersion === 'number'
            ? { schemaVersion: stored.schemaVersion }
            : {}),
        };
        const write = adapter.applyRemote(copy, () => {
          kept.local = true;
        });
        conflictWrites = Promise.all([conflictWrites, write.catch(() => undefined)]).then(
          () => undefined
        );
        await write;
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
  // 429: don't burn the attempts budget on server throttling. `attempts`
  // stays at 0 so MAX_ATTEMPTS doesn't trip — but we still need an
  // escalating delay across consecutive 429s, so track that in a separate
  // per-(kind, id) counter on the engine state. `Retry-After` overrides
  // the counter entirely (server knows best).
  if (isFirewallChallenge(res)) {
    reportChallenged();
    return;
  }
  if (res.status === 429) {
    await waitOutThrottle(entry, s, parseRetryAfter(res.headers.get('Retry-After')));
    return;
  }
  // Any non-429 outcome for this item resets the rate-limit counter so
  // an unrelated transient failure doesn't carry yesterday's exponent.
  s.rateLimitedRetries.delete(`${entry.kind}:${entry.id}`);
  // 401 is handled by apiFetch (forced sign-out). Other 4xx gives up, except a
  // missing dependency, which the adapter puts on the server before the retry.
  // 5xx / network retries with backoff.
  const isClientError =
    res.status >= 400 &&
    res.status < 500 &&
    res.status !== 401 &&
    res.status !== MISSING_DEPENDENCY_STATUS;
  if (isClientError) {
    emitEngineEvent(s, {
      type: 'sync-error',
      reason: 'gave-up',
      kind,
      id: entry.id,
      message: await safeReadError(res),
    });
    await outboxMarkSuccess(entry, entry.modifiedAt);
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
  const key = `${entry.kind}:${entry.id}`;
  // `Retry-After: 0` would otherwise pass through `??` and re-fire immediately.
  let delayMs: number;
  if (retryAfter !== null && retryAfter > 0) {
    delayMs = retryAfter;
  } else {
    const prior = s.rateLimitedRetries.get(key) ?? 0;
    delayMs = rateLimitedBackoffMs(prior);
    s.rateLimitedRetries.set(key, prior + 1);
  }
  await outboxRescheduleWithoutAttempt(entry.kind, entry.id, delayMs);
  useSyncStatusStore.getState().reportOffline('Rate limited');
  scheduleDrain(s, delayMs);
}

async function backOff(
  kind: SyncKind,
  entry: OutboxEntry,
  s: EngineState,
  reason: string
): Promise<void> {
  const result = await outboxMarkFailure(entry.kind, entry.id);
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
  const message = error instanceof Error ? error.message : String(error);
  useSyncStatusStore.getState().reportError(`${label}: ${message}`);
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
