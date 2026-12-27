import { beforeEach, describe, expect, it, vi } from 'vitest';
import { unstoredChanges } from './localChanges';
import type { LocalChange } from './localChanges';
import { __resetForTests as resetOutbox, clearAll, getAll } from './outbox';

const change = (id: string, kind: 'put' | 'delete' = 'put', modifiedAt = 1): LocalChange => ({
  kind: 'layouts',
  change: { kind, id, modifiedAt },
  madeAt: Date.now(),
});
const running = (): boolean => false;
const queued = async (): Promise<unknown[]> => (await getAll()).map(({ id, op }) => [id, op]);

describe('unstoredChanges', () => {
  beforeEach(async () => {
    resetOutbox();
    await clearAll();
  });

  it('queues the newest change of each item once', async () => {
    const changes = unstoredChanges();
    changes.keep([change('a'), change('b')]);
    changes.keep([change('a', 'delete', 2)]);
    await changes.queue(running);
    expect(await queued()).toEqual([
      ['a', 'delete'],
      ['b', 'put'],
    ]);

    await clearAll();
    await changes.queue(running);
    expect(await queued()).toEqual([]);
  });

  it('keeps a change that is refused again', async () => {
    const changes = unstoredChanges();
    changes.keep([change('a')]);
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
      throw new Error('idb closed');
    });
    await expect(changes.queue(running)).rejects.toThrow('idb closed');
    put.mockRestore();
    await changes.queue(running);
    expect(await queued()).toEqual([['a', 'put']]);
  });

  it('keeps a newer change that fails while the older one is stored', async () => {
    const changes = unstoredChanges();
    changes.keep([change('a')]);
    const queueing = changes.queue(running);
    changes.keep([change('a', 'delete', 2)]);
    await queueing;
    await clearAll();
    await changes.queue(running);
    expect(await queued()).toEqual([['a', 'delete']]);
  });

  it('stops between two changes when the session ends', async () => {
    const changes = unstoredChanges();
    changes.keep([change('a'), change('b')]);
    let looks = 0;
    await changes.queue(() => (looks += 1) > 1);
    expect(await queued()).toEqual([['a', 'put']]);
  });
});
