// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/analytics/posthog', () => ({ trackDesignCreated: () => {} }));
vi.mock('@/shared/analytics/posthog/eventsErrors', () => ({ captureException: vi.fn() }));
import type { DesignId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { closeDesignerDb, DESIGNS_STORE, getDb } from '@/features/bin-designer/storage/designerDb';
import * as storage from '@/features/bin-designer/storage/DesignerStorage';
import {
  createVariant,
  deleteDesign,
  loadDesign,
  saveDesign,
  updateDesignParams,
} from '@/features/bin-designer/storage/DesignerStorage';
import * as versions from '@/features/bin-designer/storage/DesignVersionService';
import { loadRegistry } from '@/features/bin-designer/store/customBinRegistry';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import type { BinParams, Cutout, SavedDesign } from '@/features/bin-designer/types';
import { MAX_VERSIONS_PER_DESIGN } from '@/features/bin-designer/types';
import { err, storageUnavailable } from '@/core/result';
import { __resetMeshStoreForTests } from '@/shared/generation/meshStore';
import { onSyncEvent } from '@/shared/events/syncEventBus';
import type { DesignSavedEvent } from '@/shared/events/syncEventBus';
import type { TFunction } from '@/i18n';
import { expectOk, resetAllStores } from '@/test/testUtils';
import { settingsSync } from './settingsSync';
import { undoSettingsSync, writeSettingsSync } from './settingsSyncWrite';

const t: TFunction = (key) => key;
const SOURCE: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  height: 6,
  wallThickness: 1.6,
  base: { ...DEFAULT_BIN_PARAMS.base, lightweight: true },
};
const sync = settingsSync(SOURCE, { t, nozzleSizeMm: 0.4 });
const NAME = 'Before settings sync';

async function design(name: string, over: Partial<BinParams> = {}): Promise<SavedDesign> {
  return expectOk(
    await saveDesign({
      name,
      params: { ...DEFAULT_BIN_PARAMS, ...over },
      thumbnail: 'data:,old',
      exportFileNameConfig: null,
    })
  );
}
const stored = async (id: DesignId): Promise<BinParams | undefined> =>
  expectOk(await loadDesign(id)).params;
const versionsOf = async (id: DesignId) => expectOk(await versions.listDesignVersions(id));
const deleteDb = (name: string): Promise<void> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(new Error(`could not delete ${name}`));
  });
const failRead = (id: DesignId): void => {
  const real = storage.loadDesign;
  vi.spyOn(storage, 'loadDesign').mockImplementation(async (asked) =>
    asked === id ? err(storageUnavailable('indexedDB', new Error('busy'))) : real(asked)
  );
};

describe('settingsSyncWrite', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    resetAllStores();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    closeDesignerDb();
    __resetMeshStoreForTests();
    await deleteDb('gridfinity-designer-v1');
    await deleteDb('gridfinity-mesh-files');
  });

  it('writes each design, keeps a version of it, and tells the layout its size', async () => {
    const small = await design('Small', { width: 1 });
    const large = await design('Large', { width: 4 });
    const seen: DesignSavedEvent[] = [];
    const stop = onSyncEvent<DesignSavedEvent>('design-saved', (event) => seen.push(event));
    const outcome = await writeSettingsSync(
      sync,
      [small, large],
      ['height', 'wallThickness'],
      NAME
    );
    stop();
    expect(outcome.synced.map((entry) => entry.name)).toEqual(['Small', 'Large']);
    expect(await stored(small.id)).toMatchObject({ width: 1, height: 6, wallThickness: 1.6 });
    expect(await stored(large.id)).toMatchObject({ width: 4, height: 6, wallThickness: 1.6 });
    expect(seen.map((event) => event.dimensions)).toEqual([
      { width: 1, depth: 2, height: 6 },
      { width: 4, depth: 2, height: 6 },
    ]);
    const [version] = await versionsOf(small.id);
    expect(version).toMatchObject({ name: NAME, origin: 'pre-restore', thumbnail: 'data:,old' });
    const content = expectOk(await versions.readDesignVersion(version.id));
    expect(content.params).toMatchObject({ height: 3, wallThickness: 1.2 });
  });

  it('copies what a design can take and reports the rest', async () => {
    const scooped = await design('Scooped', {
      scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
    });
    const outcome = await writeSettingsSync(
      sync,
      [scooped],
      ['wallThickness', 'lightweight'],
      NAME
    );
    expect(outcome.skipped).toEqual([
      {
        id: scooped.id,
        name: 'Scooped',
        settings: [{ setting: 'lightweight', reason: 'binDesigner.scoopDisablesLightweight' }],
      },
    ]);
    expect(await stored(scooped.id)).toMatchObject({ wallThickness: 1.6 });
  });

  it('writes nothing to a design that already matches', async () => {
    const same = await design('Same', { wallThickness: 1.6 });
    const outcome = await writeSettingsSync(sync, [same], ['wallThickness'], NAME);
    expect(outcome).toEqual({ synced: [], skipped: [], failed: [], evicted: [] });
    expect(await versionsOf(same.id)).toEqual([]);
  });

  it('leaves a design alone when its version cannot be saved', async () => {
    const one = await design('One');
    vi.spyOn(versions, 'createDesignVersion').mockResolvedValue(
      err(storageUnavailable('indexedDB', new Error('full')))
    );
    const outcome = await writeSettingsSync(sync, [one], ['wallThickness'], NAME);
    expect(outcome.failed).toEqual(['One']);
    expect(await stored(one.id)).toMatchObject({ wallThickness: 1.2 });
  });

  it('names a design that it cannot read, and writes the others', async () => {
    const gone = await design('Gone');
    const here = await design('Here');
    expectOk(await deleteDesign(gone.id));
    const outcome = await writeSettingsSync(sync, [gone, here], ['wallThickness'], NAME);
    expect(outcome.failed).toEqual(['Gone']);
    expect(outcome.synced.map((entry) => entry.name)).toEqual(['Here']);
  });

  it('never writes a variant itself, and moves it with its parent', async () => {
    const parent = await design('Parent');
    const variant = expectOk(
      await createVariant(parent.id, 'Variant', { dimensions: { width: 5 } })
    );
    const direct = await writeSettingsSync(sync, [variant], ['wallThickness'], NAME);
    expect(direct.synced).toEqual([]);
    expect(direct.failed).toEqual(['Variant']);
    expect(await stored(variant.id)).toMatchObject({ wallThickness: 1.2 });
    const seen: DesignSavedEvent[] = [];
    const stop = onSyncEvent<DesignSavedEvent>('design-saved', (event) => seen.push(event));
    await writeSettingsSync(sync, [parent], ['wallThickness', 'height'], NAME);
    stop();
    expect(await stored(variant.id)).toMatchObject({ width: 5, height: 6, wallThickness: 1.6 });
    expect(seen.find((event) => event.designId === variant.id)?.dimensions).toEqual({
      width: 5,
      depth: 2,
      height: 6,
    });
    expect(loadRegistry().find((ref) => ref.id === variant.id)).toMatchObject({ height: 6 });
  });

  it('names a variant whose parent it cannot read, and writes nothing to it', async () => {
    const parent = await design('Parent');
    const variant = expectOk(await createVariant(parent.id, 'Variant', {}));
    failRead(parent.id);
    const outcome = await writeSettingsSync(sync, [variant], ['wallThickness'], NAME);
    expect(outcome.failed).toEqual(['Variant']);
    expect(await stored(variant.id)).toMatchObject({ wallThickness: 1.2 });
  });

  it('does not write over a save that lands while its copy is made', async () => {
    const one = await design('One');
    const create = versions.createDesignVersion;
    vi.spyOn(versions, 'createDesignVersion').mockImplementation(async (...args) => {
      expectOk(await updateDesignParams(one.id, { ...one.params, depth: 5 } as BinParams));
      return create(...args);
    });
    const outcome = await writeSettingsSync(sync, [one], ['wallThickness'], NAME);
    expect(outcome.failed).toEqual(['One']);
    expect(await stored(one.id)).toMatchObject({ depth: 5, wallThickness: 1.2 });
    expect(await versionsOf(one.id)).toEqual([]);
  });

  it('takes its write back when the open design changes while it waits', async () => {
    const open = await design('Open');
    useDesignerStore.getState().loadDesign(expectOk(await loadDesign(open.id)));
    const replace = storage.replaceDesignParams;
    vi.spyOn(storage, 'replaceDesignParams').mockImplementationOnce(async (...args) => {
      const written = await replace(...args);
      useDesignerStore.getState().setParams({ depth: 3 });
      return written;
    });
    const outcome = await writeSettingsSync(sync, [open], ['wallThickness'], NAME);
    expect(outcome.failed).toEqual(['Open']);
    expect(await stored(open.id)).toMatchObject({ wallThickness: 1.2 });
    expect(useDesignerStore.getState().params).toMatchObject({ depth: 3, wallThickness: 1.2 });
    expect(await versionsOf(open.id)).toEqual([]);
  });

  it('tells the layout no size of a parent or its variants that it takes back', async () => {
    const parent = await design('Parent');
    const variant = expectOk(await createVariant(parent.id, 'Variant', {}));
    useDesignerStore.getState().loadDesign(expectOk(await loadDesign(parent.id)));
    const replace = storage.replaceDesignParams;
    vi.spyOn(storage, 'replaceDesignParams').mockImplementationOnce(async (...args) => {
      const written = await replace(...args);
      useDesignerStore.getState().setParams({ depth: 3 });
      return written;
    });
    const seen: DesignSavedEvent[] = [];
    const stop = onSyncEvent<DesignSavedEvent>('design-saved', (event) => seen.push(event));
    const outcome = await writeSettingsSync(sync, [parent], ['height'], NAME);
    stop();
    expect(outcome.failed).toEqual(['Parent']);
    expect(await stored(variant.id)).toMatchObject({ height: DEFAULT_BIN_PARAMS.height });
    expect(seen.map((event) => event.designId)).toContain(variant.id);
    expect(seen.map((event) => event.dimensions.height)).not.toContain(SOURCE.height);
  });

  it('writes a variant whose parent is gone, as a design of its own', async () => {
    const parent = await design('Parent');
    const variant = expectOk(await createVariant(parent.id, 'Variant', {}));
    expectOk(await deleteDesign(parent.id));
    const outcome = await writeSettingsSync(sync, [variant], ['wallThickness'], NAME);
    expect(outcome.synced.map((entry) => entry.name)).toEqual(['Variant']);
    expect(await stored(variant.id)).toMatchObject({ wallThickness: 1.6 });
  });

  it('updates the open design as one undo step', async () => {
    const open = await design('Open');
    useDesignerStore.getState().loadDesign(expectOk(await loadDesign(open.id)));
    await writeSettingsSync(sync, [open], ['wallThickness'], NAME);
    expect(useDesignerStore.getState().params.wallThickness).toBe(1.6);
    expect(useDesignerStore.getState().designName).toBe('Open');
    useDesignerStore.getState().undo();
    expect(useDesignerStore.getState().params.wallThickness).toBe(1.2);
  });

  it('does not write under an open design with an edit that is not stored', async () => {
    const open = await design('Open');
    useDesignerStore.getState().loadDesign(expectOk(await loadDesign(open.id)));
    useDesignerStore.getState().setParams({ depth: 3 });
    const outcome = await writeSettingsSync(sync, [open], ['wallThickness'], NAME);
    expect(outcome.failed).toEqual(['Open']);
    expect(useDesignerStore.getState().params).toMatchObject({ depth: 3, wallThickness: 1.2 });
    expect(await versionsOf(open.id)).toEqual([]);
  });

  it('keeps its copy when it cannot take back a write under a changed editor', async () => {
    const open = await design('Open');
    useDesignerStore.getState().loadDesign(expectOk(await loadDesign(open.id)));
    const replace = storage.replaceDesignParams;
    vi.spyOn(storage, 'replaceDesignParams')
      .mockImplementationOnce(async (...args) => {
        const written = await replace(...args);
        useDesignerStore.getState().setParams({ depth: 3 });
        return written;
      })
      .mockResolvedValueOnce(err(storageUnavailable('indexedDB', new Error('busy'))));
    const outcome = await writeSettingsSync(sync, [open], ['wallThickness'], NAME);
    expect(outcome.failed).toEqual(['Open']);
    expect(await stored(open.id)).toMatchObject({ wallThickness: 1.6 });
    expect(await versionsOf(open.id)).toHaveLength(1);
  });

  it('moves an open variant with its parent, and back with Undo', async () => {
    const parent = await design('Parent');
    const variant = expectOk(await createVariant(parent.id, 'Variant', {}));
    useDesignerStore.getState().loadDesign(expectOk(await loadDesign(variant.id)));
    const { synced } = await writeSettingsSync(sync, [parent], ['wallThickness'], NAME);
    expect(useDesignerStore.getState().params.wallThickness).toBe(1.6);
    expect(await undoSettingsSync(synced)).toEqual({ undone: 1, kept: 0 });
    expect(useDesignerStore.getState().params.wallThickness).toBe(1.2);
  });

  it('does not write a parent under an open variant with an edit that is not stored', async () => {
    const parent = await design('Parent');
    const variant = expectOk(await createVariant(parent.id, 'Variant', {}));
    useDesignerStore.getState().loadDesign(expectOk(await loadDesign(variant.id)));
    useDesignerStore.getState().setParams({ depth: 3 });
    const outcome = await writeSettingsSync(sync, [parent], ['wallThickness'], NAME);
    expect(outcome.failed).toEqual(['Parent']);
    expect(await stored(parent.id)).toMatchObject({ wallThickness: 1.2 });
    expect(await versionsOf(parent.id)).toEqual([]);
  });

  it('keeps its three newest copies, and every version that it did not make', async () => {
    const one = await design('One');
    const content = { name: 'One', params: one.params };
    expectOk(await versions.createDesignVersion(one.id, 'Mine', content, null));
    expectOk(await versions.createDesignVersion(one.id, 'Restored', content, null, 'pre-restore'));
    for (const thickness of [0.8, 1.6, 2, 2.4, 0.4]) {
      const step = settingsSync({ ...SOURCE, wallThickness: thickness }, { t, nozzleSizeMm: 0.4 });
      await writeSettingsSync(step, [one], ['wallThickness'], NAME);
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    const names = (await versionsOf(one.id)).map((version) => version.name);
    expect(names.filter((name) => name === NAME)).toHaveLength(3);
    expect(names).toEqual(expect.arrayContaining(['Mine', 'Restored']));
  });

  it('keeps the copy that it just made when older copies carry a later time', async () => {
    const one = await design('One');
    const later = new Date(Date.now() + 3_600_000);
    vi.useFakeTimers({ now: later, toFake: ['Date'] });
    for (let copy = 0; copy < 3; copy += 1) {
      const content = { name: 'One', params: one.params };
      expectOk(await versions.createDesignVersion(one.id, NAME, content, null, 'pre-restore'));
    }
    vi.useRealTimers();
    const { synced } = await writeSettingsSync(sync, [one], ['wallThickness'], NAME);
    const ids = (await versionsOf(one.id)).map((version) => version.id);
    expect(ids).toHaveLength(3);
    expect(ids).toContain(synced[0]?.versionId);
  });

  it('drops a version for a full history only after the write, and names it', async () => {
    const full = await design('Full');
    const content = { name: 'Full', params: full.params };
    for (let named = 0; named < MAX_VERSIONS_PER_DESIGN; named += 1) {
      expectOk(await versions.createDesignVersion(full.id, `Mine ${named}`, content, null));
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    vi.spyOn(storage, 'replaceDesignParams').mockResolvedValueOnce(
      err(storageUnavailable('indexedDB', new Error('full')))
    );
    const failed = await writeSettingsSync(sync, [full], ['wallThickness'], NAME);
    expect(failed).toMatchObject({ failed: ['Full'], evicted: [] });
    expect(await versionsOf(full.id)).toHaveLength(MAX_VERSIONS_PER_DESIGN);
    const done = await writeSettingsSync(sync, [full], ['wallThickness'], NAME);
    expect(done.evicted).toEqual([expect.objectContaining({ name: 'Mine 0', origin: 'manual' })]);
    expect(await versionsOf(full.id)).toHaveLength(MAX_VERSIONS_PER_DESIGN);
  });

  it('undoes the sync and removes the copy that it made', async () => {
    const one = await design('One');
    const two = await design('Two', { width: 3 });
    const { synced } = await writeSettingsSync(sync, [one, two], ['wallThickness'], NAME);
    expect(await undoSettingsSync(synced)).toEqual({ undone: 2, kept: 0 });
    expect(await stored(one.id)).toEqual(one.params);
    expect(await stored(two.id)).toMatchObject({ width: 3, wallThickness: 1.2 });
    expect(await versionsOf(one.id)).toEqual([]);
  });

  it('undoes the sync of a design that it wrote with a part incomplete', async () => {
    const trayBottom = { extraHeightMm: 2 } as never;
    const after = { ...DEFAULT_BIN_PARAMS, base: { ...DEFAULT_BIN_PARAMS.base, trayBottom } };
    const { id, name } = await design('One', after);
    const synced = [{ id, name, before: DEFAULT_BIN_PARAMS, after, versionId: 'none' }];
    expect(await undoSettingsSync(synced)).toEqual({ undone: 1, kept: 0 });
  });

  it('does not undo over an edit made after the sync', async () => {
    const one = await design('One');
    const { synced } = await writeSettingsSync(sync, [one], ['wallThickness'], NAME);
    const edited = { ...(await stored(one.id)), depth: 4 } as BinParams;
    expectOk(await updateDesignParams(one.id, edited));
    expect(await undoSettingsSync(synced)).toEqual({ undone: 0, kept: 1 });
    expect(await stored(one.id)).toMatchObject({ depth: 4, wallThickness: 1.6 });
    expect(await versionsOf(one.id)).toHaveLength(1);
  });

  it('counts a design that it cannot read as kept', async () => {
    const one = await design('One');
    const { synced } = await writeSettingsSync(sync, [one], ['wallThickness'], NAME);
    failRead(one.id);
    expect(await undoSettingsSync(synced)).toEqual({ undone: 0, kept: 1 });
  });

  it('keeps a copy that the maker pinned after the sync', async () => {
    const one = await design('One');
    const { synced } = await writeSettingsSync(sync, [one], ['wallThickness'], NAME);
    expectOk(await versions.setDesignVersionPinned(synced[0]?.versionId ?? '', true));
    expect(await undoSettingsSync(synced)).toEqual({ undone: 1, kept: 0 });
    expect(await versionsOf(one.id)).toHaveLength(1);
  });

  it('undoes a design whose mesh the write moved to the mesh store', async () => {
    const cutout: Cutout = {
      id: 'c1',
      shape: 'mesh',
      meshId: 'm1',
      x: 5,
      y: 5,
      width: 20,
      depth: 10,
      cutDepth: 5,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
    };
    const asset = {
      name: 'wrench',
      data: 'AAAA',
      triangleCount: 1,
      sizeMm: { x: 20, y: 10, z: 5 },
      outlines: [
        [
          { x: 0, y: 0 },
          { x: 20, y: 0 },
          { x: 0, y: 10 },
        ],
      ],
    };
    const inline: SavedDesign = {
      id: 'design_inline' as DesignId,
      name: 'Inline',
      params: { ...DEFAULT_BIN_PARAMS, cutouts: [cutout], meshAssets: { m1: asset } },
      thumbnail: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      exportFileNameConfig: null,
    };
    await (await getDb()).put(DESIGNS_STORE, inline);
    const { synced } = await writeSettingsSync(sync, [inline], ['wallThickness'], NAME);
    expect(synced).toHaveLength(1);
    expect(await undoSettingsSync(synced)).toEqual({ undone: 1, kept: 0 });
    expect(await stored(inline.id)).toMatchObject({ wallThickness: 1.2 });
  });
});
