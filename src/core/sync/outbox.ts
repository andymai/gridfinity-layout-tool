/**
 * Outbox — IndexedDB-backed pending-push queue for the sync engine.
 *
 * Local saves enqueue an entry here. The engine drains it by sending each
 * entry to `/api/sync/{kind}/[id]`; failures get exponential backoff and
 * stay in IndexedDB so they survive a reload.
 *
 * Why IndexedDB and not in-memory:
 *   - The user might close the tab between a save and a network round-trip.
 *   - Mobile browsers aggressively suspend tabs; in-memory state is lost.
 *   - We already have IDB in the codebase (cqrs eventStore, layouts, designs).
 *
 * Schema is intentionally minimal: one record per (kind, id) — newer
 * enqueues for the same item REPLACE the prior entry (we don't queue
 * intermediate states, we always push the latest local snapshot).
 */

import { tryCatchAsync } from '@/core/result';
import type { Result, StorageError } from '@/core/result';
import { createDbAccessor } from '@/core/storage/backends/openSingleton';
import { classifyStorageError } from '@/core/storage/errorUtils';
import type { SyncKind } from './adapters/types';
import { accountOfPage } from '@/core/sync/lastSignedInUser';

export type { SyncKind };

const DB_NAME = 'gridfinity-sync-outbox-db';
const DB_VERSION = 1;
const STORE_NAME = 'outbox';

/**
 * One pending push. The engine reads this, fetches the actual payload
 * via the adapter at push time (so we always send the latest local
 * snapshot, not a stale serialized copy), and PUTs to the server.
 */
export interface OutboxEntry {
  /** `${kind}:${id}` — primary key. Re-enqueuing the same item upserts. */
  key: string;
  kind: SyncKind;
  id: string;
  /**
   * Local mtime at enqueue time. Used as the `modifiedAt` we send to
   * the server. The server applies LWW against this value.
   */
  modifiedAt: number;
  /** `'put'` for create/update, `'delete'` for tombstone. */
  op: 'put' | 'delete';
  /** Number of failed pushes so far. 0 on first enqueue. */
  attempts: number;
  /** `Date.now() + backoffDelay` — drainer skips entries until this passes. */
  nextAttemptAt: number;
  /** When the entry was first added (for telemetry / debugging). */
  enqueuedAt: number;
  /**
   * The only account that the change may go to. An entry from an older version
   * has none, and goes to whoever is signed in.
   */
  userId?: string;
  /** What must come before any tab may send a delete that a page queued with no session. */
  waitsFor?: ProvisionalWait;
}

export type ProvisionalWait = 'answer' | 'comparison';

const BASE_DELAY_MS = 1_000;
const MAX_DELAY_MS = 5 * 60 * 1_000; // cap at 5 minutes
/**
 * Maximum push attempts before we give up on an entry. After this, the
 * caller should surface a permanent-failure toast and the user has to
 * re-edit (which re-enqueues with attempts=0).
 */
export const MAX_ATTEMPTS = 8;

const outboxDb = createDbAccessor({
  name: DB_NAME,
  version: DB_VERSION,
  upgrade(upgradeDb) {
    if (!upgradeDb.objectStoreNames.contains(STORE_NAME)) {
      const store = upgradeDb.createObjectStore(STORE_NAME, { keyPath: 'key' });
      store.createIndex('byNextAttempt', 'nextAttemptAt', { unique: false });
    }
  },
});

function entryKey(kind: SyncKind, id: string): string {
  return `${kind}:${id}`;
}

/**
 * Compute the backoff delay for `attempts`. Exponential with cap:
 *   attempts=0 → 1s   (first retry)
 *   attempts=1 → 2s
 *   attempts=2 → 4s
 *   ...
 *   attempts=8+ → MAX_DELAY_MS
 */
export function backoffDelayMs(attempts: number): number {
  const raw = BASE_DELAY_MS * 2 ** Math.max(0, attempts);
  return Math.min(raw, MAX_DELAY_MS);
}

/**
 * Enqueue (or replace) a push for `(kind, id)`. The engine treats the
 * outbox as "what's the latest local snapshot we owe the server?", not
 * a history of every intermediate save — newer enqueues for the same
 * item supersede prior ones.
 *
 * Resets `attempts` to 0 and `nextAttemptAt` to now so the drainer
 * picks it up immediately (next user edit = retry signal too).
 */
export interface EnqueueInput {
  kind: SyncKind;
  id: string;
  modifiedAt: number;
  op: 'put' | 'delete';
  isOfOtherTab?: true;
}

export async function enqueue(input: EnqueueInput): Promise<void> {
  await enqueueMany([input]);
}

/**
 * One try, not `outboxDb.run()`: the entries are blind upserts, and a second
 * try could land after a later change from another page. Neither the clock
 * nor the store can tell which came first. A failure goes to the caller, and
 * the next call opens a new connection.
 */
export async function enqueueMany(inputs: readonly EnqueueInput[]): Promise<void> {
  if (inputs.length === 0) return;
  // Before the wait: another account can sign in on this page meanwhile.
  const userId = accountOfPage();
  const db = await outboxDb.get();
  const now = Date.now();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const writes: Promise<unknown>[] = [];
  for (const input of inputs) {
    if (input.isOfOtherTab) {
      const key = entryKey(input.kind, input.id);
      const queued = (await tx.store.get(key)) as OutboxEntry | undefined;
      const isAnswered =
        queued !== undefined &&
        isOfAccount(queued, userId) &&
        queued.modifiedAt >= input.modifiedAt;
      if (isAnswered) continue;
    }
    writes.push(tx.store.put(newEntry(input, now, userId)));
  }
  await Promise.all([...writes, tx.done]);
}

/**
 * Queue an item from a list that was read at `listedAt`, and can be out of date
 * by now: a later save or a delete that is queued already stays. So does each
 * change queued since the read, whatever its `modifiedAt`: the item can have its
 * time from a device whose clock is ahead of this one.
 */
export async function enqueueUnlessNewer(input: EnqueueInput, listedAt: number): Promise<void> {
  const userId = accountOfPage();
  const db = await outboxDb.get();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const queued = (await tx.store.get(entryKey(input.kind, input.id))) as OutboxEntry | undefined;
  const isNewer =
    queued !== undefined &&
    isOfAccount(queued, userId) &&
    (queued.enqueuedAt >= listedAt ||
      queued.modifiedAt > input.modifiedAt ||
      (queued.op === 'delete' && queued.modifiedAt === input.modifiedAt));
  if (!isNewer) await tx.store.put(newEntry(input, Date.now(), userId));
  await tx.done;
}

export async function noteProvisional(
  inputs: readonly EnqueueInput[],
  userId: string,
  firstWait: ProvisionalWait
): Promise<void> {
  const db = await outboxDb.get();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  for (const input of inputs) {
    const key = entryKey(input.kind, input.id);
    const queued = (await tx.store.get(key)) as OutboxEntry | undefined;
    if (queued !== undefined && !isOfAccount(queued, userId)) continue;
    const isDeleteWaiting = queued?.op === 'delete';
    if (input.op === 'delete') {
      const isAnswered = isDeleteWaiting && queued.waitsFor !== 'answer';
      const waitsFor = isAnswered ? 'comparison' : firstWait;
      await tx.store.put({ ...newEntry(input, Date.now(), userId), waitsFor });
    } else if (isDeleteWaiting) {
      await tx.store.delete(key);
    }
  }
  await tx.done;
}

/** In one transaction, puts back what `settle` gives for each entry that waits, or takes it out. */
export async function settleProvisional(
  settle: (entry: OutboxEntry) => OutboxEntry | null
): Promise<void> {
  const db = await outboxDb.get();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  for (const entry of (await tx.store.getAll()) as OutboxEntry[]) {
    if (entry.waitsFor === undefined) continue;
    const settled = settle(entry);
    if (settled === null) await tx.store.delete(entry.key);
    else await tx.store.put(settled);
  }
  await tx.done;
}

export function newEntry(
  input: EnqueueInput,
  now: number,
  userId: string | null = accountOfPage()
): OutboxEntry {
  return {
    key: entryKey(input.kind, input.id),
    kind: input.kind,
    id: input.id,
    modifiedAt: input.modifiedAt,
    op: input.op,
    attempts: 0,
    nextAttemptAt: now,
    enqueuedAt: now,
    ...(userId !== null && { userId }),
  };
}

function isOfAccount(entry: OutboxEntry, userId: string | null): boolean {
  return entry.userId === undefined || entry.userId === userId;
}

/**
 * Read each entry that may go to the account of this page. A change of another
 * account stays stored and does not show here.
 */
export async function getAll(): Promise<OutboxEntry[]> {
  const db = await outboxDb.get();
  const entries = (await db.getAll(STORE_NAME)) as OutboxEntry[];
  const userId = accountOfPage();
  return entries.filter((entry) => isOfAccount(entry, userId));
}

/** Whether a delete of the item waits here now. */
export async function isDeleteQueued(kind: SyncKind, id: string): Promise<boolean> {
  const db = await outboxDb.get();
  const queued = (await db.get(STORE_NAME, entryKey(kind, id))) as OutboxEntry | undefined;
  return queued?.op === 'delete' && isOfAccount(queued, accountOfPage());
}

/**
 * Read entries whose `nextAttemptAt` has passed — i.e. entries the
 * drainer should attempt right now. Returned in oldest-first order
 * by `enqueuedAt` so retries don't starve fresh items.
 */
export async function getDue(now: number = Date.now()): Promise<OutboxEntry[]> {
  const all = await getAll();
  return all
    .filter((e) => e.nextAttemptAt <= now && !e.waitsFor)
    .sort((a, b) => a.enqueuedAt - b.enqueuedAt);
}

/**
 * Mark a successful push of `drained`, the entry the engine read before
 * sending, which carried the item's state as of send time.
 *
 * That covers `drained` whatever its mtime. An entry queued before a change
 * the engine never heard (a save before the app knows who is signed
 * in) is older than what gets pushed, and matching on mtime alone
 * would leave it due forever, re-sent back to back.
 *
 * An entry that replaced `drained` during the push stays unless it is the
 * same op at the pushed mtime. Replacement is told by identity, not mtime
 * order: a clock that steps back can stamp a later save below the pushed
 * snapshot, and a delete can land on the very millisecond of one.
 */
export async function markSuccess(drained: OutboxEntry, pushedModifiedAt: number): Promise<void> {
  await outboxDb.run(async (db) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const current = (await store.get(drained.key)) as OutboxEntry | undefined;
    const covered =
      current !== undefined &&
      (isSameEntry(current, drained) ||
        (current.op === drained.op && current.modifiedAt === pushedModifiedAt));
    if (covered) await store.delete(drained.key);
    await tx.done;
  });
}

export async function isStillQueued(entry: OutboxEntry): Promise<boolean> {
  const db = await outboxDb.get();
  const current = (await db.get(STORE_NAME, entry.key)) as OutboxEntry | undefined;
  return current !== undefined && isSameEntry(current, entry);
}

function isSameEntry(a: OutboxEntry, b: OutboxEntry): boolean {
  return a.enqueuedAt === b.enqueuedAt && Object.is(a.modifiedAt, b.modifiedAt) && a.op === b.op;
}

/**
 * Mark a failed push. Increments `attempts` and reschedules with
 * exponential backoff. If `attempts` reaches `MAX_ATTEMPTS`, the
 * entry is removed and the function returns `'gave-up'` so the
 * caller can surface a permanent-failure toast.
 */
export async function markFailure(kind: SyncKind, id: string): Promise<'rescheduled' | 'gave-up'> {
  return outboxDb.run(async (db) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const current = (await store.get(entryKey(kind, id))) as OutboxEntry | undefined;
    if (!current) {
      await tx.done;
      return 'rescheduled';
    }
    const nextAttempts = current.attempts + 1;
    if (nextAttempts >= MAX_ATTEMPTS) {
      await store.delete(current.key);
      await tx.done;
      return 'gave-up';
    }
    // Use the pre-increment value as the backoff index. With attempts=0
    // (no failures yet) the first failure schedules `backoffDelayMs(0) = 1s`,
    // matching the documented sequence (1s, 2s, 4s, ...).
    await store.put({
      ...current,
      attempts: nextAttempts,
      nextAttemptAt: Date.now() + backoffDelayMs(current.attempts),
    });
    await tx.done;
    return 'rescheduled';
  });
}

// Reschedule for 429 throttling without consuming the MAX_ATTEMPTS budget.
export async function rescheduleWithoutAttempt(
  kind: SyncKind,
  id: string,
  delayMs: number
): Promise<void> {
  await outboxDb.run(async (db) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const current = (await store.get(entryKey(kind, id))) as OutboxEntry | undefined;
    if (!current) {
      await tx.done;
      return;
    }
    await store.put({
      ...current,
      nextAttemptAt: Date.now() + Math.max(0, delayMs),
    });
    await tx.done;
  });
}

/**
 * Remove an entry without success/failure semantics. Used when the
 * engine determines an entry is no longer applicable (e.g. user
 * signed out before we drained it).
 *
 * One try, for the reason {@link enqueueMany} gives: `db.delete` would try
 * again, and could delete a later change from another page.
 */
export async function discard(kind: SyncKind, id: string): Promise<void> {
  const db = await outboxDb.get();
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await Promise.all([tx.store.delete(entryKey(kind, id)), tx.done]);
}

export async function discardDeletesOfNoAccount(): Promise<void> {
  await discardWhere((entry) => entry.op === 'delete' && entry.userId === undefined);
}

export async function clearAllButDeletesOfAccounts(): Promise<void> {
  await discardWhere((entry) => entry.op !== 'delete' || entry.userId === undefined);
}

export function discardOfAccount(userId: string): Promise<Result<void, StorageError>> {
  return tryCatchAsync(
    () => discardWhere((entry) => entry.userId === userId),
    (error) => classifyStorageError(error, 'indexedDB')
  );
}

async function discardWhere(isDropped: (entry: OutboxEntry) => boolean): Promise<void> {
  const db = await outboxDb.get();
  if (!((await db.getAll(STORE_NAME)) as OutboxEntry[]).some(isDropped)) return;
  const tx = db.transaction(STORE_NAME, 'readwrite');
  const dropped = ((await tx.store.getAll()) as OutboxEntry[]).filter(isDropped);
  await Promise.all([...dropped.map((entry) => tx.store.delete(entry.key)), tx.done]);
}

/**
 * Drop everything. Used on sign-out (PR 5) to prevent stale items
 * leaking into the next signed-in user's outbox if they sign in on
 * the same device.
 */
export async function clearAll(): Promise<void> {
  const db = await outboxDb.get();
  await db.clear(STORE_NAME);
}

/**
 * Test-only: forget the cached DB connection so the next call opens
 * fresh. Vitest's IndexedDB cleanup between tests is per-DB-name; we
 * still need to drop the connection this module holds.
 */
export function __resetForTests(): void {
  outboxDb.close();
}
