// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/analytics/posthog', () => ({ trackDesignCreated: () => {} }));
vi.mock('@/shared/analytics/posthog/eventsErrors', () => ({ captureException: vi.fn() }));
import type { DesignId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { closeDesignerDb } from '@/features/bin-designer/storage/designerDb';
import {
  createVariant,
  deleteDesign,
  loadDesign,
  saveDesign,
  updateDesignParams,
} from '@/features/bin-designer/storage/DesignerStorage';
import * as versions from '@/features/bin-designer/storage/DesignVersionService';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import type { BinParams, SavedDesign } from '@/features/bin-designer/types';
import { err, storageUnavailable } from '@/core/result';
import { onSyncEvent } from '@/shared/events/syncEventBus';
import type { DesignSavedEvent } from '@/shared/events/syncEventBus';
import type { TFunction } from '@/i18n';
import { expectOk } from '@/test/testUtils';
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

describe('settingsSyncWrite', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    useDesignerStore.setState({ currentDesignId: null });
    closeDesignerDb();
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase('gridfinity-designer-v1');
      request.onsuccess = () => resolve();
      request.onerror = () => reject(new Error('could not delete the database'));
    });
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
    expect(await stored(variant.id)).toMatchObject({ wallThickness: 1.2 });
    await writeSettingsSync(sync, [parent], ['wallThickness'], NAME);
    expect(await stored(variant.id)).toMatchObject({ width: 5, wallThickness: 1.6 });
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

  it('keeps the three newest automatic copies and every named one', async () => {
    const one = await design('One');
    expectOk(
      await versions.createDesignVersion(one.id, 'Mine', { name: 'One', params: one.params }, null)
    );
    for (const thickness of [0.8, 1.6, 2, 2.4, 0.4]) {
      const step = settingsSync({ ...SOURCE, wallThickness: thickness }, { t, nozzleSizeMm: 0.4 });
      await writeSettingsSync(step, [one], ['wallThickness'], NAME);
      await new Promise((resolve) => setTimeout(resolve, 2));
    }
    const left = await versionsOf(one.id);
    expect(left.filter((version) => version.origin === 'pre-restore')).toHaveLength(3);
    expect(left.filter((version) => version.name === 'Mine')).toHaveLength(1);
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

  it('does not undo over an edit made after the sync', async () => {
    const one = await design('One');
    const { synced } = await writeSettingsSync(sync, [one], ['wallThickness'], NAME);
    const edited = { ...(await stored(one.id)), depth: 4 } as BinParams;
    expectOk(await updateDesignParams(one.id, edited));
    expect(await undoSettingsSync(synced)).toEqual({ undone: 0, kept: 1 });
    expect(await stored(one.id)).toMatchObject({ depth: 4, wallThickness: 1.6 });
    expect(await versionsOf(one.id)).toHaveLength(1);
  });
});
