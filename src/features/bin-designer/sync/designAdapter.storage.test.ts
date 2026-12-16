// Real storage: IndexedDB (fake-indexeddb) and the localStorage registry, with
// no mock between the sync adapter and them.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/analytics/posthog', () => ({ trackDesignCreated: vi.fn() }));

import { designId } from '@/core/types';
import { isOk } from '@/core/result';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { loadRegistry } from '@/features/bin-designer/store/customBinRegistry';
import {
  TAG_APPEARANCE_STORAGE_KEY,
  useTagAppearanceStore,
} from '@/features/bin-designer/store/tagAppearance';
import {
  closeDesignerDb,
  getActiveDesignId,
  loadDesign,
  setActiveDesignId,
} from '@/features/bin-designer/storage/DesignerStorage';
import {
  DESIGNS_STORE,
  DESIGN_VERSIONS_STORE,
  getDb,
} from '@/features/bin-designer/storage/designerDb';
import { designAdapter } from './designAdapter';

function deleteDb(name: string): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

beforeEach(async () => {
  localStorage.clear();
  closeDesignerDb();
  await deleteDb('gridfinity-designer-v1');
});

describe('designAdapter.wipe', () => {
  it('also removes what the sync list leaves out', async () => {
    await designAdapter.applyRemote({
      id: 'synced',
      payload: { name: 'Tray', params: DEFAULT_BIN_PARAMS },
      modifiedAt: 1,
    });
    const db = await getDb();
    await db.put(DESIGNS_STORE, { id: 'unreadable', kind: 'toolRack', name: 'Pegs' });
    await db.put(DESIGN_VERSIONS_STORE, { id: 'v1', designId: 'unreadable', content: '?' });
    expect((await designAdapter.list()).map((item) => item.id)).toEqual(['synced']);

    setActiveDesignId(designId('synced'));

    await designAdapter.wipe?.();

    expect(getActiveDesignId()).toBeNull();
    expect(await db.count(DESIGNS_STORE)).toBe(0);
    expect(await db.count(DESIGN_VERSIONS_STORE)).toBe(0);
    expect(loadRegistry()).toEqual([]);
  });

  it('also removes the look of each tag, which holds the name of the tag', async () => {
    useTagAppearanceStore.getState().setTagAppearance('Client A', { color: '#f87171' });

    await designAdapter.wipe?.();

    expect(useTagAppearanceStore.getState().appearances).toEqual({});
    expect(localStorage.getItem(TAG_APPEARANCE_STORAGE_KEY)).toBeNull();
  });

  it('fails when the list of designs cannot be emptied', async () => {
    vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    await expect(designAdapter.wipe?.()).rejects.toThrow('rebuildRegistry');
    vi.restoreAllMocks();
  });
});

describe('designAdapter.applyRemote with real storage', () => {
  // A design made on another device has no registry entry here yet, and the
  // layout reads its split switch from the registry.
  it('registers a parametric design it pulls for the first time, split switch included', async () => {
    await designAdapter.applyRemote({
      id: 'remote-long',
      payload: {
        name: 'Long tray',
        params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 1, splitToFitBed: false },
      },
      modifiedAt: Date.parse('2026-11-12T00:00:00.000Z'),
    });

    const stored = await loadDesign(designId('remote-long'));
    expect(isOk(stored) && stored.value.params?.splitToFitBed).toBe(false);
    expect(loadRegistry().find((r) => r.id === 'remote-long')).toMatchObject({
      name: 'Long tray',
      width: 8,
      depth: 1,
      splitToFitBed: false,
    });
  });

  it('turns the switch back on in the registry when a later pull does', async () => {
    const pull = (splitToFitBed?: false) =>
      designAdapter.applyRemote({
        id: 'remote-long',
        payload: {
          name: 'Long tray',
          params: {
            ...DEFAULT_BIN_PARAMS,
            width: 8,
            depth: 1,
            ...(splitToFitBed === false ? { splitToFitBed } : {}),
          },
        },
        modifiedAt: Date.now(),
      });
    await pull(false);
    await pull();

    expect(loadRegistry().find((r) => r.id === 'remote-long')?.splitToFitBed).toBeUndefined();
  });

  // Sync pulls a design only when its modifiedAt is newer than the local one,
  // so a local copy that took this device's clock would be pulled at every
  // poll while the remote stamp is ahead of that clock.
  it('keeps the modifiedAt it pulled', async () => {
    const pulledAt = Date.now() + 5 * 60 * 60 * 1000;
    await designAdapter.applyRemote({
      id: 'remote-ahead',
      payload: { name: 'Ahead', params: DEFAULT_BIN_PARAMS },
      modifiedAt: pulledAt,
    });

    expect((await designAdapter.get('remote-ahead'))?.modifiedAt).toBe(pulledAt);
    expect((await designAdapter.list()).find((d) => d.id === 'remote-ahead')?.modifiedAt).toBe(
      pulledAt
    );
  });

  it('keeps the modifiedAt it pulled when the pull detaches a variant', async () => {
    await designAdapter.applyRemote({
      id: 'remote-variant',
      payload: { name: 'Variant', params: DEFAULT_BIN_PARAMS, variantOf: 'parent', overrides: {} },
      modifiedAt: Date.now() - 60_000,
    });
    const pulledAt = Date.now() + 5 * 60 * 60 * 1000;

    await designAdapter.applyRemote({
      id: 'remote-variant',
      payload: { name: 'Variant', params: DEFAULT_BIN_PARAMS },
      modifiedAt: pulledAt,
    });

    const stored = await loadDesign(designId('remote-variant'));
    expect(isOk(stored) && stored.value.variantOf).toBeUndefined();
    expect((await designAdapter.get('remote-variant'))?.modifiedAt).toBe(pulledAt);
  });
});
