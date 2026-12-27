import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { unstoredSaves } from './localChanges';
import type { LocalChange } from './localChanges';
import {
  __resetForTests as resetOutbox,
  clearAll,
  enqueue,
  enqueueMany,
  getAll,
  newEntry,
} from './outbox';

const change = (id: string, kind: 'put' | 'delete' = 'put', modifiedAt = 1): LocalChange => ({
  kind: 'layouts',
  change: { kind, id, modifiedAt },
});
const running = (): boolean => false;
const queued = async (): Promise<unknown[]> =>
  (await getAll()).map(({ id, op, modifiedAt }) => [id, op, modifiedAt]);

describe('unstoredSaves', () => {
  beforeEach(async () => {
    resetOutbox();
    await clearAll();
  });

  it('queues the newest save of each item once', async () => {
    const saves = unstoredSaves();
    saves.keep([change('a'), change('b')], 10);
    saves.keep([change('a', 'put', 2)], 20);
    expect(saves.entries()).toMatchObject([
      { key: 'layouts:a', op: 'put', modifiedAt: 2, enqueuedAt: 20 },
      { key: 'layouts:b', op: 'put', modifiedAt: 1, enqueuedAt: 10 },
    ]);
    await saves.queue(running);
    expect(await queued()).toEqual([
      ['a', 'put', 2],
      ['b', 'put', 1],
    ]);

    await clearAll();
    await saves.queue(running);
    expect(await queued()).toEqual([]);
    expect(saves.entries()).toEqual([]);
  });

  it('keeps no deletion, and no save of an item that was deleted after it', async () => {
    const saves = unstoredSaves();
    saves.keep([change('a')], 10);
    saves.keep([change('a', 'delete', 2), change('b', 'delete', 2)], 20);
    expect(saves.entries()).toEqual([]);

    saves.keep([change('a', 'delete', 3), change('a', 'put', 4)], 30);
    expect(saves.entries()).toMatchObject([{ id: 'a', op: 'put', modifiedAt: 4 }]);
  });

  it('lets go of what the outbox took, but not of a save after it', () => {
    const saves = unstoredSaves();
    const release = saves.keep([change('a'), change('b')], 10);
    saves.keep([change('b', 'put', 2)], 10);
    release();
    expect(saves.entries()).toMatchObject([{ id: 'b', modifiedAt: 2 }]);
  });

  it('knows an entry by its item', () => {
    const saves = unstoredSaves();
    saves.keep([change('b')], 10);
    const [entryOfA, entryOfB] = ['a', 'b'].map((id) =>
      newEntry({ kind: 'layouts', id, modifiedAt: 1, op: 'delete' }, 5)
    );
    expect([saves.has(entryOfA), saves.has(entryOfB)]).toEqual([false, true]);
  });

  it('keeps a save that is refused again', async () => {
    const saves = unstoredSaves();
    saves.keep([change('a')], 10);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new Error('idb closed');
    });
    await expect(saves.queue(running)).rejects.toThrow('idb closed');
    put.mockRestore();
    await saves.queue(running);
    expect(await queued()).toEqual([['a', 'put', 1]]);
  });

  it('offers the other saves when the first is refused again', async () => {
    const saves = unstoredSaves();
    saves.keep([change('a'), change('b'), change('c')], 10);
    await enqueue({ kind: 'layouts', id: 'b', modifiedAt: 2, op: 'delete' });
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new Error('idb closed');
    });
    onTestFinished(() => void vi.restoreAllMocks());
    await expect(saves.queue(running)).rejects.toThrow('idb closed');
    expect(await queued()).toEqual([
      ['b', 'delete', 2],
      ['c', 'put', 1],
    ]);
    expect(saves.entries()).toMatchObject([{ id: 'a' }]);
  });

  it('keeps a newer save that fails while the older one is stored', async () => {
    const saves = unstoredSaves();
    saves.keep([change('a')], 10);
    const { put } = IDBObjectStore.prototype;
    const storing = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (
      this: IDBObjectStore,
      entry: unknown
    ) {
      saves.keep([change('a', 'put', 2)], 20);
      return put.call(this, entry);
    });
    await saves.queue(running);
    storing.mockRestore();
    await clearAll();
    await saves.queue(running);
    expect(await queued()).toEqual([['a', 'put', 2]]);
  });

  it('leaves one that is not kept any more at its turn', async () => {
    const saves = unstoredSaves();
    saves.keep([change('a'), change('b')], 10);
    const { put } = IDBObjectStore.prototype;
    const storing = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (
      this: IDBObjectStore,
      entry: unknown
    ) {
      // The other pass had its turn with `b`, and here the item is gone since.
      saves.keep([change('b', 'delete', 2)], 20);
      return put.call(this, entry);
    });
    await saves.queue(running);
    storing.mockRestore();
    expect(await queued()).toEqual([['a', 'put', 1]]);
  });

  it('stops between two saves when the session ends', async () => {
    const saves = unstoredSaves();
    saves.keep([change('a'), change('b')], 10);
    let looks = 0;
    await saves.queue(() => (looks += 1) > 1);
    expect(await queued()).toEqual([['a', 'put', 1]]);
  });

  it('leaves a change that another tab queued since, whatever its time', async () => {
    const saves = unstoredSaves();
    saves.keep([change('a', 'put', 5_000)], Date.now() - 1);
    await enqueue({ kind: 'layouts', id: 'a', modifiedAt: 4_000, op: 'delete' });
    await saves.queue(running);
    expect(await queued()).toEqual([['a', 'delete', 4_000]]);
    expect(saves.entries()).toEqual([]);
  });

  it('goes over an older deletion, but not over one that the server would keep', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(10_000);
    onTestFinished(() => void vi.restoreAllMocks());
    const saves = unstoredSaves();
    const deletion = { kind: 'layouts', op: 'delete' } as const;
    await enqueueMany([
      { ...deletion, id: 'a', modifiedAt: 1 },
      { ...deletion, id: 'b', modifiedAt: 2 },
    ]);
    saves.keep([change('a', 'put', 2), change('b', 'put', 2)], Date.now());
    await saves.queue(running);
    expect(await queued()).toEqual([
      ['a', 'put', 2],
      ['b', 'delete', 2],
    ]);
  });
});
