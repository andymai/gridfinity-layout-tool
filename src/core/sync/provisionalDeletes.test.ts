// @vitest-environment jsdom
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type {
  AdapterChange,
  AdapterChangeListener,
  SyncAdapters,
} from '@/core/sync/adapters/types';
import { getPendingEntries } from '@/core/sync/engine';
import { clearLastSignedInUserId } from '@/core/sync/lastSignedInUser';
import {
  __resetForTests,
  clearAll,
  clearAllButDeletesOfAccounts,
  enqueue,
  getAll,
  getDue,
} from '@/core/sync/outbox';
import { queueProvisionalDeletes, settleProvisionalDeletes } from '@/core/sync/provisionalDeletes';
import { failNextTransaction, installIndexedDbFaults } from '@/test/indexedDbFaults';

const LAST_USER = 'gflt-last-signed-in-user';
const gone: AdapterChange = { kind: 'delete', id: 'study', modifiedAt: 2000 };
const back: AdapterChange = { kind: 'put', id: 'study', modifiedAt: 3000 };
const noteBen = (): void => localStorage.setItem(LAST_USER, 'ben');

function hear(...changes: (AdapterChange | (() => void))[]): AdapterChangeListener {
  const listeners = new Set<AdapterChangeListener>();
  const layouts = {
    subscribe: (listener: AdapterChangeListener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  const tell: AdapterChangeListener = (change) => listeners.forEach((listener) => listener(change));
  const stop = queueProvisionalDeletes({ layouts } as unknown as SyncAdapters);
  changes.forEach((change) => (typeof change === 'function' ? change() : tell(change)));
  stop();
  return tell;
}
const waiting = async (): Promise<string[]> => (await getAll()).map(({ op, id }) => `${op} ${id}`);

beforeEach(async () => {
  clearLastSignedInUserId();
  localStorage.setItem(LAST_USER, 'ann');
  await clearAll();
});

describe('provisional deletes', () => {
  it('stay for the account that signs in', async () => {
    hear(gone);
    await settleProvisionalDeletes('ann');
    await settleProvisionalDeletes(null);
    expect(await getAll()).toMatchObject([{ op: 'delete', userId: 'ann', modifiedAt: 2000 }]);
  });

  it.each([null, 'ben'])('go when the answer is %s', async (userId) => {
    hear(gone);
    expect(await waiting()).toEqual(['delete study']);
    await settleProvisionalDeletes(userId);
    expect(await waiting()).toEqual([]);
  });

  it('queue no save, and drop a delete whose item is back', async () => {
    hear({ ...back, id: 'other' }, gone, back);
    await settleProvisionalDeletes('ann');
    expect(await waiting()).toEqual([]);
  });

  it('leave a save that waits in place', async () => {
    await enqueue({ kind: 'layouts', id: 'study', op: 'put', modifiedAt: 1000 });
    hear(back);
    await settleProvisionalDeletes(null);
    expect(await waiting()).toEqual(['put study']);
  });

  it('keep what a signed-in session queued, when nobody is signed in', async () => {
    await enqueue({ kind: 'layouts', id: 'study', op: 'delete', modifiedAt: 1000 });
    hear(gone);
    await settleProvisionalDeletes(null);
    await clearAllButDeletesOfAccounts();
    expect(await getAll()).toMatchObject([{ op: 'delete', modifiedAt: 2000 }]);
  });

  it('are not for the drain or a restore of another tab before the answer', async () => {
    hear(gone);
    expect(await getDue()).toEqual([]);
    expect(await getPendingEntries()).toEqual([]);
    await settleProvisionalDeletes('ann');
    expect(await getDue()).toHaveLength(1);
  });

  it('are not for an account that another tab notes later', async () => {
    hear(noteBen, gone);
    expect(await waiting()).toEqual([]);
  });

  it('leave the delete of another account in place', async () => {
    await enqueue({ kind: 'layouts', id: 'study', op: 'delete', modifiedAt: 1000 });
    noteBen();
    hear(gone);
    await settleProvisionalDeletes(null);
    localStorage.setItem(LAST_USER, 'ann');
    expect(await waiting()).toEqual(['delete study']);
  });

  it('end with the listener', async () => {
    const tell = hear();
    tell(gone);
    await settleProvisionalDeletes('ann');
    expect(await waiting()).toEqual([]);
  });

  it('go on after a write that failed', async () => {
    __resetForTests();
    const uninstall = installIndexedDbFaults();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    onTestFinished(() => {
      uninstall();
      warn.mockRestore();
      __resetForTests();
    });
    failNextTransaction('gridfinity-sync-outbox-db');
    hear(gone);
    await settleProvisionalDeletes('ann');
    expect(await waiting()).toEqual([]);

    hear(gone);
    await settleProvisionalDeletes('ann');
    expect(await waiting()).toEqual(['delete study']);
  });
});
