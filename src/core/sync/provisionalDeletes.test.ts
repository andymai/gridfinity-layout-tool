// @vitest-environment jsdom
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { AdapterChange, SyncAdapters } from '@/core/sync/adapters/types';
import { runDeleteAccount } from '@/core/sync/deleteAccount';
import { getPendingEntries } from '@/core/sync/engine';
import { clearLastSignedInUserId } from '@/core/sync/lastSignedInUser';
import { dropOutdatedDeletes } from '@/core/sync/outdatedDeletes';
import * as outbox from '@/core/sync/outbox';
import { queueProvisionalDeletes, settleProvisionalDeletes } from '@/core/sync/provisionalDeletes';
import { failNextTransaction, installIndexedDbFaults } from '@/test/indexedDbFaults';

type Step = AdapterChange | (() => unknown);
const gone: AdapterChange = { kind: 'delete', id: 'study', modifiedAt: 2000 };
const back: AdapterChange = { kind: 'put', id: 'study', modifiedAt: 3000 };
const note = (user: string) => (): void => localStorage.setItem('gflt-last-signed-in-user', user);
const answer = (userId: string | null) => () => settleProvisionalDeletes(userId);
const queue = (op: 'put' | 'delete') => () =>
  outbox.enqueue({ kind: 'layouts', id: 'study', op, modifiedAt: 1000 });

const listeners = new Set<(change: AdapterChange) => void>();
const subscribe = (listener: (change: AdapterChange) => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
let stop = (): void => undefined;

const hear = (...steps: Step[]): Promise<void> => hearAs('answer', ...steps);
async function hearAs(firstWait: outbox.ProvisionalWait, ...steps: Step[]): Promise<void> {
  const adapters = { layouts: { subscribe } } as unknown as SyncAdapters;
  stop = queueProvisionalDeletes(adapters, firstWait);
  for (const step of steps) {
    if (typeof step !== 'function') listeners.forEach((listener) => listener(step));
    // The changes before this step get to the outbox first.
    else await Promise.resolve().then(step);
  }
  stop();
}
const waiting = async (): Promise<string[]> =>
  (await outbox.getAll()).map(({ op, modifiedAt, userId }) => `${op} ${modifiedAt} ${userId}`);

beforeEach(async () => {
  clearLastSignedInUserId();
  note('ann')();
  await outbox.clearAll();
});

describe('provisional deletes', () => {
  it.each<[string, Step[], string[]]>([
    ['wait for the answer', [gone], ['delete 2000 ann']],
    [
      'stay for the account that signs in',
      [gone, answer('ann'), answer(null)],
      ['delete 2000 ann'],
    ],
    [
      'stay for their account when nobody is signed in',
      [gone, answer(null), answer('ben')],
      ['delete 2000 ann'],
    ],
    [
      'are not for an account that the device forgot',
      [clearLastSignedInUserId, gone, note('ann')],
      [],
    ],
    ['go when another account signs in', [gone, answer('ben')], []],
    ['queue no save', [{ ...back, id: 'other' }, answer('ann')], []],
    ['drop a delete whose item is back', [gone, back, answer('ann')], []],
    ['leave a save that waits', [queue('put'), back, answer(null)], ['put 1000 ann']],
    [
      'keep what a signed-in session queued, when nobody is signed in',
      [queue('delete'), gone, answer(null), outbox.clearAllButDeletesOfAccounts],
      ['delete 2000 ann'],
    ],
    ['are not for an account that another tab notes later', [note('ben'), gone], []],
    [
      'leave the delete of another account in place',
      [note('ben'), queue('delete'), note('ann'), gone, answer(null), note('ben')],
      ['delete 1000 ben'],
    ],
    ['end with the listener', [() => stop(), gone, answer('ann')], []],
  ])('%s', async (_, steps, expected) => {
    await hear(...steps);
    expect(await waiting()).toEqual(expected);
  });

  it.each([2000, 2001])(
    'go out only after the comparison with a copy of %i',
    async (modifiedAt) => {
      const compare = async (kind: 'layouts' | 'designs'): Promise<number[]> => {
        await dropOutdatedDeletes({ [kind]: { study: { modifiedAt } } }, (write) => write());
        return [(await outbox.getDue(Infinity)).length, (await getPendingEntries()).length];
      };
      await hear(gone);
      expect(await compare('layouts')).toEqual([0, 0]);
      await settleProvisionalDeletes('ann');
      expect(await compare('designs')).toEqual([0, 0]);
      expect(await compare('layouts')).toEqual(modifiedAt > 2000 ? [0, 0] : [1, 1]);
    }
  );

  it('stay for their account when another one signs in after a delete while signed out', async () => {
    await hearAs('comparison', gone, answer('ben'));
    expect(await waiting()).toEqual(['delete 2000 ann']);
    expect(await outbox.getDue(Infinity)).toEqual([]);
  });

  it('are not for an account that the device forgets before their write', async () => {
    const adapters = { layouts: { subscribe } } as unknown as SyncAdapters;
    onTestFinished(queueProvisionalDeletes(adapters, 'comparison'));
    listeners.forEach((listener) => listener(gone));
    clearLastSignedInUserId();
    await Promise.resolve();
    note('ann')();
    expect(await waiting()).toEqual([]);
  });

  it('go out for the next account after the last one was deleted during a delete', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
    const { clear: clearStore } = IDBObjectStore.prototype;
    const clear = vi.spyOn(IDBObjectStore.prototype, 'clear');
    clear.mockImplementationOnce(function (this: IDBObjectStore) {
      listeners.forEach((listener) => listener(gone));
      return clearStore.call(this);
    });
    onTestFinished(() => {
      clear.mockRestore();
      vi.unstubAllGlobals();
    });
    const adapters = { layouts: { subscribe, list: async () => [] } } as unknown as SyncAdapters;
    const deleteAccount = async (): Promise<void> => {
      const result = await runDeleteAccount({
        adapters,
        promptConfirm: async () => 'confirm',
        onAnonymous: () => undefined,
      });
      expect(result).toEqual({ status: 'deleted' });
      expect(clear).toHaveBeenCalledOnce();
    };
    await hearAs('comparison', deleteAccount);

    note('ben')();
    await hearAs('comparison', gone, answer('ben'));
    await dropOutdatedDeletes({ layouts: { study: { modifiedAt: 1000 } } }, (write) => write());
    const due = await outbox.getDue(Infinity);
    expect(due.map(({ op, id, userId }) => [op, id, userId])).toEqual([['delete', 'study', 'ben']]);
  });

  it('go on after a write that failed', async () => {
    outbox.__resetForTests();
    const uninstall = installIndexedDbFaults();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    onTestFinished(() => {
      uninstall();
      warn.mockRestore();
      outbox.__resetForTests();
    });
    failNextTransaction('gridfinity-sync-outbox-db');
    await hear(gone, answer('ann'));
    expect(await waiting()).toEqual([]);

    await hear(gone, answer('ann'));
    expect(await waiting()).toEqual(['delete 2000 ann']);
  });
});
