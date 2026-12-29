// @vitest-environment jsdom
// Real storage: IndexedDB (fake-indexeddb), with no mock between the sync
// adapter and it.
import { openDB } from 'idb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { AdapterChange } from '@/core/sync/adapters/types';
import { baseplateDesignId } from '@/core/types';
import {
  closeBaseplateDb,
  deleteDesign,
  getActiveDesignId,
  setActiveDesignId,
  updateDesignName,
} from '@/features/baseplate/storage/BaseplateStorage';
import { loadRegistry } from '@/features/baseplate/store/baseplateRegistry';
import { expectOk } from '@/test/testUtils';
import { baseplateAdapter } from './baseplateAdapter';

beforeEach(async () => {
  closeBaseplateDb();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase('gridfinity-baseplate-v1');
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
});

describe('baseplateAdapter.wipe', () => {
  it('removes every baseplate and its place in the library', async () => {
    await baseplateAdapter.applyRemote({
      id: 'baseplate_1_remote',
      payload: { name: 'Drawer', params: DEFAULT_BASEPLATE_PARAMS },
      modifiedAt: 1,
    });
    expect(loadRegistry()).toHaveLength(1);
    setActiveDesignId(baseplateDesignId('baseplate_1_remote'));

    await baseplateAdapter.wipe?.();

    expect(getActiveDesignId()).toBeNull();
    expect(await baseplateAdapter.list()).toEqual([]);
    expect(loadRegistry()).toEqual([]);
  });

  it('fails when the list of baseplates cannot be emptied', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await expect(baseplateAdapter.wipe?.()).rejects.toThrow('rebuildRegistry');
    vi.restoreAllMocks();
  });
});

describe('baseplateAdapter.applyRemote with real storage', () => {
  // Sync pulls a baseplate only when its modifiedAt is newer than the local
  // one, so a local copy that took this device's clock would be pulled at
  // every poll while the remote stamp is ahead of that clock.
  it.each([
    ['a new baseplate', false],
    ['a baseplate this device already holds', true],
  ])('keeps the modifiedAt it pulled for %s', async (_label, heldBefore) => {
    const pull = (modifiedAt: number, name: string): Promise<void> =>
      baseplateAdapter.applyRemote({
        id: 'baseplate_1_remote',
        payload: { name, params: DEFAULT_BASEPLATE_PARAMS },
        modifiedAt,
      });
    if (heldBefore) await pull(Date.now() - 60_000, 'Older');
    const pulledAt = Date.now() + 5 * 60 * 60 * 1000;

    await pull(pulledAt, 'Ahead');

    const item = await baseplateAdapter.get('baseplate_1_remote');
    expect(item?.payload.name).toBe('Ahead');
    expect(item?.modifiedAt).toBe(pulledAt);
    expect(
      (await baseplateAdapter.list()).find((b) => b.id === 'baseplate_1_remote')?.modifiedAt
    ).toBe(pulledAt);
  });
});

describe('baseplateAdapter.subscribe with real storage', () => {
  it('gives a delete a time after an edit that is ahead of the clock', async () => {
    const id = baseplateDesignId('baseplate_1_remote');
    const ahead = Date.now() + 3_600_000;
    const payload = { name: 'Ahead', params: DEFAULT_BASEPLATE_PARAMS };
    await baseplateAdapter.applyRemote({ id, payload, modifiedAt: ahead });
    const changes: AdapterChange[] = [];
    const stop = baseplateAdapter.subscribe((change) => changes.push(change));

    expectOk(await deleteDesign(id));
    stop();

    expect(changes).toEqual([{ kind: 'delete', id, modifiedAt: ahead + 1 }]);
  });
});

describe('baseplateAdapter.applyRemote beside a save on this device', () => {
  const id = baseplateDesignId('baseplate_1_remote');
  const pull = (name: string, modifiedAt: number, onKeptLocal?: () => void): Promise<void> =>
    baseplateAdapter.applyRemote(
      { id, payload: { name, params: DEFAULT_BASEPLATE_PARAMS }, modifiedAt },
      onKeptLocal
    );
  const save = async (name: string): Promise<number> =>
    Date.parse(expectOk(await updateDesignName(id, name)).updatedAt);
  const held = async (): Promise<unknown[]> => {
    const item = await baseplateAdapter.get(id);
    return [item?.payload.name, item?.modifiedAt];
  };

  it('keeps out a copy older than the save, and says so', async () => {
    await pull('first', 1000);
    const savedAt = await save('saved here');
    const onKeptLocal = vi.fn();

    await pull('remote', savedAt - 1, onKeptLocal);

    expect(await held()).toEqual(['saved here', savedAt]);
    expect(onKeptLocal).toHaveBeenCalledOnce();
  });

  it.each([
    ['a newer copy', 1],
    ['a copy with the same time', 0],
  ])('takes %s', async (_label, later) => {
    await pull('first', 1000);
    const pulledAt = (await save('saved here')) + later;
    const onKeptLocal = vi.fn();

    await pull('remote', pulledAt, onKeptLocal);

    expect(await held()).toEqual(['remote', pulledAt]);
    expect(onKeptLocal).not.toHaveBeenCalled();
  });

  // A step is one turn of the event loop, so the pull meets the save at each
  // stage of its write. With -1 the save starts as the pull reads.
  it.each([-1, 0, 1, 2, 3])(
    'keeps and queues a save that is %i steps ahead of the pull',
    async (lead) => {
      await pull('first', 1000);
      const changes: AdapterChange[] = [];
      const stop = baseplateAdapter.subscribe((change) => changes.push(change));

      const early = lead < 0 ? pull('remote', 2000) : null;
      const saving = save('saved here');
      for (let step = 0; step < lead; step++) await new Promise((done) => setImmediate(done));
      await (early ?? pull('remote', 2000));
      const savedAt = await saving;

      expect(await held()).toEqual(['saved here', savedAt]);
      expect(changes).toEqual([{ kind: 'put', id, modifiedAt: savedAt }]);
      stop();
    }
  );

  it('restores a baseplate whose stored row cannot be read, whatever its time', async () => {
    await pull('first', 1000);
    closeBaseplateDb();
    const db = await openDB('gridfinity-baseplate-v1', 1);
    await db.put('designs', { id, name: 'broken', updatedAt: '2099-01-01' });
    db.close();

    await pull('remote', 2000);

    expect(await held()).toEqual(['remote', 2000]);
  });
});
