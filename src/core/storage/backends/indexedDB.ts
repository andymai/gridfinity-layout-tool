/**
 * IndexedDB backend for storing layouts with compression.
 * Uses the `idb` library for a promise-based API.
 *
 * Storage structure:
 * - Database: 'gridfinity-db'
 * - Object stores:
 *   - 'layouts': Local layout data (key: layout id)
 *   - 'snapshots': Periodic layout snapshots for version history (key: snapshot id)
 *   - 'library': Library index metadata (key: 'index')
 *   - 'ml-data': ML telemetry data like label sizes (key: data id)
 *   - 'shared-with-me': Shared layout entries (key: 'entries')
 */

import type { IDBPDatabase } from 'idb';
import { compressLayout, decompressLayout } from '@/shared/utils';
import { isDatabaseMissing, MissingDatabaseError } from '@/shared/utils/missingDatabase';
import type {
  Layout,
  LayoutId,
  LayoutLibrary,
  CompressedSnapshot,
  SharedWithMeEntry,
} from '@/core/types';
import { layoutId as toLayoutId } from '@/core/types';
import {
  LAYOUTS_STORE,
  LAYOUT_DB_NAME,
  LAYOUT_KEY_PREFIX,
  LEGACY_STORAGE_KEY,
  LIBRARY_INDEX_KEY,
  LIBRARY_STORE,
  MADE_WITHOUT_DATABASE_KEY,
  REMOVED_LAYOUTS_KEY,
} from '@/core/storage/storageKeys';
import { isAppDataCleared } from '../dataCleared';
import { isUsableIndex } from '@/core/storage/libraryUtils';
import {
  getAllKeysWithPrefix,
  loadFromLocalStorage,
  loadLayout as loadLocalLayout,
} from '@/core/storage/backends/localStorage';
import { createDbAccessor, markStorageErrorReported } from '@/core/storage/backends/openSingleton';

const DB_NAME = LAYOUT_DB_NAME;
const DB_VERSION = 3;

// Store names
const SNAPSHOTS_STORE = 'snapshots';
const LIBRARY_KEY = LIBRARY_INDEX_KEY;
const ML_DATA_STORE = 'ml-data';
const SHARED_WITH_ME_STORE = 'shared-with-me';
const SHARED_WITH_ME_KEY = 'entries';

const layoutDb = createDbAccessor({
  name: DB_NAME,
  version: DB_VERSION,
  upgrade(db) {
    // Create layouts store if it doesn't exist
    if (!db.objectStoreNames.contains(LAYOUTS_STORE)) {
      db.createObjectStore(LAYOUTS_STORE);
    }
    // v2: Create snapshots store with layoutId index
    if (!db.objectStoreNames.contains(SNAPSHOTS_STORE)) {
      const store = db.createObjectStore(SNAPSHOTS_STORE, { keyPath: 'id' });
      store.createIndex('byLayoutId', 'layoutId', { unique: false });
    }
    // v2: Create library store for library index metadata
    if (!db.objectStoreNames.contains(LIBRARY_STORE)) {
      db.createObjectStore(LIBRARY_STORE);
    }
    // v3: ML data store (label sizes, etc.)
    if (!db.objectStoreNames.contains(ML_DATA_STORE)) {
      db.createObjectStore(ML_DATA_STORE);
    }
    // v3: Shared-with-me entries
    if (!db.objectStoreNames.contains(SHARED_WITH_ME_STORE)) {
      db.createObjectStore(SHARED_WITH_ME_STORE);
    }
  },
});

let openFailureReported = false;

/**
 * Once for each page load, because every save and load opens again after a failure.
 * The imports are dynamic because the analytics modules pull stores into their
 * graph, which storage must not depend on statically. A report before PostHog has
 * started is dropped, and the app opens the database earlier than that.
 */
async function reportOpenFailure(cause: unknown): Promise<void> {
  if (cause instanceof MissingDatabaseError) return;
  markStorageErrorReported(cause);
  if (openFailureReported) return;
  openFailureReported = true;
  try {
    const [{ whenPosthogReady }, { captureException }] = await Promise.all([
      import('@/shared/analytics/posthog/init'),
      import('@/shared/analytics/posthog/eventsErrors'),
    ]);
    await whenPosthogReady();
    captureException(cause instanceof Error ? cause : new Error(String(cause)), {
      source: 'indexeddb',
      idb_database: DB_NAME,
      idb_step: 'open',
    });
  } catch {
    // Storage must work without analytics.
  }
}

/**
 * Open and return the layout database.
 * Creates the database and object stores if they don't exist.
 */
export function openLayoutDatabase(): Promise<IDBPDatabase> {
  return layoutDb.get().catch((error: unknown) => {
    void reportOpenFailure(error);
    throw error;
  });
}

/**
 * Whether the layout database opens. A probe of any other database can fail while
 * the layouts are readable.
 */
export async function isIndexedDBAvailable(): Promise<boolean> {
  if (typeof indexedDB === 'undefined') {
    return false;
  }

  try {
    await openLayoutDatabase();
    return true;
  } catch {
    // `openLayoutDatabase` has reported the cause.
    return false;
  }
}

/**
 * Save a layout to IndexedDB with compression.
 */
export async function saveLayout(id: string, layout: Layout): Promise<void> {
  const db = await openLayoutDatabase();
  if (isAppDataCleared()) return;
  const compressed = compressLayout(layout);
  await db.put(LAYOUTS_STORE, compressed, id);
}

interface WritableStore {
  get(key: string): Promise<unknown>;
  getAll(): Promise<unknown[]>;
  getAllKeys(): Promise<unknown[]>;
  put(value: unknown, key: string): Promise<unknown>;
}

export interface UnlistedLayout {
  readonly id: string;
  readonly content: unknown;
}

export type NextIndex<Next> = (
  stored: LayoutLibrary | null,
  unlisted?: readonly UnlistedLayout[],
  removed?: ReadonlySet<string>
) => Next;

interface IndexRead {
  readonly stored: LayoutLibrary | null;
  readonly removed: ReadonlySet<string>;
}

async function readIndex(library: WritableStore): Promise<IndexRead> {
  const [index, removed] = await Promise.all([
    library.get(LIBRARY_KEY),
    library.get(REMOVED_LAYOUTS_KEY),
  ]);
  return {
    stored: isUsableIndex(index) ? index : null,
    removed: new Set(Array.isArray(removed) ? (removed as string[]) : []),
  };
}

function isWaitingForList(id: LayoutId): boolean {
  const made = loadFromLocalStorage<unknown>(MADE_WITHOUT_DATABASE_KEY);
  return made.ok && made.value === id;
}

async function writeIndex(
  library: WritableStore,
  { stored, removed }: IndexRead,
  next: LayoutLibrary,
  unlisted: readonly UnlistedLayout[] = []
): Promise<void> {
  const known = [
    ...(stored?.entries ?? []),
    ...unlisted.filter(({ id }) => !isWaitingForList(toLayoutId(id))),
  ];
  const nowRemoved = new Set<string>([...removed, ...known.map(({ id }) => id)]);
  for (const { id } of next.entries) nowRemoved.delete(id);
  await Promise.all([
    library.put(next, LIBRARY_KEY),
    library.put([...nowRemoved], REMOVED_LAYOUTS_KEY),
  ]);
}

function layoutKeysInLocalStorage(): string[] | null {
  try {
    return getAllKeysWithPrefix(LAYOUT_KEY_PREFIX);
  } catch (error) {
    console.warn('[indexedDB] Cannot list the layouts in localStorage:', error);
    return null;
  }
}

function idsOfContents(databaseKeys: readonly unknown[], localKeys: string[] | null): string[] {
  const keys = new Set([...databaseKeys.map(String), ...(localKeys ?? [])]);
  return [...keys]
    .filter((key) => key.startsWith(LAYOUT_KEY_PREFIX) && key !== LEGACY_STORAGE_KEY)
    .map((key) => key.slice(LAYOUT_KEY_PREFIX.length));
}

async function readUnlisted(
  layouts: WritableStore,
  { stored, removed }: IndexRead
): Promise<UnlistedLayout[]> {
  if (stored) return [];
  const [keys, contents] = await Promise.all([layouts.getAllKeys(), layouts.getAll()]);
  const compressed = new Map(keys.map((key, i) => [String(key), contents[i] as string]));
  return idsOfContents(keys, layoutKeysInLocalStorage())
    .filter((id) => !removed.has(id))
    .map((id) => {
      const key = `${LAYOUT_KEY_PREFIX}${id}`;
      const copy = loadLocalLayout(key);
      const content = decompressLayout(compressed.get(key) ?? '') ?? (copy.ok ? copy.value : null);
      return { id, content };
    });
}

export async function noteUnlistedLayouts(): Promise<void> {
  await layoutDb.run(async (db) => {
    if (isAppDataCleared()) return;
    const tx = db.transaction([LAYOUTS_STORE, LIBRARY_STORE], 'readwrite');
    const library = tx.objectStore(LIBRARY_STORE);
    const [read, keys] = await Promise.all([
      readIndex(library),
      tx.objectStore(LAYOUTS_STORE).getAllKeys(),
    ]);
    if (read.stored) {
      const localKeys = layoutKeysInLocalStorage();
      const contents = idsOfContents(keys, localKeys).filter(
        (id) => read.removed.has(id) || !isWaitingForList(toLayoutId(id))
      );
      const removed = new Set(localKeys ? contents : [...read.removed, ...contents]);
      await writeIndex(library, { stored: read.stored, removed }, read.stored);
    }
    await tx.done;
  });
}

/**
 * Writes a layout and the library index in one transaction. `nextIndex` gets
 * the stored index and returns the index to write, or null to write nothing.
 * IndexedDB runs one readwrite transaction on these stores at a time across
 * every tab, so no other tab can save between the read and the writes.
 * `nextIndex` runs again if the connection is lost and the write runs again.
 *
 * @returns The index it wrote, or null when it wrote nothing
 */
export async function saveLayoutAndIndex(
  key: string,
  layout: Layout,
  nextIndex: NextIndex<LayoutLibrary | null>
): Promise<LayoutLibrary | null> {
  const compressed = compressLayout(layout);
  return layoutDb.run(async (db) => {
    if (isAppDataCleared()) return nextIndex(null);
    const tx = db.transaction([LAYOUTS_STORE, LIBRARY_STORE], 'readwrite');
    const libraryStore = tx.objectStore(LIBRARY_STORE);
    const layouts = tx.objectStore(LAYOUTS_STORE);
    const read = await readIndex(libraryStore);
    const unlisted = await readUnlisted(layouts, read);
    const next = nextIndex(read.stored, unlisted);
    if (!next) {
      await tx.done;
      return null;
    }
    await Promise.all([
      layouts.put(compressed, key),
      writeIndex(libraryStore, read, next, unlisted),
      tx.done,
    ]);
    return next;
  });
}

/** A layout as storage holds it, compressed, with its history. */
export interface StoredLayout {
  readonly data: unknown;
  readonly snapshots: readonly CompressedSnapshot[];
}

/**
 * Takes a layout, its history and its index entry out in one transaction, as
 * {@link saveLayoutAndIndex} writes them. `nextIndex` returns null to delete nothing.
 * `fallback` is the copy that a failed write here left in localStorage.
 *
 * @returns What it deleted and the index it wrote, or null when it deleted nothing
 */
export async function takeLayoutAndIndex(
  key: string,
  layoutId: string,
  fallback: Layout | null,
  nextIndex: (stored: LayoutLibrary | null) => LayoutLibrary | null
): Promise<{ readonly taken: StoredLayout; readonly index: LayoutLibrary } | null> {
  return layoutDb.run(async (db) => {
    const tx = db.transaction([LAYOUTS_STORE, SNAPSHOTS_STORE, LIBRARY_STORE], 'readwrite');
    const layouts = tx.objectStore(LAYOUTS_STORE);
    const history = tx.objectStore(SNAPSHOTS_STORE);
    const library = tx.objectStore(LIBRARY_STORE);
    const [read, held, snapshots] = await Promise.all([
      readIndex(library),
      layouts.get(key) as Promise<unknown>,
      history.index('byLayoutId').getAll(layoutId) as Promise<CompressedSnapshot[]>,
    ]);
    const data = held ?? (fallback === null ? undefined : compressLayout(fallback));
    const index = data === undefined ? null : nextIndex(read.stored);
    if (index === null) {
      await tx.done;
      return null;
    }
    await Promise.all([
      writeIndex(library, read, index),
      layouts.delete(key),
      ...snapshots.map(({ id }) => history.delete(id)),
      tx.done,
    ]);
    return { taken: { data, snapshots }, index };
  });
}

/**
 * Puts back what {@link takeLayoutAndIndex} took, in one transaction. `nextIndex`
 * returns null to write nothing, or `held` to add only the history that is missing.
 */
export async function putBackLayoutAndIndex(
  key: string,
  { data, snapshots }: StoredLayout,
  nextIndex: NextIndex<LayoutLibrary | 'held' | null>
): Promise<LayoutLibrary | 'held' | null> {
  return layoutDb.run(async (db) => {
    if (isAppDataCleared()) return nextIndex(null);
    const tx = db.transaction([LAYOUTS_STORE, SNAPSHOTS_STORE, LIBRARY_STORE], 'readwrite');
    const library = tx.objectStore(LIBRARY_STORE);
    const read = await readIndex(library);
    const next = nextIndex(read.stored, await readUnlisted(tx.objectStore(LAYOUTS_STORE), read));
    if (next === null) {
      await tx.done;
      return null;
    }
    const history = tx.objectStore(SNAPSHOTS_STORE);
    const kept = new Set(await history.getAllKeys());
    await Promise.all([
      ...(next === 'held'
        ? []
        : [tx.objectStore(LAYOUTS_STORE).put(data, key), writeIndex(library, read, next)]),
      ...snapshots.filter(({ id }) => !kept.has(id)).map((snapshot) => history.put(snapshot)),
      tx.done,
    ]);
    return next;
  });
}

/**
 * Load a layout from IndexedDB.
 * @returns The layout or null if not found
 */
export async function loadLayout(id: string): Promise<Layout | null> {
  const db = await openLayoutDatabase();
  const compressed: unknown = await db.get(LAYOUTS_STORE, id);

  if (!compressed) {
    return null;
  }

  return decompressLayout(compressed as string);
}

/**
 * Delete a layout from IndexedDB.
 */
export async function deleteLayout(id: string): Promise<void> {
  const db = await openLayoutDatabase();
  await db.delete(LAYOUTS_STORE, id);
}

/**
 * Get all stored layout IDs.
 */
export async function getAllLayoutIds(): Promise<string[]> {
  const db = await openLayoutDatabase();
  const keys = await db.getAllKeys(LAYOUTS_STORE);
  return keys as string[];
}
/**
 * Save the library index to IndexedDB (no compression — small data).
 */
export async function saveLibraryIndex(library: LayoutLibrary): Promise<void> {
  const db = await openLayoutDatabase();
  if (isAppDataCleared()) return;
  await db.put(LIBRARY_STORE, library, LIBRARY_KEY);
}

/**
 * Writes the index that `nextIndex` makes of the stored one, in one
 * transaction, so no other tab can write between the read and the write.
 *
 * @returns The index it wrote
 */
export async function updateLibraryIndex<Next extends LayoutLibrary | null>(
  nextIndex: NextIndex<Next>
): Promise<Next> {
  return layoutDb.run(async (db) => {
    if (isAppDataCleared()) return nextIndex(null);
    const tx = db.transaction([LAYOUTS_STORE, LIBRARY_STORE], 'readwrite');
    const library = tx.objectStore(LIBRARY_STORE);
    const read = await readIndex(library);
    const unlisted = await readUnlisted(tx.objectStore(LAYOUTS_STORE), read);
    const next = nextIndex(read.stored, unlisted, read.removed);
    await Promise.all([next && writeIndex(library, read, next, unlisted), tx.done]);
    return next;
  });
}

/**
 * Load the library index from IndexedDB.
 * @returns The library or null if not found
 */
export async function loadLibraryIndex(): Promise<LayoutLibrary | null> {
  const db = await openLayoutDatabase();
  const data: unknown = await db.get(LIBRARY_STORE, LIBRARY_KEY);
  if (!data) return null;
  return data as LayoutLibrary;
}

/**
 * Clear all data by clearing every object store in a single transaction.
 *
 * Preferred over deleteDatabase because:
 * - deleteDatabase is fire-and-forget (async, no await), so window.location.reload()
 *   can race against a still-pending delete. On the next page load, openDB() can be
 *   queued behind that delete; if the delete is blocked (another tab, service worker),
 *   openDB() hangs forever with no blocked-event handler — leaving the app stuck on
 *   the loading spinner.
 * - store.clear() completes within the existing connection and commits before the
 *   caller reloads, so the fresh page always opens a valid, empty database.
 */
export async function clearAllData(): Promise<void> {
  if (isDatabaseMissing()) return;
  const stores = [
    LAYOUTS_STORE,
    SNAPSHOTS_STORE,
    LIBRARY_STORE,
    ML_DATA_STORE,
    SHARED_WITH_ME_STORE,
  ] as const;
  await layoutDb.run(async (db) => {
    const tx = db.transaction(stores, 'readwrite');
    await Promise.all([...stores.map((store) => tx.objectStore(store).clear()), tx.done]);
  });
}

export async function saveSnapshot(
  snapshot: CompressedSnapshot,
  maxUnlabeled: number
): Promise<void> {
  await openLayoutDatabase();
  await layoutDb.run(async (db) => {
    if (isAppDataCleared()) return;
    const tx = db.transaction(SNAPSHOTS_STORE, 'readwrite');
    const stored = snapshot.label
      ? []
      : ((await tx.store.index('byLayoutId').getAll(snapshot.layoutId)) as CompressedSnapshot[]);
    const unlabeled = stored
      .filter(({ id, label }) => !label && id !== snapshot.id)
      .sort((a, b) => a.timestamp - b.timestamp);
    const evicted = unlabeled.slice(0, Math.max(0, unlabeled.length + 1 - maxUnlabeled));
    await Promise.all([
      ...evicted.map(({ id }) => tx.store.delete(id)),
      tx.store.put(snapshot),
      tx.done,
    ]);
  });
}

/**
 * Get all snapshots for a given layout, sorted by timestamp descending (newest first).
 */
export async function getSnapshotsByLayoutId(layoutId: string): Promise<CompressedSnapshot[]> {
  const db = await openLayoutDatabase();
  const snapshots = await db.getAllFromIndex(SNAPSHOTS_STORE, 'byLayoutId', layoutId);
  return (snapshots as CompressedSnapshot[]).sort((a, b) => b.timestamp - a.timestamp);
}

/**
 * Get a single snapshot by ID.
 */
export async function getSnapshot(id: string): Promise<CompressedSnapshot | undefined> {
  const db = await openLayoutDatabase();
  return db.get(SNAPSHOTS_STORE, id) as Promise<CompressedSnapshot | undefined>;
}

/**
 * Delete a single snapshot.
 */
export async function deleteSnapshot(id: string): Promise<void> {
  const db = await openLayoutDatabase();
  await db.delete(SNAPSHOTS_STORE, id);
}

export async function deleteSnapshotsByLayoutId(layoutId: string): Promise<void> {
  await layoutDb.run(async (db) => {
    const tx = db.transaction(SNAPSHOTS_STORE, 'readwrite');
    const index = tx.store.index('byLayoutId');
    let cursor = await index.openCursor(layoutId);
    while (cursor) {
      await cursor.delete();
      cursor = await cursor.continue();
    }
    await tx.done;
  });
}

/**
 * Update a snapshot (e.g. to change its label).
 */
export async function updateSnapshot(snapshot: CompressedSnapshot): Promise<void> {
  const db = await openLayoutDatabase();
  if (isAppDataCleared()) return;
  await db.put(SNAPSHOTS_STORE, snapshot);
}
/**
 * Save ML data to IndexedDB (e.g. label sizes for name suggestions).
 */
export async function saveMlData(key: string, data: unknown): Promise<void> {
  const db = await openLayoutDatabase();
  if (isAppDataCleared()) return;
  await db.put(ML_DATA_STORE, data, key);
}

/**
 * Load ML data from IndexedDB.
 */
export async function loadMlData<T>(key: string): Promise<T | null> {
  const db = await openLayoutDatabase();
  const result: unknown = await db.get(ML_DATA_STORE, key);
  return result !== undefined ? (result as T) : null;
}

/**
 * Save shared-with-me entries to IndexedDB.
 */
export async function saveSharedWithMeEntries(entries: SharedWithMeEntry[]): Promise<void> {
  const db = await openLayoutDatabase();
  if (isAppDataCleared()) return;
  await db.put(SHARED_WITH_ME_STORE, entries, SHARED_WITH_ME_KEY);
}

/**
 * Load shared-with-me entries from IndexedDB.
 */
export async function loadSharedWithMeEntries(): Promise<SharedWithMeEntry[] | null> {
  const db = await openLayoutDatabase();
  const result: unknown = await db.get(SHARED_WITH_ME_STORE, SHARED_WITH_ME_KEY);
  return result !== undefined ? (result as SharedWithMeEntry[]) : null;
}

/**
 * Clear shared-with-me entries from IndexedDB.
 */
export async function clearSharedWithMeEntries(): Promise<void> {
  const db = await openLayoutDatabase();
  await db.delete(SHARED_WITH_ME_STORE, SHARED_WITH_ME_KEY);
}

/**
 * Close the database connection.
 * Call this when the app is shutting down or before deleting the database.
 */
export function closeDatabase(): void {
  layoutDb.close();
}
