// Real storage: IndexedDB (fake-indexeddb) and the localStorage registry, with
// no mock between the sync adapter and them.
import { openDB, type IDBPDatabase } from 'idb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/analytics/posthog', () => ({ trackDesignCreated: vi.fn() }));

import { designId } from '@/core/types';
import { isOk } from '@/core/result';
import { RESTORED_DESIGNS_KEY } from '@/core/storage/storageKeys';
import type { AdapterChange } from '@/core/sync/adapters/types';
import type { SavedDesign } from '@/features/bin-designer/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { loadRegistry } from '@/features/bin-designer/store/customBinRegistry';
import {
  TAG_APPEARANCE_STORAGE_KEY,
  useTagAppearanceStore,
} from '@/features/bin-designer/store/tagAppearance';
import {
  closeDesignerDb,
  detachVariant,
  getActiveDesignId,
  loadDesign,
  savePulledDesign,
  setActiveDesignId,
  updateDesignName,
} from '@/features/bin-designer/storage/DesignerStorage';
import {
  DESIGNS_STORE,
  DESIGN_VERSIONS_STORE,
  getDb,
} from '@/features/bin-designer/storage/designerDb';
import { expectOk } from '@/test/testUtils';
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

describe('designAdapter.applyRemote beside a save on this device', () => {
  const id = designId('d1');
  const pull = (name: string, modifiedAt: number, onKeptLocal?: () => void): Promise<void> =>
    designAdapter.applyRemote(
      { id, payload: { name, params: DEFAULT_BIN_PARAMS }, modifiedAt },
      onKeptLocal
    );
  const save = async (name: string): Promise<number> =>
    Date.parse(expectOk(await updateDesignName(id, name)).updatedAt);
  const held = async (): Promise<unknown[]> => {
    const item = await designAdapter.get(id);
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
      const stop = designAdapter.subscribe((change) => changes.push(change));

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

  describe('when the design is a variant', () => {
    const pullLinked = (modifiedAt: number, variantOf?: string): Promise<void> =>
      designAdapter.applyRemote({
        id,
        payload: { name: 'remote', params: DEFAULT_BIN_PARAMS, ...(variantOf && { variantOf }) },
        modifiedAt,
      });
    const steps = async (count: number): Promise<void> => {
      for (let step = 0; step < count; step++) await new Promise((done) => setImmediate(done));
    };
    let changes: AdapterChange[];
    let stop: () => void;

    beforeEach(async () => {
      await pullLinked(1000, 'parent');
      changes = [];
      stop = designAdapter.subscribe((change) => changes.push(change));
    });
    afterEach(() => stop());

    it.each([0, 1, 2, 3, 4, 5, 6])(
      'keeps and queues a save made %i steps into a pull that detaches it',
      async (delay) => {
        const pulling = pullLinked(2000);
        await steps(delay);
        const savedAt = await save('saved here');
        await pulling;

        expect(await held()).toEqual(['saved here', savedAt]);
        expect(expectOk(await loadDesign(id)).variantOf).toBeUndefined();
        expect(changes).toEqual([{ kind: 'put', id, modifiedAt: savedAt }]);
      }
    );

    it.each([-3, -2, -1, 0, 1, 2, 3])(
      'keeps and queues a detach that is %i steps ahead of a pull',
      async (lead) => {
        const early = lead < 0 ? pullLinked(2000, 'parent') : null;
        await steps(-lead - 1);
        const detaching = detachVariant(id);
        await steps(lead);
        await (early ?? pullLinked(2000, 'parent'));
        const detachedAt = Date.parse(expectOk(await detaching).updatedAt);

        const stored = expectOk(await loadDesign(id));
        expect(stored.variantOf).toBeUndefined();
        expect(Date.parse(stored.updatedAt)).toBe(detachedAt);
        expect(changes).toEqual([{ kind: 'put', id, modifiedAt: detachedAt }]);
      }
    );
  });

  describe('when another tab saves between the read and the write', () => {
    const EDITED_AT = Date.parse('2099-01-01T00:00:00.000Z');
    const EDIT = {
      id,
      name: 'other tab',
      params: DEFAULT_BIN_PARAMS,
      thumbnail: null,
      exportFileNameConfig: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: new Date(EDITED_AT).toISOString(),
    };
    let otherTab: IDBPDatabase;

    beforeEach(async () => {
      await getDb();
      otherTab = await openDB('gridfinity-designer-v1');
    });
    afterEach(() => {
      vi.restoreAllMocks();
      otherTab.close();
    });

    function editBeforeNextWrite(): void {
      const { transaction } = IDBDatabase.prototype;
      let isEdited = false;
      vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(function (
        this: IDBDatabase,
        ...args
      ) {
        if (args[1] === 'readwrite' && !isEdited) {
          isEdited = true;
          void otherTab.put(DESIGNS_STORE, EDIT);
        }
        return transaction.apply(this, args);
      });
    }

    async function storeFromLink(): Promise<void> {
      await pull('from link', 5000);
      const updatedAt = new Date(5000).toISOString();
      localStorage.setItem(RESTORED_DESIGNS_KEY, JSON.stringify({ [id]: { copy: 0, updatedAt } }));
    }

    const mergeAtSignIn = (onKeptLocal: () => void): Promise<void> =>
      designAdapter.applyRemote(
        { id, payload: { name: 'account', params: DEFAULT_BIN_PARAMS }, modifiedAt: 2000 },
        onKeptLocal,
        true
      );

    it.each([
      ['a link design', storeFromLink],
      ['a design that was not here yet', () => Promise.resolve()],
      [
        'a design that could not be read',
        async () => {
          await otherTab.put(DESIGNS_STORE, { id, name: 'broken', updatedAt: '2026-01-01' });
        },
      ],
    ])('keeps the edit of %s, and says so', async (_label, seed) => {
      await seed();
      const onKeptLocal = vi.fn();
      editBeforeNextWrite();

      await mergeAtSignIn(onKeptLocal);

      expect(await held()).toEqual(['other tab', EDITED_AT]);
      expect(onKeptLocal).toHaveBeenCalledOnce();
    });

    it('merges again with the newer row', async () => {
      await storeFromLink();
      const merge = vi.fn(
        (stored: SavedDesign | null) => stored && { ...stored, tags: ['pulled'] }
      );
      editBeforeNextWrite();

      expectOk(await savePulledDesign(id, merge));

      expect(merge.mock.calls.map(([stored]) => stored?.name)).toEqual(['from link', 'other tab']);
      expect(expectOk(await loadDesign(id))).toMatchObject({ name: 'other tab', tags: ['pulled'] });
    });

    it('stores the copy of the account when no edit comes', async () => {
      await storeFromLink();
      const onKeptLocal = vi.fn();

      await mergeAtSignIn(onKeptLocal);

      expect(await held()).toEqual(['account', 2000]);
      expect(onKeptLocal).not.toHaveBeenCalled();
    });
  });

  it.each([
    ['has no params', {}],
    ['has a kind and no content', { kind: 'assembly' }],
  ])('restores a design whose stored row %s, whatever its time', async (_label, row) => {
    const db = await getDb();
    await db.put(DESIGNS_STORE, { id, name: 'broken', updatedAt: '2099-01-01', ...row });

    await pull('remote', 2000);

    expect(await held()).toEqual(['remote', 2000]);
  });
});
