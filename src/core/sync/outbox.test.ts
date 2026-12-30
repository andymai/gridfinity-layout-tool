// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, onTestFinished, vi } from 'vitest';
import { openDB } from 'idb';
import { failNextTransaction, installIndexedDbFaults } from '@/test/indexedDbFaults';
import {
  __resetForTests,
  backoffDelayMs,
  clearAll,
  clearAllButDeletesOfAccounts,
  discard,
  discardDeletesOfNoAccount,
  discardOfAccount,
  enqueue,
  enqueueMany,
  enqueueUnlessNewer,
  getAll,
  getDue,
  isDeleteQueued,
  markFailure,
  markSuccess,
  MAX_ATTEMPTS,
  noteProvisional,
  rescheduleWithoutAttempt,
  settleProvisional,
  type OutboxEntry,
} from './outbox';

vi.mock('@/shared/analytics/posthog/eventsErrors', () => ({ captureException: vi.fn() }));

const OUTBOX_DB = 'gridfinity-sync-outbox-db';

const LAST_USER = 'gflt-last-signed-in-user';

describe('the account of a change', () => {
  it('is the account that the page is of when the change is queued', async () => {
    localStorage.setItem(LAST_USER, 'ann');
    await enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1000, op: 'delete' });
    await enqueue({ kind: 'layouts', id: 'b', modifiedAt: 1000, op: 'put' });
    expect((await getAll()).map(({ id, userId }) => ({ id, userId }))).toEqual([
      { id: 'a', userId: 'ann' },
      { id: 'b', userId: 'ann' },
    ]);
  });

  it('stays the one that made the change while the outbox opens', async () => {
    __resetForTests();
    localStorage.setItem(LAST_USER, 'ann');
    const queued = [
      enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1000, op: 'put' }),
      enqueueUnlessNewer({ kind: 'layouts', id: 'b', modifiedAt: 1000, op: 'put' }, Date.now()),
    ];
    localStorage.setItem(LAST_USER, 'ben');
    await Promise.all(queued);
    expect(await getAll()).toEqual([]);
  });

  it('keeps the delete away from another account, until the first one is back', async () => {
    localStorage.setItem(LAST_USER, 'ann');
    await enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1000, op: 'delete' });
    localStorage.setItem(LAST_USER, 'ben');
    expect(await getAll()).toEqual([]);
    expect(await getDue(Date.now() + 1)).toEqual([]);
    expect(await isDeleteQueued('layouts', 'a')).toBe(false);

    localStorage.setItem(LAST_USER, 'ann');
    expect((await getDue(Date.now() + 1)).map(({ id }) => id)).toEqual(['a']);
    expect(await isDeleteQueued('layouts', 'a')).toBe(true);
  });

  it('is gone after clearAll, whoever it was for', async () => {
    localStorage.setItem(LAST_USER, 'ann');
    await enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1000, op: 'delete' });
    localStorage.setItem(LAST_USER, 'ben');
    await clearAll();
    localStorage.setItem(LAST_USER, 'ann');
    expect(await getAll()).toEqual([]);
  });
});

beforeEach(async () => {
  localStorage.clear();
  __resetForTests();
  // Drop any indexedDB residue between tests so each test starts from
  // a clean slate. fake-indexeddb persists across tests in the same file.
  // Easiest: clear the outbox store explicitly.
  try {
    await clearAll();
  } catch {
    // First test of the run — DB may not exist yet, ignore.
  }
});

afterEach(() => {
  __resetForTests();
});

describe('backoffDelayMs', () => {
  it('returns 1s for the first failure', () => {
    expect(backoffDelayMs(0)).toBe(1000);
  });

  it('doubles on each subsequent failure', () => {
    expect(backoffDelayMs(1)).toBe(2000);
    expect(backoffDelayMs(2)).toBe(4000);
    expect(backoffDelayMs(3)).toBe(8000);
  });

  it('caps at 5 minutes', () => {
    expect(backoffDelayMs(20)).toBe(5 * 60 * 1000);
  });
});

describe('enqueueUnlessNewer', () => {
  const put = { kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'put' } as const;

  it.each([
    { waiting: 'a later delete', entry: { ...put, modifiedAt: 2000, op: 'delete' as const } },
    { waiting: 'a delete of the same time', entry: { ...put, op: 'delete' as const } },
    { waiting: 'a later save', entry: { ...put, modifiedAt: 2000 } },
  ])('leaves $waiting in place', async ({ entry }) => {
    await enqueue(entry);
    await enqueueUnlessNewer(put, Date.now() + 1);
    expect(await getAll()).toMatchObject([{ op: entry.op, modifiedAt: entry.modifiedAt }]);
  });

  it.each([
    { waiting: 'nothing', entry: null },
    { waiting: 'an earlier delete', entry: { ...put, modifiedAt: 500, op: 'delete' as const } },
    { waiting: 'an earlier save', entry: { ...put, modifiedAt: 500 } },
  ])('queues the item over $waiting', async ({ entry }) => {
    if (entry) await enqueue(entry);
    await enqueueUnlessNewer(put, Date.now() + 1);
    expect(await getAll()).toMatchObject([{ op: 'put', modifiedAt: 1000, attempts: 0 }]);
  });

  it('leaves a delete made after the list was read, whatever its time says', async () => {
    const listedAt = Date.now();
    // The item came from a device whose clock is ahead of this one.
    await enqueue({ ...put, modifiedAt: 500, op: 'delete' });
    await enqueueUnlessNewer(put, listedAt);
    expect(await getAll()).toMatchObject([{ op: 'delete', modifiedAt: 500 }]);
  });

  it('queues the save over a later delete of another account', async () => {
    localStorage.setItem(LAST_USER, 'ann');
    await enqueue({ ...put, modifiedAt: 2000, op: 'delete' });
    localStorage.setItem(LAST_USER, 'ben');
    await enqueueUnlessNewer(put, Date.now() + 1);
    expect(await getAll()).toMatchObject([{ op: 'put', modifiedAt: 1000 }]);
  });

  it('makes the same save due now when it was held', async () => {
    await enqueue(put);
    await rescheduleWithoutAttempt('layouts', 'lay-1', 60_000);
    await enqueueUnlessNewer(put, Date.now() + 1);
    expect(await getDue()).toHaveLength(1);
  });
});

describe('enqueue / getAll', () => {
  it('persists a new entry', async () => {
    await enqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'put' });
    const entries = await getAll();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      kind: 'layouts',
      id: 'lay-1',
      modifiedAt: 1000,
      op: 'put',
      attempts: 0,
    });
    expect(entries[0].nextAttemptAt).toBeLessThanOrEqual(Date.now());
  });

  it('upserts when re-enqueued for the same (kind, id)', async () => {
    await enqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'put' });
    await enqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 2000, op: 'put' });
    const entries = await getAll();
    expect(entries).toHaveLength(1);
    expect(entries[0].modifiedAt).toBe(2000);
    // Re-enqueue resets attempts so a stuck retry budget doesn't apply
    // to a fresh user edit.
    expect(entries[0].attempts).toBe(0);
  });

  it('keeps separate entries for different ids', async () => {
    await enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1000, op: 'put' });
    await enqueue({ kind: 'layouts', id: 'b', modifiedAt: 2000, op: 'put' });
    expect((await getAll()).map((e) => e.id).sort()).toEqual(['a', 'b']);
  });

  it('keeps separate entries for the same id across different kinds', async () => {
    await enqueue({ kind: 'layouts', id: 'x', modifiedAt: 1000, op: 'put' });
    await enqueue({ kind: 'designs', id: 'x', modifiedAt: 1000, op: 'put' });
    const entries = await getAll();
    expect(entries).toHaveLength(2);
  });

  it('writes several entries at once, and a later one for the same item wins', async () => {
    await enqueue({ kind: 'layouts', id: 'a', modifiedAt: 500, op: 'put' });
    await enqueueMany([
      { kind: 'layouts', id: 'a', modifiedAt: 1000, op: 'put' },
      { kind: 'cutoutItems', id: 'b', modifiedAt: 2000, op: 'put' },
      { kind: 'layouts', id: 'a', modifiedAt: 3000, op: 'delete' },
    ]);
    await enqueueMany([]);
    const entries = (await getAll()).sort((x, y) => x.id.localeCompare(y.id));
    expect(entries.map((e) => [e.kind, e.id, e.modifiedAt, e.op, e.attempts])).toEqual([
      ['layouts', 'a', 3000, 'delete', 0],
      ['cutoutItems', 'b', 2000, 'put', 0],
    ]);
  });
});

describe('a delete that another tab made', () => {
  const item = { kind: 'layouts', id: 'a' } as const;
  const heard = { ...item, modifiedAt: 1001, op: 'delete', isOfOtherTab: true } as const;

  it.each([
    ['the delete of that tab', { ...item, modifiedAt: 5000, op: 'delete' } as const],
    ['the undo of that tab', { ...item, modifiedAt: 5000, op: 'put' } as const],
  ])('leaves %s in place', async (_name, queued) => {
    await enqueue(queued);
    await enqueueMany([heard]);
    expect(await getAll()).toMatchObject([queued]);
  });

  it('replaces the save of the version that it deletes', async () => {
    await enqueue({ ...item, modifiedAt: 1000, op: 'put' });
    await enqueueMany([heard]);
    expect(await getAll()).toMatchObject([{ op: 'delete', modifiedAt: 1001 }]);
  });
});

describe('enqueue on a lost connection', () => {
  let uninstallFaults: () => void = () => undefined;

  beforeEach(() => {
    uninstallFaults = installIndexedDbFaults();
  });

  afterEach(() => {
    uninstallFaults();
  });

  it('rejects, and the next enqueue writes on a new connection', async () => {
    failNextTransaction(OUTBOX_DB);

    await expect(
      enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1000, op: 'put' })
    ).rejects.toThrow();
    await enqueue({ kind: 'layouts', id: 'b', modifiedAt: 1000, op: 'put' });

    expect((await getAll()).map((e) => [e.id, e.op])).toEqual([['b', 'put']]);
  });

  // A second try could land after a later change from another page, and
  // neither the clock nor the store can tell which came first.
  it('writes once, so a change that another page queues meanwhile stays', async () => {
    const otherPage = await openDB(OUTBOX_DB, 1);
    const now = Date.now();
    const later: OutboxEntry = {
      key: 'layouts:a',
      kind: 'layouts',
      id: 'a',
      modifiedAt: 2000,
      op: 'delete',
      attempts: 0,
      nextAttemptAt: now,
      enqueuedAt: now,
    };
    failNextTransaction(OUTBOX_DB, () => {
      void otherPage.put('outbox', later);
    });

    await expect(
      enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1000, op: 'put' })
    ).rejects.toThrow();

    expect(await getAll()).toEqual([later]);
    otherPage.close();
  });

  it('does not land a failed enqueue after a later one from this page', async () => {
    failNextTransaction(OUTBOX_DB);

    const [first] = await Promise.allSettled([
      enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1000, op: 'put' }),
      enqueue({ kind: 'layouts', id: 'a', modifiedAt: 2000, op: 'delete' }),
    ]);

    expect(first.status).toBe('rejected');
    expect((await getAll()).map((e) => [e.modifiedAt, e.op])).toEqual([[2000, 'delete']]);
  });
});

describe('a write while the browser closes the cached connection', () => {
  const put = { kind: 'layouts', id: 'new', modifiedAt: 1000, op: 'put' } as const;

  function closeAtNextWrite(): void {
    const native = IDBDatabase.prototype.transaction;
    let isClosed = false;
    const spy = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
      this: IDBDatabase,
      ...args: Parameters<IDBDatabase['transaction']>
    ) {
      if (!isClosed && args[1] === 'readwrite') {
        isClosed = true;
        this.close();
      }
      return native.apply(this, args);
    });
    onTestFinished(() => spy.mockRestore());
  }

  beforeEach(async () => {
    localStorage.setItem(LAST_USER, 'ann');
    await noteProvisional([{ ...put, id: 'waiting', op: 'delete' }], 'ann', 'answer');
  });

  it.each([
    ['enqueue', () => enqueue(put), ['new', 'waiting']],
    ['enqueueUnlessNewer', () => enqueueUnlessNewer(put, Date.now()), ['new', 'waiting']],
    [
      'noteProvisional',
      () => noteProvisional([{ ...put, op: 'delete' }], 'ann', 'answer'),
      ['new', 'waiting'],
    ],
    ['settleProvisional', () => settleProvisional(() => null), []],
    ['discard', () => discard('layouts', 'waiting'), []],
    ['discardOfAccount', () => discardOfAccount('ann'), []],
  ])('%s completes', async (_name, write, ids) => {
    closeAtNextWrite();
    await write();
    expect((await getAll()).map(({ id }) => id)).toEqual(ids);
  });

  it('settles each entry once', async () => {
    closeAtNextWrite();
    const settle = vi.fn(({ waitsFor: _waitsFor, ...entry }: OutboxEntry) => entry);
    await settleProvisional(settle);
    expect(settle).toHaveBeenCalledTimes(1);
    expect((await getDue(Date.now() + 1)).map(({ id }) => id)).toEqual(['waiting']);
  });

  it('keeps the order of two changes to one item', async () => {
    closeAtNextWrite();
    await Promise.all([enqueue(put), enqueue({ ...put, modifiedAt: 2000, op: 'delete' })]);
    expect(await getAll()).toMatchObject([{ id: 'new', op: 'delete' }, { id: 'waiting' }]);
  });

  it('keeps an enqueue that starts after clearAll', async () => {
    closeAtNextWrite();
    await Promise.all([clearAll(), enqueue(put)]);
    expect((await getAll()).map(({ id }) => id)).toEqual(['new']);
  });

  it('clears an enqueue that starts before clearAll', async () => {
    closeAtNextWrite();
    await Promise.all([enqueue(put), clearAll()]);
    expect(await getAll()).toEqual([]);
  });

  it('does not count an earlier failure against a later change', async () => {
    await enqueue(put);
    closeAtNextWrite();
    await Promise.all([markFailure('layouts', put.id), enqueue({ ...put, modifiedAt: 2000 })]);
    expect(await getAll()).toMatchObject([{ modifiedAt: 2000, attempts: 0 }, { id: 'waiting' }]);
  });
});

describe('getDue', () => {
  it('only returns entries whose nextAttemptAt has passed', async () => {
    await enqueue({ kind: 'layouts', id: 'now', modifiedAt: 1000, op: 'put' });
    await enqueue({ kind: 'layouts', id: 'later', modifiedAt: 1000, op: 'put' });
    // Bump the second entry's nextAttemptAt into the future via markFailure.
    await markFailure('layouts', 'later');

    const due = await getDue();
    expect(due.map((e) => e.id)).toEqual(['now']);
  });

  it('orders by enqueuedAt (oldest first)', async () => {
    await enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1000, op: 'put' });
    // Force a tick gap so enqueuedAt timestamps differ deterministically.
    await new Promise((r) => setTimeout(r, 5));
    await enqueue({ kind: 'layouts', id: 'b', modifiedAt: 1000, op: 'put' });
    const due = await getDue();
    expect(due.map((e) => e.id)).toEqual(['a', 'b']);
  });
});

describe('markSuccess', () => {
  async function drained(): Promise<OutboxEntry> {
    return (await getAll())[0];
  }

  it('removes the entry on matching modifiedAt', async () => {
    await enqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'put' });
    await markSuccess(await drained(), 1000);
    expect(await getAll()).toEqual([]);
  });

  it('removes an entry that an older version stored with no valid time', async () => {
    await enqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: Number.NaN, op: 'delete' });
    await markSuccess(await drained(), Number.NaN);
    expect(await getAll()).toEqual([]);
  });

  it('preserves a newer enqueue that arrived during the push (race)', async () => {
    // Push starts for modifiedAt=1000 — we read this snapshot.
    await enqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'put' });
    const pushing = await drained();
    // User edits again before our PUT lands — newer enqueue replaces it.
    await enqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 2000, op: 'put' });
    // Our PUT for 1000 succeeds. We mark success — but the stored entry
    // is now for 2000 and shouldn't be deleted.
    await markSuccess(pushing, 1000);
    const entries = await getAll();
    expect(entries).toHaveLength(1);
    expect(entries[0].modifiedAt).toBe(2000);
  });

  it('removes the drained entry when the push sent a newer snapshot', async () => {
    await enqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'put' });
    await markSuccess(await drained(), 2000);
    expect(await getAll()).toEqual([]);
  });

  it('keeps a save queued during the push even when its mtime reads earlier', async () => {
    await enqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 2000, op: 'put' });
    const pushing = await drained();
    // The device clock stepped back while the PUT for 2000 was in flight.
    await enqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'put' });
    await markSuccess(pushing, 2000);
    expect((await getAll()).map((e) => e.modifiedAt)).toEqual([1000]);
  });

  it('keeps a delete queued during a put push', async () => {
    await enqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 2000, op: 'put' });
    const pushing = await drained();
    await enqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'delete' });
    await markSuccess(pushing, 2000);
    expect((await getAll()).map((e) => e.op)).toEqual(['delete']);
  });

  it('keeps a delete queued during a put push at the pushed mtime', async () => {
    await enqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 2000, op: 'put' });
    const pushing = await drained();
    await enqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 2000, op: 'delete' });
    await markSuccess(pushing, 2000);
    expect((await getAll()).map((e) => e.op)).toEqual(['delete']);
  });
});

describe('markFailure', () => {
  it('increments attempts and reschedules with backoff', async () => {
    await enqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'put' });
    const before = (await getAll())[0];
    expect(before.attempts).toBe(0);

    const result = await markFailure('layouts', 'lay-1');
    expect(result).toBe('rescheduled');
    const after = (await getAll())[0];
    expect(after.attempts).toBe(1);
    // First failure → next attempt ~1s away (`backoffDelayMs(0) = 1s`).
    const delay = after.nextAttemptAt - Date.now();
    expect(delay).toBeGreaterThanOrEqual(900);
    expect(delay).toBeLessThan(1500);
  });

  it('gives up after MAX_ATTEMPTS and removes the entry', async () => {
    await enqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'put' });
    let result: 'rescheduled' | 'gave-up' = 'rescheduled';
    for (let i = 0; i < MAX_ATTEMPTS; i++) {
      result = await markFailure('layouts', 'lay-1');
    }
    expect(result).toBe('gave-up');
    expect(await getAll()).toEqual([]);
  });

  it('is a no-op when the entry has been discarded concurrently', async () => {
    await enqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'put' });
    await discard('layouts', 'lay-1');
    // No throw, no resurrection of the deleted entry.
    await expect(markFailure('layouts', 'lay-1')).resolves.toBe('rescheduled');
    expect(await getAll()).toEqual([]);
  });
});

describe('discard / clearAll', () => {
  it('discard removes a single entry without affecting others', async () => {
    await enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1000, op: 'put' });
    await enqueue({ kind: 'layouts', id: 'b', modifiedAt: 1000, op: 'put' });
    await discard('layouts', 'a');
    expect((await getAll()).map((e) => e.id)).toEqual(['b']);
  });

  it('clearAll empties the store', async () => {
    await enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1000, op: 'put' });
    await enqueue({ kind: 'designs', id: 'b', modifiedAt: 1000, op: 'put' });
    await clearAll();
    expect(await getAll()).toEqual([]);
  });

  // Sign-out clears the outbox, so the last account's changes never sync
  // under the next one. Enqueues that started earlier must land before the clear.
  it('clearAll also clears the enqueues that started before it', async () => {
    const started = [
      enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1000, op: 'put' }),
      enqueue({ kind: 'designs', id: 'b', modifiedAt: 1000, op: 'put' }),
    ];
    await Promise.all([...started, clearAll()]);
    expect(await getAll()).toEqual([]);
  });

  it('clearAll keeps an enqueue that starts after it', async () => {
    await enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1000, op: 'put' });
    await Promise.all([
      clearAll(),
      enqueue({ kind: 'layouts', id: 'b', modifiedAt: 1000, op: 'put' }),
    ]);
    expect((await getAll()).map((e) => e.id)).toEqual(['b']);
  });

  it('getAll does not see an enqueue that starts after it', async () => {
    const [read] = await Promise.all([
      getAll(),
      enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1000, op: 'put' }),
    ]);
    expect(read).toEqual([]);
  });

  it('discardDeletesOfNoAccount keeps each save', async () => {
    await enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1000, op: 'delete' });
    await enqueue({ kind: 'layouts', id: 'b', modifiedAt: 1000, op: 'put' });
    await enqueue({ kind: 'designs', id: 'a', modifiedAt: 1000, op: 'delete' });
    await discardDeletesOfNoAccount();
    expect((await getAll()).map(({ key }) => key)).toEqual(['layouts:b']);
  });

  it('discardDeletesOfNoAccount keeps each delete that names its account', async () => {
    localStorage.setItem(LAST_USER, 'ann');
    await enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1000, op: 'delete' });
    await discardDeletesOfNoAccount();
    expect((await getAll()).map(({ key }) => key)).toEqual(['layouts:a']);
  });

  it('discardDeletesOfNoAccount needs no write when it has nothing to drop', async () => {
    await enqueue({ kind: 'layouts', id: 'b', modifiedAt: 1000, op: 'put' });
    const transaction = vi.spyOn(IDBDatabase.prototype, 'transaction');
    onTestFinished(() => transaction.mockRestore());
    await discardDeletesOfNoAccount();
    expect(transaction.mock.calls.map(([, mode]) => mode)).not.toContain('readwrite');
  });

  it('clearAllButDeletesOfAccounts keeps only the deletes that name an account', async () => {
    await enqueue({ kind: 'layouts', id: 'old', modifiedAt: 1000, op: 'delete' });
    localStorage.setItem(LAST_USER, 'ann');
    await enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1000, op: 'delete' });
    await enqueue({ kind: 'layouts', id: 'b', modifiedAt: 1000, op: 'put' });
    await clearAllButDeletesOfAccounts();
    expect((await getAll()).map(({ key }) => key)).toEqual(['layouts:a']);
  });

  it('discard also removes an entry whose enqueue started before it', async () => {
    const started = [
      enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1000, op: 'put' }),
      enqueue({ kind: 'layouts', id: 'b', modifiedAt: 1000, op: 'put' }),
    ];
    await Promise.all([...started, discard('layouts', 'b')]);
    expect((await getAll()).map((e) => e.id)).toEqual(['a']);
  });

  it('discard writes once, so a change that another page queues meanwhile stays', async () => {
    const uninstallFaults = installIndexedDbFaults();
    const otherPage = await openDB(OUTBOX_DB, 1);
    const now = Date.now();
    const later: OutboxEntry = {
      key: 'layouts:a',
      kind: 'layouts',
      id: 'a',
      modifiedAt: 2000,
      op: 'put',
      attempts: 0,
      nextAttemptAt: now,
      enqueuedAt: now,
    };
    failNextTransaction(OUTBOX_DB, () => {
      void otherPage.put('outbox', later);
    });

    await expect(discard('layouts', 'a')).rejects.toThrow();

    expect(await getAll()).toEqual([later]);
    otherPage.close();
    uninstallFaults();
  });
});

describe('persistence across reload', () => {
  it('survives __resetForTests (simulates tab reload)', async () => {
    await enqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'put' });
    __resetForTests();
    // Re-opening the DB returns the same data.
    const entries: OutboxEntry[] = await getAll();
    expect(entries).toHaveLength(1);
    expect(entries[0].id).toBe('lay-1');
  });
});

describe('getDue with explicit time', () => {
  it('returns entries whose nextAttemptAt has passed when an explicit `now` is provided', async () => {
    await enqueue({ kind: 'layouts', id: 'lay-1', modifiedAt: 1000, op: 'put' });
    await markFailure('layouts', 'lay-1'); // schedules ~1s out

    // `now` argument lets callers (like the engine drainer) probe future
    // states without faking the system clock — useful since IDB doesn't
    // play well with vi.useFakeTimers.
    expect(await getDue(Date.now())).toEqual([]);
    expect(await getDue(Date.now() + 3_000)).toHaveLength(1);
  });
});
