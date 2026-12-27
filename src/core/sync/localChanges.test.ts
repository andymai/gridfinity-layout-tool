import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncAdapters } from './adapters/types';
import { unstoredChanges } from './localChanges';
import type { LocalChange } from './localChanges';
import { __resetForTests as resetOutbox, clearAll, enqueue, getAll } from './outbox';

const change = (id: string, kind: 'put' | 'delete' = 'put', modifiedAt = 1): LocalChange => ({
  kind: 'layouts',
  change: { kind, id, modifiedAt },
});
const running = (): boolean => false;
const queued = async (): Promise<unknown[]> => (await getAll()).map(({ id, op }) => [id, op]);

/** The layouts of this device. */
let here: Set<string>;
const get = vi.fn(async (id: string) => (here.has(id) ? { id, payload: {}, modifiedAt: 1 } : null));
const adapters = { layouts: { get } } as unknown as SyncAdapters;

describe('unstoredChanges', () => {
  beforeEach(async () => {
    here = new Set();
    resetOutbox();
    await clearAll();
  });

  it('queues the newest change of each item once', async () => {
    const changes = unstoredChanges();
    changes.keep([change('a'), change('b')]);
    changes.keep([change('a', 'delete', 2)]);
    expect(changes.entries()).toMatchObject([
      { key: 'layouts:a', op: 'delete', modifiedAt: 2 },
      { key: 'layouts:b', op: 'put' },
    ]);
    await changes.queue(adapters, running);
    expect(await queued()).toEqual([
      ['a', 'delete'],
      ['b', 'put'],
    ]);

    await clearAll();
    await changes.queue(adapters, running);
    expect(await queued()).toEqual([]);
    expect(changes.entries()).toEqual([]);
  });

  it('keeps a change that is refused again', async () => {
    const changes = unstoredChanges();
    changes.keep([change('a')]);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new Error('idb closed');
    });
    await expect(changes.queue(adapters, running)).rejects.toThrow('idb closed');
    put.mockRestore();
    await changes.queue(adapters, running);
    expect(await queued()).toEqual([['a', 'put']]);
  });

  it('keeps a newer change that fails while the older one is stored', async () => {
    const changes = unstoredChanges();
    changes.keep([change('a')]);
    const { put } = IDBObjectStore.prototype;
    const storing = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (
      this: IDBObjectStore,
      entry: unknown
    ) {
      changes.keep([change('a', 'delete', 2)]);
      return put.call(this, entry);
    });
    await changes.queue(adapters, running);
    storing.mockRestore();
    await clearAll();
    await changes.queue(adapters, running);
    expect(await queued()).toEqual([['a', 'delete']]);
  });

  it('leaves one that another pass has settled during its turn', async () => {
    const changes = unstoredChanges();
    changes.keep([change('a', 'delete')]);
    get.mockImplementationOnce(async () => {
      here.add('a');
      await changes.queue(adapters, running);
      return null;
    });
    await changes.queue(adapters, running);
    expect(await queued()).toEqual([]);
  });

  it('stops between two changes when the session ends', async () => {
    const changes = unstoredChanges();
    changes.keep([change('a'), change('b')]);
    let looks = 0;
    await changes.queue(adapters, () => (looks += 1) > 1);
    expect(await queued()).toEqual([['a', 'put']]);
  });

  describe('after a change of another tab', () => {
    const queue = async (local: LocalChange): Promise<unknown[]> => {
      const changes = unstoredChanges();
      changes.keep([local]);
      await changes.queue(adapters, running);
      expect(changes.entries()).toEqual([]);
      return queued();
    };

    it('deletes nothing that is on this device again, also when that was sent already', async () => {
      here.add('a');
      expect(await queue(change('a', 'delete', 2))).toEqual([]);

      await enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1, op: 'put' });
      expect(await queue(change('a', 'delete', 2))).toEqual([['a', 'put']]);
    });

    it('puts a deletion over an older save, whatever the time of that save', async () => {
      await enqueue({ kind: 'layouts', id: 'a', modifiedAt: Date.now() + 3_600_000, op: 'put' });
      expect(await queue(change('a', 'delete'))).toEqual([['a', 'delete']]);
    });

    it('puts a save over a deletion only while the item is on this device', async () => {
      await enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1, op: 'delete' });
      expect(await queue(change('a'))).toEqual([['a', 'delete']]);
      here.add('a');
      expect(await queue(change('a'))).toEqual([['a', 'put']]);
    });

    it('leaves one that is queued while it looks at the item', async () => {
      get.mockImplementationOnce(async () => {
        await enqueue({ kind: 'layouts', id: 'a', modifiedAt: 1, op: 'put' });
        return null;
      });
      expect(await queue(change('a', 'delete', 2))).toEqual([['a', 'put']]);
    });
  });
});
