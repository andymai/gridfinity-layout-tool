import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { _resetAppDataCleared, beginDataClear } from '@/core/storage/dataCleared';
import {
  MESH_SWEEP_GRACE_MS,
  __resetMeshStoreForTests,
  getMeshFile,
  hasMeshFile,
  putMeshFile,
  readMeshFile,
  refreshMeshFileUse,
  removeUnreferencedMeshFiles,
  subscribeMeshFileArrivals,
  sweepMeshFiles,
} from './meshStore';

const DB_NAME = 'gridfinity-mesh-files';

function deleteDb(): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(DB_NAME);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

function bytesOf(seed: number, length = 256): Uint8Array<ArrayBuffer> {
  return Uint8Array.from({ length }, (_, i) => (i * 31 + seed) & 0xff);
}

function sha(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

beforeEach(async () => {
  __resetMeshStoreForTests();
  await deleteDb();
});

afterEach(() => {
  vi.restoreAllMocks();
  __resetMeshStoreForTests();
});

describe('putMeshFile', () => {
  it('stores the bytes under their SHA-256', async () => {
    const bytes = bytesOf(1);
    const hash = await putMeshFile(bytes);
    expect(hash).toBe(sha(bytes));
    expect(await hasMeshFile(sha(bytes))).toBe(true);
    expect(await getMeshFile(sha(bytes))).toEqual(bytes);
  });

  it('announces a file the first time it arrives', async () => {
    const heard = vi.fn();
    const stop = subscribeMeshFileArrivals(heard);
    const hash = await putMeshFile(bytesOf(9));
    await putMeshFile(bytesOf(9));
    stop();
    const unheard = await putMeshFile(bytesOf(10));
    // Other test files' arrivals reach this thread too; count only these.
    expect(heard.mock.calls.filter(([h]) => h === hash || h === unheard)).toEqual([[hash]]);
  });

  it('puts no file back while a data clear runs, nor one that this page used', async () => {
    const used = (await putMeshFile(bytesOf(21))) ?? '';
    beginDataClear(false);
    await removeUnreferencedMeshFiles(new Set());
    expect(await putMeshFile(bytesOf(22))).toBeNull();
    await refreshMeshFileUse(Date.now() + MESH_SWEEP_GRACE_MS);
    _resetAppDataCleared();
    __resetMeshStoreForTests();
    expect(await hasMeshFile(used)).toBe(false);
    expect(await hasMeshFile(sha(bytesOf(22)))).toBe(false);
  });

  it('is idempotent: the same bytes keep one file', async () => {
    const first = await putMeshFile(bytesOf(2));
    const second = await putMeshFile(bytesOf(2));
    expect(second).toBe(first);
    expect(await sweepMeshFiles(new Set(), Date.now() + MESH_SWEEP_GRACE_MS + 1)).toEqual([first]);
  });
});

describe('getMeshFile', () => {
  it('reads a stored file back after the in-memory copy is gone', async () => {
    const bytes = bytesOf(3, 4096);
    const hash = await putMeshFile(bytes);
    __resetMeshStoreForTests();
    expect(await getMeshFile(hash ?? '')).toEqual(bytes);
  });

  it('answers null and false for a file this device does not have', async () => {
    const hash = sha(bytesOf(4));
    expect(await getMeshFile(hash)).toBeNull();
    expect(await readMeshFile(hash)).toBeNull();
    expect(await hasMeshFile(hash)).toBe(false);
  });

  it.each([
    ['read', () => vi.spyOn(IDBObjectStore.prototype, 'get')],
    ['opened', () => vi.spyOn(indexedDB, 'open')],
  ])(
    'tells a file that cannot be %s from a missing one, for a caller that asks',
    async (_, spy) => {
      const hash = (await putMeshFile(bytesOf(4))) ?? '';
      __resetMeshStoreForTests();
      onTestFinished(() => void vi.restoreAllMocks());
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      spy().mockImplementation(() => {
        throw new Error('no database');
      });
      await expect(readMeshFile(hash)).rejects.toThrow();
      expect(await getMeshFile(hash)).toBeNull();
    }
  );

  it('opens the store again after an open that failed', async () => {
    const bytes = bytesOf(5);
    const hash = (await putMeshFile(bytes)) ?? '';
    __resetMeshStoreForTests();
    const open = vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => {
      throw new Error('no database');
    });
    await expect(readMeshFile(hash)).rejects.toThrow('no database');

    expect(await readMeshFile(hash)).toEqual(bytes);
    expect(open).toHaveBeenCalledTimes(2);
  });
});

describe('sweepMeshFiles', () => {
  const day = 24 * 60 * 60 * 1000;

  it('deletes only files that nothing references and nothing used within the grace period', async () => {
    const start = 1_000_000_000_000;
    const now = vi.spyOn(Date, 'now').mockReturnValue(start);
    const kept = await putMeshFile(bytesOf(5));
    const orphan = await putMeshFile(bytesOf(6));
    now.mockReturnValue(start + MESH_SWEEP_GRACE_MS - day);
    const recent = await putMeshFile(bytesOf(7));

    const swept = await sweepMeshFiles(new Set([kept ?? '']), start + MESH_SWEEP_GRACE_MS + day);

    expect(swept).toEqual([orphan]);
    expect(await hasMeshFile(kept ?? '')).toBe(true);
    expect(await hasMeshFile(recent ?? '')).toBe(true);
    expect(await hasMeshFile(orphan ?? '')).toBe(false);
    expect(await getMeshFile(orphan ?? '')).toBeNull();
  });

  it('treats reading a file as using it', async () => {
    const start = 1_000_000_000_000;
    const now = vi.spyOn(Date, 'now').mockReturnValue(start);
    const hash = await putMeshFile(bytesOf(8));
    __resetMeshStoreForTests();

    now.mockReturnValue(start + MESH_SWEEP_GRACE_MS + day);
    await getMeshFile(hash ?? '');

    const swept = await sweepMeshFiles(new Set(), start + MESH_SWEEP_GRACE_MS + 2 * day);
    expect(swept).toEqual([]);
    expect(await hasMeshFile(hash ?? '')).toBe(true);
  });

  it('is a no-op on an empty store', async () => {
    expect(await sweepMeshFiles(new Set())).toEqual([]);
  });
});

describe('arrivals across tabs', () => {
  const CHANNEL = 'gridfinity-mesh-file-arrivals';

  it('hears a file another tab stores', async () => {
    const heard = vi.fn();
    const stop = subscribeMeshFileArrivals(heard);
    const otherTab = new BroadcastChannel(CHANNEL);

    otherTab.postMessage('f'.repeat(64));

    await vi.waitFor(() => expect(heard).toHaveBeenCalledWith('f'.repeat(64)));
    otherTab.close();
    stop();
  });

  // Node delivers these across worker threads, so other test files' arrivals
  // land here too; only this test's own hashes are counted.
  it('tells other tabs of a file stored here, and hears it here once', async () => {
    const otherTab = new BroadcastChannel(CHANNEL);
    const told: unknown[] = [];
    otherTab.onmessage = (event: MessageEvent<unknown>) => told.push(event.data);
    const heard = vi.fn();
    const stop = subscribeMeshFileArrivals(heard);
    const count = (hash: string | null): number => told.filter((h) => h === hash).length;

    const hash = await putMeshFile(bytesOf(21));

    await vi.waitFor(() => expect(count(hash)).toBe(1));
    expect(heard.mock.calls.filter(([h]) => h === hash)).toHaveLength(1);
    stop();
    const unheard = await putMeshFile(bytesOf(22));
    await vi.waitFor(() => expect(count(unheard)).toBe(1));
    otherTab.close();
  });
});

describe('a long-open page keeps the files it uses', () => {
  const day = 24 * 60 * 60 * 1000;
  const start = 1_000_000_000_000;

  /** Delete a file the way another tab's sweep would, behind this page's back. */
  function deleteElsewhere(hash: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME);
      req.onsuccess = () => {
        const tx = req.result.transaction(['files', 'meta'], 'readwrite');
        tx.objectStore('files').delete(hash);
        tx.objectStore('meta').delete(hash);
        tx.oncomplete = () => {
          req.result.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error ?? new Error('delete failed'));
      };
      req.onerror = () => reject(req.error ?? new Error('open failed'));
    });
  }

  it('marks a cached file used again when read a day or more later', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(start);
    const hash = (await putMeshFile(bytesOf(11))) ?? '';

    now.mockReturnValue(start + 6 * day);
    await getMeshFile(hash);

    expect(await sweepMeshFiles(new Set(), start + 8 * day)).toEqual([]);
    expect(await sweepMeshFiles(new Set(), start + 13 * day + 1)).toEqual([hash]);
  });

  it('fails a removal that a wipe asks for, where a sweep tries again later', async () => {
    const hash = (await putMeshFile(bytesOf(16))) ?? '';
    vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(() => {
      throw new Error('no database');
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await sweepMeshFiles(new Set(), Infinity)).toEqual([]);
    await expect(removeUnreferencedMeshFiles(new Set())).rejects.toThrow('no database');
    vi.restoreAllMocks();
    await removeUnreferencedMeshFiles(new Set());
    expect(await hasMeshFile(hash)).toBe(false);
  });

  it('fails that removal too when the files cannot be opened', async () => {
    vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new Error('no database');
    });
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    expect(await sweepMeshFiles(new Set(), Infinity)).toEqual([]);
    await expect(removeUnreferencedMeshFiles(new Set())).rejects.toThrow('no database');
  });

  it('renews every file it used when refreshed, read or not', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(start);
    const hash = (await putMeshFile(bytesOf(12))) ?? '';

    await refreshMeshFileUse(start + day / 2);
    expect(await sweepMeshFiles(new Set(), start + 7 * day + 1)).toEqual([hash]);

    const kept = (await putMeshFile(bytesOf(13))) ?? '';
    await refreshMeshFileUse(start + 2 * day);
    expect(await sweepMeshFiles(new Set(), start + 8 * day)).toEqual([]);
    expect(await hasMeshFile(kept)).toBe(true);
  });

  it('stores again a file another tab swept while this page still holds it', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(start);
    const bytes = bytesOf(14);
    const hash = (await putMeshFile(bytes)) ?? '';
    await deleteElsewhere(hash);

    await refreshMeshFileUse(start + 2 * day);
    __resetMeshStoreForTests();

    expect(await getMeshFile(hash)).toEqual(bytes);
  });

  it('does not store a removed file again while a data clear runs', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(start);
    const hash = (await putMeshFile(bytesOf(16))) ?? '';
    await deleteElsewhere(hash);

    beginDataClear(false);
    await refreshMeshFileUse(start + 2 * day);
    _resetAppDataCleared();
    __resetMeshStoreForTests();

    expect(await hasMeshFile(hash)).toBe(false);
  });

  it('keeps a file another tab sweeps while the refresh is reading it', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(start);
    const bytes = bytesOf(15);
    const hash = (await putMeshFile(bytes)) ?? '';
    const elsewhere = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('open failed'));
    });
    const sweepAt = start + 8 * day;
    // Queued the moment the refresh reads, so it commits before any
    // transaction the refresh opens after that read.
    const sweepElsewhere = (): Promise<void> =>
      new Promise((resolve) => {
        const tx = elsewhere.transaction(['files', 'meta'], 'readwrite');
        const meta = tx.objectStore('meta').get(hash);
        meta.onsuccess = () => {
          const touchedAt = (meta.result as { touchedAt: number } | undefined)?.touchedAt ?? 0;
          if (sweepAt - touchedAt <= MESH_SWEEP_GRACE_MS) return;
          tx.objectStore('files').delete(hash);
          tx.objectStore('meta').delete(hash);
        };
        tx.oncomplete = () => resolve();
      });
    const sweeps: Promise<void>[] = [];
    const getKey = IDBObjectStore.prototype.getKey;
    vi.spyOn(IDBObjectStore.prototype, 'getKey').mockImplementation(function (
      this: IDBObjectStore,
      query: IDBValidKey | IDBKeyRange
    ) {
      const request = getKey.call(this, query);
      if (sweeps.length === 0) sweeps.push(sweepElsewhere());
      return request;
    });

    await refreshMeshFileUse(sweepAt);
    await Promise.all(sweeps);
    expect(sweeps).toHaveLength(1);
    elsewhere.close();
    __resetMeshStoreForTests();

    expect(await getMeshFile(hash)).toEqual(bytes);
  });
});
