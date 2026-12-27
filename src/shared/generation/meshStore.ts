/**
 * Local store for mesh files (see `meshFile.ts`), keyed by the SHA-256 of
 * their bytes. Designs, versions, duplicates and variants hold small refs into
 * it, so a mesh is stored once however many records name it.
 *
 * Its own database rather than a third store in the designer's: opening an
 * existing database at a higher version waits until every other tab holding it
 * closes, and the tabs open today never close on a version change, so a new
 * tab's designs would hang behind an old one.
 *
 * Every file read since the page loaded stays in a byte-budgeted memory cache:
 * the generation worker is sent the same few files on every edit.
 *
 * A file this page has used is marked used again at most once per
 * {@link MESH_USE_REFRESH_MS}, on reads and through
 * {@link refreshMeshFileUse}, so another tab's sweep never takes a file that a
 * long-open tab still holds a ref to (in its undo history, say).
 */

import type { IDBPDatabase } from 'idb';
import { createDbAccessor } from '@/core/storage';
import type { DbAccessor } from '@/core/storage';
import { isAppDataCleared } from '@/core/storage/dataCleared';
import { createLogger } from '@/core/logger';
import { sha256Hex } from './sha256';

const logger = createLogger('MeshStore');

const DB_NAME = 'gridfinity-mesh-files';
const DB_VERSION = 1;
const FILES_STORE = 'files';
// Size and last use per file, apart from the bytes, so the sweep reads no mesh.
const META_STORE = 'meta';

interface StoredMeshFile {
  readonly hash: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
}

interface MeshFileMeta {
  readonly hash: string;
  readonly size: number;
  readonly touchedAt: number;
}

/**
 * How long an unreferenced file outlives its last use. Long enough that an undo
 * in a tab left open, or a design saved a while after its mesh was stored,
 * still finds the file.
 */
export const MESH_SWEEP_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

/** How stale a used file's last use may get before this page writes it again. */
export const MESH_USE_REFRESH_MS = 24 * 60 * 60 * 1000;

const MEMORY_BUDGET_BYTES = 16 * 1024 * 1024;

let accessor: DbAccessor<IDBPDatabase | null> | null = null;

// Made on first use: the storage barrel reaches this module again through the
// share and archive services, so the factory may be unbound while it loads.
function db(): DbAccessor<IDBPDatabase | null> {
  return (accessor ??= createDbAccessor({
    name: DB_NAME,
    version: DB_VERSION,
    upgrade(database) {
      if (!database.objectStoreNames.contains(FILES_STORE)) {
        database.createObjectStore(FILES_STORE, { keyPath: 'hash' });
      }
      if (!database.objectStoreNames.contains(META_STORE)) {
        database.createObjectStore(META_STORE, { keyPath: 'hash' });
      }
    },
    onUnavailable: () => null,
  }));
}

/** Insertion order is recency order. */
const memory = new Map<string, Uint8Array<ArrayBuffer>>();
let memoryBytes = 0;
/** Every file this page has used, and when it last wrote that use. */
const lastUseWritten = new Map<string, number>();

function remember(hash: string, bytes: Uint8Array<ArrayBuffer>): void {
  const existing = memory.get(hash);
  if (existing) memoryBytes -= existing.byteLength;
  memory.delete(hash);
  memory.set(hash, bytes);
  memoryBytes += bytes.byteLength;
  for (const [key, value] of memory) {
    if (memoryBytes <= MEMORY_BUDGET_BYTES || key === hash) break;
    memory.delete(key);
    memoryBytes -= value.byteLength;
  }
}

function forget(hash: string): void {
  const existing = memory.get(hash);
  if (!existing) return;
  memoryBytes -= existing.byteLength;
  memory.delete(hash);
}

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

const arrivalListeners = new Set<(hash: string) => void>();
const ARRIVALS_CHANNEL = 'gridfinity-mesh-file-arrivals';
// Every tab shares these files, so one stored in another tab has arrived here
// too. Open only while this page listens; announcing through it keeps a tab
// from hearing its own arrivals twice.
let arrivalChannel: BroadcastChannel | null = null;

function hearArrival(hash: string): void {
  for (const listener of arrivalListeners) listener(hash);
}

function announceArrival(hash: string): void {
  hearArrival(hash);
  if (arrivalChannel) {
    arrivalChannel.postMessage(hash);
  } else if (typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel(ARRIVALS_CHANNEL);
    channel.postMessage(hash);
    channel.close();
  }
}

/** Hear of each file that arrives on this device, from any tab; answers the unsubscribe. */
export function subscribeMeshFileArrivals(listener: (hash: string) => void): () => void {
  arrivalListeners.add(listener);
  if (!arrivalChannel && typeof BroadcastChannel !== 'undefined') {
    arrivalChannel = new BroadcastChannel(ARRIVALS_CHANNEL);
    arrivalChannel.onmessage = (event: MessageEvent<unknown>) => {
      if (typeof event.data === 'string') hearArrival(event.data);
    };
  }
  return () => {
    arrivalListeners.delete(listener);
    if (arrivalListeners.size > 0) return;
    arrivalChannel?.close();
    arrivalChannel = null;
  };
}

/**
 * Store a mesh file and answer its hash, or null when it could not be written
 * (no IndexedDB, quota). A file already stored is only marked as used.
 */
export async function putMeshFile(bytes: Uint8Array<ArrayBuffer>): Promise<string | null> {
  if (!hasIndexedDb()) return null;
  try {
    const hash = await sha256Hex(bytes);
    const arrived = await db().run(async (database) => {
      if (!database || isAppDataCleared()) return null;
      const tx = database.transaction([FILES_STORE, META_STORE], 'readwrite');
      const files = tx.objectStore(FILES_STORE);
      const isNew = (await files.getKey(hash)) === undefined;
      const writes: Promise<unknown>[] = [];
      if (isNew) writes.push(files.put({ hash, bytes } satisfies StoredMeshFile));
      writes.push(
        tx
          .objectStore(META_STORE)
          .put({ hash, size: bytes.byteLength, touchedAt: Date.now() } satisfies MeshFileMeta),
        tx.done
      );
      await Promise.all(writes);
      return isNew;
    });
    if (arrived === null) return null;
    lastUseWritten.set(hash, Date.now());
    remember(hash, bytes);
    if (arrived) announceArrival(hash);
    return hash;
  } catch (e) {
    logger.warn('Failed to store mesh file', { error: String(e) });
    return null;
  }
}

/**
 * Write `now` as the last use of each hash. A file another tab has already
 * swept is stored again from memory when this page still has its bytes.
 */
async function writeUse(hashes: readonly string[], now: number): Promise<void> {
  if (hashes.length === 0 || !hasIndexedDb()) return;
  const restored = await db().run(async (database) => {
    if (!database || isAppDataCleared()) return null;
    // Read and write in one transaction, so another tab's sweep lands wholly
    // before it (the file reads as missing and is stored again) or after it.
    const tx = database.transaction([FILES_STORE, META_STORE], 'readwrite');
    const files = tx.objectStore(FILES_STORE);
    const meta = tx.objectStore(META_STORE);
    const [keys, metas] = await Promise.all([
      Promise.all(hashes.map((hash) => files.getKey(hash))),
      Promise.all(hashes.map((hash) => meta.get(hash) as Promise<MeshFileMeta | undefined>)),
    ]);
    const stored: string[] = [];
    const writes: Promise<unknown>[] = [];
    hashes.forEach((hash, i) => {
      const bytes = memory.get(hash);
      if (keys[i] === undefined) {
        if (!bytes) return;
        writes.push(files.put({ hash, bytes } satisfies StoredMeshFile));
        stored.push(hash);
      }
      const size = bytes?.byteLength ?? metas[i]?.size ?? 0;
      writes.push(meta.put({ hash, size, touchedAt: now } satisfies MeshFileMeta));
    });
    await Promise.all([...writes, tx.done]);
    return stored;
  });
  if (!restored) return;
  for (const hash of hashes) lastUseWritten.set(hash, now);
  for (const hash of restored) announceArrival(hash);
}

async function noteUse(hash: string): Promise<void> {
  const now = Date.now();
  const written = lastUseWritten.get(hash);
  if (written !== undefined && now - written < MESH_USE_REFRESH_MS) return;
  lastUseWritten.set(hash, now);
  try {
    await writeUse([hash], now);
  } catch (e) {
    logger.warn('Failed to mark a mesh file used', { error: String(e) });
  }
}

/**
 * Mark used again every file this page has used whose last use is going
 * stale. Run on a timer by a long-open page; a no-op otherwise.
 */
export async function refreshMeshFileUse(now: number = Date.now()): Promise<void> {
  const due = [...lastUseWritten].filter(([, at]) => now - at >= MESH_USE_REFRESH_MS);
  try {
    await writeUse(
      due.map(([hash]) => hash),
      now
    );
  } catch (e) {
    logger.warn('Failed to refresh mesh file use', { error: String(e) });
  }
}

/** The file's bytes, or null when this device does not have it. Rejects when it cannot tell. */
export async function readMeshFile(hash: string): Promise<Uint8Array<ArrayBuffer> | null> {
  const cached = memory.get(hash);
  if (cached) {
    remember(hash, cached);
    await noteUse(hash);
    return cached;
  }
  if (!hasIndexedDb()) return null;
  const database = await db().get();
  if (!database) throw new Error('The mesh file store did not open');
  const stored = (await database.get(FILES_STORE, hash)) as StoredMeshFile | undefined;
  if (!stored) return null;
  remember(hash, stored.bytes);
  await noteUse(hash);
  return stored.bytes;
}

/** {@link readMeshFile} for a caller that can only go on without the file. */
export async function getMeshFile(hash: string): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    return await readMeshFile(hash);
  } catch (e) {
    logger.warn('Failed to read mesh file', { error: String(e) });
    return null;
  }
}

export async function hasMeshFile(hash: string): Promise<boolean> {
  if (memory.has(hash)) return true;
  if (!hasIndexedDb()) return false;
  try {
    const database = await db().get();
    if (!database) return false;
    return (await database.getKey(FILES_STORE, hash)) !== undefined;
  } catch {
    return false;
  }
}

/**
 * Delete every file outside `referenced` that has not been used within
 * {@link MESH_SWEEP_GRACE_MS}, and answer the hashes deleted. The grace period
 * is what makes this safe beside an import still being saved, or another tab's
 * undo history: both used their file recently.
 */
export async function sweepMeshFiles(
  referenced: ReadonlySet<string>,
  now: number = Date.now()
): Promise<string[]> {
  try {
    return await deleteUnusedSince(now - MESH_SWEEP_GRACE_MS, referenced);
  } catch (e) {
    logger.warn('Mesh file sweep failed', { error: String(e) });
    return [];
  }
}

export async function removeUnreferencedMeshFiles(referenced: ReadonlySet<string>): Promise<void> {
  await deleteUnusedSince(Infinity, referenced);
}

async function deleteUnusedSince(time: number, referenced: ReadonlySet<string>): Promise<string[]> {
  if (!hasIndexedDb()) return [];
  const doomed = await db().run(async (database) => {
    if (!database) throw new Error('The mesh file store did not open');
    const tx = database.transaction([FILES_STORE, META_STORE], 'readwrite');
    const metas = (await tx.objectStore(META_STORE).getAll()) as MeshFileMeta[];
    const hashes = metas
      .filter((m) => !referenced.has(m.hash) && m.touchedAt < time)
      .map((m) => m.hash);
    await Promise.all([
      ...hashes.flatMap((hash) => [
        tx.objectStore(FILES_STORE).delete(hash),
        tx.objectStore(META_STORE).delete(hash),
      ]),
      tx.done,
    ]);
    return hashes;
  });
  for (const hash of doomed) forget(hash);
  return doomed;
}

/** Test-only: drop the connection and every in-memory record. */
export function __resetMeshStoreForTests(): void {
  accessor?.close();
  memory.clear();
  memoryBytes = 0;
  lastUseWritten.clear();
}
