// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { openDB } from 'idb';
import type { IDBPDatabase } from 'idb';
import { captureException } from '@/shared/analytics/posthog/eventsErrors';
import { MissingDatabaseError } from '@/shared/utils/missingDatabase';
import {
  breakConnection,
  breakDatabase,
  clearNextUpgradeResult,
  closeConnectionSilently,
  installIndexedDbFaults,
  loseNextCommit,
} from '@/test/indexedDbFaults';
import { _resetAppDataCleared, beginDataClear, endDataClear } from '../dataCleared';
import { createDbAccessor, isReportedStorageError } from '@/core/storage/backends/openSingleton';

vi.mock('@/shared/analytics/posthog/eventsErrors', () => ({ captureException: vi.fn() }));

let dbCounter = 0;
const createdDbs: string[] = [];

function nextDbName(): string {
  dbCounter += 1;
  const name = `open-singleton-test-${dbCounter}`;
  createdDbs.push(name);
  return name;
}

/** Resolve on blocked too: a leaked connection must not hang the suite. */
function deleteDb(name: string): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

function withStore(db: IDBPDatabase): void {
  if (!db.objectStoreNames.contains('things')) {
    db.createObjectStore('things');
  }
}

/**
 * fake-indexeddb dispatches its own event objects and reads `initialized` /
 * `eventPath` off whatever it is handed, so a DOM `Event` throws. This is the
 * minimal shape its FakeEventTarget accepts.
 */
function fireCloseEvent(db: IDBPDatabase): void {
  const event = {
    type: 'close',
    eventPath: [],
    initialized: true,
    dispatched: false,
    bubbles: false,
    cancelable: false,
    propagationStopped: false,
    immediatePropagationStopped: false,
    canceled: false,
    eventPhase: 0,
    NONE: 0,
    CAPTURING_PHASE: 1,
    AT_TARGET: 2,
    BUBBLING_PHASE: 3,
    target: null,
    currentTarget: null,
  };
  db.dispatchEvent(event as unknown as Event);
}

/** Make `version` unopenable: a higher version already exists on disk. */
async function blockVersion(name: string, version: number): Promise<void> {
  const blocker = await openDB(name, version, { upgrade: withStore });
  blocker.close();
}

afterEach(async () => {
  const names = createdDbs.splice(0);
  await Promise.all(names.map((name) => deleteDb(name)));
});

describe('createDbAccessor', () => {
  describe('on a page whose data was cleared', () => {
    afterEach(_resetAppDataCleared);

    it('neither writes nor fails, whichever way the write is made', async () => {
      const accessor = createDbAccessor({ name: nextDbName(), version: 1, upgrade: withStore });
      const opened = await accessor.get();
      endDataClear(true);

      const settled = vi.fn();
      const writes = [
        opened.put('things', 'late', 'shorthand'),
        accessor.run((db) => db.put('things', 'late', 'run')),
        accessor.get().then((db) => db.put('things', 'late', 'get')),
        opened.transaction('things', 'readwrite').store.put('late', 'transaction'),
        opened.transaction('things', 'readwrite').done,
        Promise.all([opened.transaction('things').objectStore('things').index('any').getAll()]),
      ];
      for (const write of writes) void write.then(settled, settled);
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(settled).not.toHaveBeenCalled();
      _resetAppDataCleared();
      expect(await accessor.run((db) => db.count('things'))).toBe(0);
    });

    it('keeps quiet about a write that fails, which a caller would save elsewhere', async () => {
      const accessor = createDbAccessor({ name: nextDbName(), version: 1, upgrade: withStore });
      const settled = vi.fn();
      const write = accessor.run(async () => {
        endDataClear(true);
        throw new Error('no space');
      });
      void write.then(settled, settled);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(settled).not.toHaveBeenCalled();
    });

    it('gives no result that a caller could note in localStorage', async () => {
      const accessor = createDbAccessor({ name: nextDbName(), version: 1, upgrade: withStore });
      const settled = vi.fn();
      const write = accessor.run(async (db) => {
        await db.put('things', 'early', 'key');
        endDataClear(true);
      });
      void write.then(settled, settled);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(settled).not.toHaveBeenCalled();
    });

    it.each([
      ['without a database', { onUnavailable: () => null }],
      ['with an error', {}],
    ])(
      'does not send a write elsewhere when its database opens too late, %s',
      async (_t, options) => {
        const settled = vi.fn();
        const operation = vi.fn(async () => undefined);
        const accessor = createDbAccessor({
          name: nextDbName(),
          version: 1,
          upgrade: () => {
            endDataClear(true);
            throw new Error('no database');
          },
          ...options,
        });
        void accessor.run(operation).then(settled, settled);
        void accessor.get().then(settled, settled);
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(operation).not.toHaveBeenCalled();
        expect(settled).not.toHaveBeenCalled();
      }
    );
  });

  it('runs the upgrade callback and caches the connection', async () => {
    const accessor = createDbAccessor({ name: nextDbName(), version: 1, upgrade: withStore });

    const db = await accessor.get();
    expect(db.objectStoreNames.contains('things')).toBe(true);
    expect(await accessor.get()).toBe(db);

    accessor.close();
  });

  it('shares one connection between concurrent get() calls', async () => {
    const accessor = createDbAccessor({ name: nextDbName(), version: 1, upgrade: withStore });

    const [first, second, third] = await Promise.all([
      accessor.get(),
      accessor.get(),
      accessor.get(),
    ]);

    expect(second).toBe(first);
    expect(third).toBe(first);

    accessor.close();
  });

  it('reopens after the browser closes the connection', async () => {
    const accessor = createDbAccessor({ name: nextDbName(), version: 1, upgrade: withStore });

    const first = await accessor.get();
    fireCloseEvent(first);
    const second = await accessor.get();

    expect(second).not.toBe(first);
    await second.put('things', 'value', 'key');
    expect(await second.get('things', 'key')).toBe('value');

    first.close();
    accessor.close();
  });

  it('reopens after close()', async () => {
    const accessor = createDbAccessor({ name: nextDbName(), version: 1, upgrade: withStore });

    const first = await accessor.get();
    accessor.close();
    const second = await accessor.get();

    expect(second).not.toBe(first);

    accessor.close();
  });

  it('does not block a delete of its database when it closes on a version change', async () => {
    const name = nextDbName();
    const accessor = createDbAccessor({
      name,
      version: 1,
      upgrade: withStore,
      closeOnVersionChange: true,
    });
    const first = await accessor.get();
    await first.put('things', 'value', 'key');

    const blocked = vi.fn();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(name);
      request.onblocked = blocked;
      request.onsuccess = () => resolve();
      request.onerror = () => reject(new Error('the delete failed'));
    });
    expect(blocked).not.toHaveBeenCalled();

    const second = await accessor.get();
    expect(second).not.toBe(first);
    expect(await second.get('things', 'key')).toBeUndefined();

    accessor.close();
  });

  it('blocks a delete of its database while its connection is open, by default', async () => {
    const name = nextDbName();
    const accessor = createDbAccessor({ name, version: 1, upgrade: withStore });
    await accessor.get();

    const blocked = await new Promise<boolean>((resolve) => {
      const request = indexedDB.deleteDatabase(name);
      request.onblocked = () => resolve(true);
      request.onsuccess = () => resolve(false);
    });
    expect(blocked).toBe(true);

    accessor.close();
  });

  it('invalidate() drops only the connection it is given', async () => {
    const accessor = createDbAccessor({ name: nextDbName(), version: 1, upgrade: withStore });

    const first = await accessor.get();
    accessor.invalidate(first);
    const second = await accessor.get();
    expect(second).not.toBe(first);

    // `first` is no longer cached, so invalidating it again must not evict `second`.
    accessor.invalidate(first);
    expect(await accessor.get()).toBe(second);

    accessor.close();
  });

  it('rejects when the database cannot be opened, and retries on the next get()', async () => {
    const name = nextDbName();
    await blockVersion(name, 2);
    const accessor = createDbAccessor({ name, version: 1, upgrade: withStore });

    await expect(accessor.get()).rejects.toThrow();

    await deleteDb(name);
    await expect(accessor.get()).resolves.not.toBeNull();

    accessor.close();
  });

  it('degrades to null with onUnavailable, and stays null once it has failed', async () => {
    const name = nextDbName();
    await blockVersion(name, 2);
    const accessor = createDbAccessor({
      name,
      version: 1,
      upgrade: withStore,
      onUnavailable: () => null,
    });

    expect(await accessor.get()).toBeNull();

    // The obstacle is gone, but the failure is remembered: no retry.
    await deleteDb(name);
    expect(await accessor.get()).toBeNull();

    accessor.close();
  });
});

describe('createDbAccessor in a browser without IndexedDB', () => {
  beforeEach(() => {
    vi.stubGlobal('indexedDB', undefined);
    Reflect.deleteProperty(globalThis, 'indexedDB');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rejects with an error that names the missing database', async () => {
    const accessor = createDbAccessor({ name: nextDbName(), version: 1, upgrade: withStore });
    const operation = vi.fn(async () => undefined);

    await expect(accessor.get()).rejects.toBeInstanceOf(MissingDatabaseError);
    await expect(accessor.run(operation)).rejects.toBeInstanceOf(MissingDatabaseError);
    expect(operation).not.toHaveBeenCalled();
  });

  it('degrades to null with onUnavailable', async () => {
    const onUnavailable = vi.fn(() => null);
    const accessor = createDbAccessor({
      name: nextDbName(),
      version: 1,
      upgrade: withStore,
      onUnavailable,
    });

    expect(await accessor.get()).toBeNull();
    expect(onUnavailable).toHaveBeenCalledExactlyOnceWith(expect.any(MissingDatabaseError));
  });
});

describe('createDbAccessor when the version change aborts before upgradeneeded runs', () => {
  let uninstallFaults: () => void = () => undefined;

  beforeEach(() => {
    uninstallFaults = installIndexedDbFaults();
  });

  afterEach(() => {
    uninstallFaults();
  });

  it('skips the upgrade callback, rejects with AbortError, and upgrades on the next get()', async () => {
    const name = nextDbName();
    const upgrade = vi.fn(withStore);
    const accessor = createDbAccessor({ name, version: 1, upgrade });
    clearNextUpgradeResult(name);

    await expect(accessor.get()).rejects.toMatchObject({ name: 'AbortError' });
    expect(upgrade).not.toHaveBeenCalled();

    const db = await accessor.get();
    expect(db.objectStoreNames.contains('things')).toBe(true);
    expect(upgrade).toHaveBeenCalledTimes(1);

    accessor.close();
  });

  it('aborts a version change that is still live, so it cannot commit without the upgrade', async () => {
    const name = nextDbName();
    const accessor = createDbAccessor({ name, version: 1, upgrade: withStore });
    clearNextUpgradeResult(name, { abortVersionChange: false });

    await expect(accessor.get()).rejects.toMatchObject({ name: 'AbortError' });

    const db = await accessor.get();
    expect(db.objectStoreNames.contains('things')).toBe(true);

    accessor.close();
  });
});

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

describe('createDbAccessor on a lost connection', () => {
  let uninstallFaults: () => void = () => undefined;
  const unhandled = vi.fn();

  beforeEach(() => {
    uninstallFaults = installIndexedDbFaults();
    vi.mocked(captureException).mockClear();
    unhandled.mockClear();
    process.on('unhandledRejection', unhandled);
  });

  afterEach(async () => {
    await settle();
    process.off('unhandledRejection', unhandled);
    uninstallFaults();
  });

  async function seeded() {
    const name = nextDbName();
    const accessor = createDbAccessor({ name, version: 1, upgrade: withStore });
    const db = await accessor.get();
    await db.put('things', 'value', 'key');
    return { name, accessor, db };
  }

  async function expectReportedOnce(errorName: string, outcome: string): Promise<void> {
    await vi.waitFor(() => expect(captureException).toHaveBeenCalled());
    await settle();
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(
      expect.objectContaining({ name: errorName }),
      expect.objectContaining({ source: 'indexeddb', idb_retry: outcome })
    );
  }

  it('reads again on a new connection after the connection fails with UnknownError', async () => {
    const { accessor, db } = await seeded();
    breakConnection(db, 'things');

    expect(await db.get('things', 'key')).toBe('value');

    expect(await accessor.get()).not.toBe(db);
    await expectReportedOnce('UnknownError', 'recovered');
    expect(unhandled).not.toHaveBeenCalled();
    accessor.close();
  });

  it('writes again on a new connection', async () => {
    const { accessor, db } = await seeded();
    breakConnection(db, 'things');

    await db.put('things', 'second', 'key');

    const fresh = await accessor.get();
    expect(await fresh.get('things', 'key')).toBe('second');
    await expectReportedOnce('UnknownError', 'recovered');
    accessor.close();
  });

  it('runs an operation again on a new connection', async () => {
    const { accessor, db } = await seeded();
    breakConnection(db, 'things');
    let attempts = 0;

    const read = await accessor.run(async (conn) => {
      attempts += 1;
      const tx = conn.transaction('things', 'readwrite');
      const value = (await tx.store.get('key')) as string;
      await tx.store.put(`${value} again`, 'key');
      await tx.done;
      return value;
    });

    expect(read).toBe('value');
    expect(attempts).toBe(2);
    expect(await (await accessor.get()).get('things', 'key')).toBe('value again');
    await expectReportedOnce('UnknownError', 'recovered');
    accessor.close();
  });

  it('does not write again what a clear has removed since', async () => {
    const { accessor, db } = await seeded();
    breakConnection(db, 'things');
    const late = db.put('things', 'late', 'key');
    beginDataClear(false);
    await expect(late).rejects.toMatchObject({ name: 'UnknownError' });
    await accessor.run((conn) => conn.clear('things'));
    endDataClear(false);
    expect(await accessor.run((conn) => conn.count('things'))).toBe(0);
    _resetAppDataCleared();
    accessor.close();
  });

  it('does not write again when a clear begins while the new connection opens', async () => {
    const { accessor, db } = await seeded();
    breakConnection(db, 'things');
    const open = indexedDB.open.bind(indexedDB);
    vi.spyOn(indexedDB, 'open').mockImplementationOnce((...args) => {
      beginDataClear(false);
      return open(...args);
    });
    await expect(db.put('things', 'late', 'key')).rejects.toMatchObject({ name: 'UnknownError' });
    endDataClear(false);
    expect(await accessor.run((conn) => conn.get('things', 'key'))).toBe('value');
    _resetAppDataCleared();
    accessor.close();
  });

  it('lets a clear go on after the connection is lost', async () => {
    const { accessor, db } = await seeded();
    beginDataClear(false);
    breakConnection(db, 'things');
    await accessor.run((conn) => conn.clear('things'));
    endDataClear(false);
    expect(await accessor.run((conn) => conn.count('things'))).toBe(0);
    _resetAppDataCleared();
    accessor.close();
  });

  it('reopens when the browser closed the connection without a close event', async () => {
    const { accessor, db } = await seeded();
    closeConnectionSilently(db, 'things');

    expect(await db.get('things', 'key')).toBe('value');

    await expectReportedOnce('InvalidStateError', 'recovered');
    accessor.close();
  });

  it('rejects with the cause when the new connection fails too, and reports it once', async () => {
    const { name, accessor, db } = await seeded();
    breakDatabase(name);

    await expect(db.get('things', 'key')).rejects.toMatchObject({ name: 'UnknownError' });
    await expect(
      accessor.run((conn) => conn.transaction('things', 'readwrite').store.put('x', 'key'))
    ).rejects.toMatchObject({ name: 'UnknownError' });

    await vi.waitFor(() => expect(captureException).toHaveBeenCalledTimes(2));
    expect(captureException).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'UnknownError' }),
      expect.objectContaining({ idb_retry: 'failed' })
    );
    expect(unhandled).not.toHaveBeenCalled();
    accessor.close();
  });

  it('knows the failures that it reported from the ones that it left to the caller', async () => {
    const { name, accessor, db } = await seeded();
    const asValue = (error: unknown): unknown => error;
    const refused = await db.add('things', 'duplicate', 'key').catch(asValue);
    expect(refused).toMatchObject({ name: 'ConstraintError' });
    expect(isReportedStorageError(refused)).toBe(false);

    breakDatabase(name);
    const lost: unknown = await db.get('things', 'key').catch(asValue);
    expect(lost).toMatchObject({ name: 'UnknownError' });
    expect(isReportedStorageError(lost)).toBe(true);
    await expectReportedOnce('UnknownError', 'failed');
    accessor.close();
  });

  it('knows each error of a lost transaction as reported when its caller gets it', async () => {
    const { accessor, db } = await seeded();
    breakConnection(db, 'things');
    const seen: unknown[] = [];
    const note = (error: unknown): void => {
      seen.push([(error as Error).name, isReportedStorageError(error)]);
    };

    await Promise.all(
      [1, 2].flatMap(() => {
        const tx = db.transaction('things', 'readwrite');
        return [tx.store.put('second', 'key').catch(note), tx.done.catch(note)];
      })
    );

    expect(seen).toHaveLength(4);
    expect(seen).toEqual(
      expect.arrayContaining([
        ['AbortError', true],
        ['UnknownError', true],
      ])
    );
    expect(seen).not.toContainEqual([expect.any(String), false]);
    await expectReportedOnce('UnknownError', 'none');
    accessor.close();
  });

  it('knows a lost commit as reported when its caller gets it', async () => {
    const { name, accessor, db } = await seeded();
    loseNextCommit(name, 'things');
    const tx = db.transaction('things', 'readwrite');
    await tx.store.put('second', 'key');

    expect(await tx.done.catch(isReportedStorageError)).toBe(true);
    await expectReportedOnce('UnknownError', 'none');
    accessor.close();
  });

  it('leaves the abort of a caller unreported', async () => {
    const { accessor, db } = await seeded();
    const tx = db.transaction('things', 'readwrite');
    const put = tx.store.put('second', 'key').catch(isReportedStorageError);
    tx.abort();

    expect(await put).toBe(false);
    await settle();
    expect(captureException).not.toHaveBeenCalled();
    accessor.close();
  });

  it('leaves a retry that fails for another reason to the caller', async () => {
    const { accessor } = await seeded();
    const first = new DOMException('the process died', 'UnknownError');
    const second = new DOMException('the connection is closing', 'InvalidStateError');
    const operation = vi.fn().mockRejectedValueOnce(first).mockRejectedValueOnce(second);

    await expect(accessor.run(operation)).rejects.toBe(second);

    expect(isReportedStorageError(first)).toBe(true);
    expect(isReportedStorageError(second)).toBe(false);
    await expectReportedOnce('UnknownError', 'failed');
    accessor.close();
  });

  it('reports a burst of failures on one connection once', async () => {
    const { accessor, db } = await seeded();
    breakConnection(db, 'things');

    const reads = await Promise.all([
      db.get('things', 'key'),
      db.get('things', 'key'),
      db.getAll('things'),
    ]);

    expect(reads).toEqual(['value', 'value', ['value']]);
    await expectReportedOnce('UnknownError', 'recovered');
    accessor.close();
  });

  it('leaves an error that is not about the connection to the caller', async () => {
    const { accessor, db } = await seeded();

    await expect(db.add('things', 'duplicate', 'key')).rejects.toMatchObject({
      name: 'ConstraintError',
    });

    expect(await accessor.get()).toBe(db);
    await settle();
    expect(captureException).not.toHaveBeenCalled();
    accessor.close();
  });

  it('catches the done promise of a transaction that fails with UnknownError', async () => {
    const { accessor, db } = await seeded();
    breakConnection(db, 'things');

    const tx = db.transaction('things', 'readonly');
    await expect(tx.store.get('key')).rejects.toMatchObject({ name: 'AbortError' });
    await settle();

    expect(unhandled).not.toHaveBeenCalled();
    expect(await accessor.get()).not.toBe(db);
    accessor.close();
  });

  it('still rejects done for a caller that awaits it', async () => {
    const { accessor, db } = await seeded();
    breakConnection(db, 'things');

    const tx = db.transaction('things', 'readwrite');
    const done = tx.done;
    await expect(tx.store.put('second', 'key')).rejects.toMatchObject({ name: 'AbortError' });

    await expect(done).rejects.toMatchObject({ name: 'UnknownError' });
    accessor.close();
  });

  it('reports a lost connection once for transactions that do not try again', async () => {
    const { accessor, db } = await seeded();
    breakConnection(db, 'things');

    const reads = [1, 2].map(() => db.transaction('things', 'readonly').store.get('key'));
    for (const read of reads) await expect(read).rejects.toMatchObject({ name: 'AbortError' });

    await expectReportedOnce('UnknownError', 'none');
    expect(await accessor.get()).not.toBe(db);
    accessor.close();
  });

  it('drops a connection whose transaction() throws because it closed with no close event', async () => {
    const { accessor, db } = await seeded();
    closeConnectionSilently(db, 'things');

    expect(() => db.transaction('things', 'readonly')).toThrow(
      expect.objectContaining({ name: 'InvalidStateError' })
    );

    const fresh = await accessor.get();
    expect(fresh).not.toBe(db);
    expect(await fresh.get('things', 'key')).toBe('value');
    await expectReportedOnce('InvalidStateError', 'none');
    accessor.close();
  });

  describe('transaction()', () => {
    afterEach(() => {
      vi.restoreAllMocks();
      _resetAppDataCleared();
    });

    it('starts on a new connection when the cached one is closed', async () => {
      const { accessor, db } = await seeded();
      closeConnectionSilently(db, 'things');

      const tx = await accessor.transaction('things', 'readwrite');
      await tx.store.put('second', 'key');
      await tx.done;

      const fresh = await accessor.get();
      expect(fresh).not.toBe(db);
      expect(await fresh.get('things', 'key')).toBe('second');
      await expectReportedOnce('InvalidStateError', 'recovered');
      accessor.close();
    });

    it('shares one new connection between calls that fail at the same time', async () => {
      const { accessor, db } = await seeded();
      closeConnectionSilently(db, 'things');
      const open = vi.spyOn(indexedDB, 'open');

      const values = await Promise.all(
        [1, 2, 3].map(async () => {
          const tx = await accessor.transaction('things', 'readonly');
          return (await tx.store.get('key')) as unknown;
        })
      );

      expect(values).toEqual(['value', 'value', 'value']);
      expect(open).toHaveBeenCalledTimes(1);
      accessor.close();
    });

    it('gives a second failure to the caller and does not try a third time', async () => {
      const { accessor } = await seeded();
      const open = vi.spyOn(indexedDB, 'open');
      const errors = [1, 2].map((n) => new DOMException(`closing ${n}`, 'InvalidStateError'));
      const start = vi
        .spyOn(IDBDatabase.prototype, 'transaction')
        .mockImplementationOnce(() => {
          throw errors[0];
        })
        .mockImplementationOnce(() => {
          throw errors[1];
        });

      await expect(accessor.transaction('things', 'readwrite')).rejects.toBe(errors[1]);

      expect(start).toHaveBeenCalledTimes(2);
      expect(open).toHaveBeenCalledTimes(1);
      await expectReportedOnce('InvalidStateError', 'failed');
      const tx = await accessor.transaction('things', 'readonly');
      expect(await tx.store.get('key')).toBe('value');
      accessor.close();
    });

    it('gives the caller the error of a new connection that cannot open', async () => {
      const { name, accessor, db } = await seeded();
      closeConnectionSilently(db, 'things');
      await blockVersion(name, 2);
      const open = vi.spyOn(indexedDB, 'open');

      await expect(accessor.transaction('things', 'readwrite')).rejects.toMatchObject({
        name: 'VersionError',
      });

      expect(open).toHaveBeenCalledTimes(1);
    });

    it.each(['NotFoundError', 'UnknownError'])('does not try again after %s', async (name) => {
      const { accessor } = await seeded();
      const open = vi.spyOn(indexedDB, 'open');
      const error = new DOMException('refused', name);
      const start = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementationOnce(() => {
        throw error;
      });

      await expect(accessor.transaction('things', 'readwrite')).rejects.toBe(error);

      expect(start).toHaveBeenCalledTimes(1);
      expect(open).not.toHaveBeenCalled();
      accessor.close();
    });

    it('does not start again when a clear begins while the new connection opens', async () => {
      const { accessor, db } = await seeded();
      closeConnectionSilently(db, 'things');
      const open = indexedDB.open.bind(indexedDB);
      vi.spyOn(indexedDB, 'open').mockImplementationOnce((...args) => {
        beginDataClear(false);
        return open(...args);
      });

      await expect(accessor.transaction('things', 'readwrite')).rejects.toMatchObject({
        name: 'InvalidStateError',
      });

      endDataClear(false);
      accessor.close();
    });

    it('never settles on a page whose data was cleared', async () => {
      const { accessor } = await seeded();
      const settled = vi.fn();
      endDataClear(true);

      void accessor.transaction('things', 'readwrite').then(settled, settled);
      await settle();

      expect(settled).not.toHaveBeenCalled();
      accessor.close();
    });
  });
});
