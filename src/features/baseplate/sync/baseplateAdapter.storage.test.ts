// @vitest-environment jsdom
// Real storage: IndexedDB (fake-indexeddb), with no mock between the sync
// adapter and it.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { baseplateDesignId } from '@/core/types';
import {
  closeBaseplateDb,
  getActiveDesignId,
  setActiveDesignId,
} from '@/features/baseplate/storage/BaseplateStorage';
import { loadRegistry } from '@/features/baseplate/store/baseplateRegistry';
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
