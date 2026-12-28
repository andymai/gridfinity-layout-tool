import { beforeEach, expect, it, vi } from 'vitest';
import { restoreSharedDesigns } from '@/core/storage';
import { clearAllData } from '@/core/storage/backends/indexedDB';
import { registerDesignStorePort } from '@/core/storage/designStorePort';
import { designId } from '@/core/types';
import type { DesignId, Layout } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { encodeLayoutLink } from '@/shared/plan/layoutLink';
import { createTestBin, createTestLayout, expectOk } from '@/test/testUtils';
import {
  clearDesigns,
  deleteDesign,
  listDesigns,
  loadDesign,
  saveDesign,
  updateDesignName,
} from '@/features/bin-designer/storage/DesignerStorage';
import { DESIGNS_STORE, getDb } from '@/features/bin-designer/storage/designerDb';
import { designStoreAdapter } from '@/features/bin-designer/storage/designStoreAdapter';

const base = createTestLayout();
const layout = {
  ...base,
  bins: [createTestBin({ layerId: base.layers[0].id, linkedDesignId: designId('cup') })],
};
const designs = [{ id: 'cup', name: 'Cup', params: DEFAULT_BIN_PARAMS }];
const link = expectOk(encodeLayoutLink({ ...layout, linkedDesigns: designs }));

const designOf = (opened: Layout | null): DesignId => {
  const id = opened?.bins[0].linkedDesignId;
  if (!id) throw new Error('no design');
  return id;
};

beforeEach(async () => {
  await clearAllData();
  await clearDesigns();
  localStorage.clear();
  registerDesignStorePort(designStoreAdapter);
});

it.each([
  [
    'layout link',
    async () => {
      const { importLayoutLink } = await import('@/core/storage/layoutLinkImport');
      return (await importLayoutLink(link)).layout;
    },
  ],
  ['cloud share', async () => (await restoreSharedDesigns('AbCdEf123456', layout, designs)).layout],
])('keeps the new name of a design when its %s opens again', async (_name, open) => {
  const id = designOf(await open());
  expectOk(await updateDesignName(id, 'My cup'));

  await open();

  expect(expectOk(await loadDesign(id)).name).toBe('My cup');
});

const share = (sent: typeof designs) => restoreSharedDesigns('AbCdEf123456', layout, sent);
const allDesigns = async (): Promise<string[]> =>
  expectOk(await listDesigns())
    .map((design) => design.name)
    .sort();

it('keeps the export file name that the person set on a design of the share', async () => {
  const id = designOf((await share(designs)).layout);
  const stored = expectOk(await loadDesign(id));
  const fileName = { style: 'custom', customName: 'cup' } as const;
  expectOk(await saveDesign({ ...stored, exportFileNameConfig: fileName }));

  await share(designs);

  expect(expectOk(await loadDesign(id)).exportFileNameConfig).toEqual(fileName);
});

it('gives a design that the person did not change the update of the share', async () => {
  const id = designOf((await share(designs)).layout);

  const reopened = await share([{ ...designs[0], name: 'Mug' }]);

  expect(designOf(reopened.layout)).toBe(id);
  expect(expectOk(await loadDesign(id)).name).toBe('Mug');
  expect(await allDesigns()).toEqual(['Mug']);
});

it('stores the design of the share beside a changed design, once', async () => {
  const id = designOf((await share(designs)).layout);
  expectOk(await updateDesignName(id, 'My cup'));

  const second = designOf((await share([{ ...designs[0], name: 'Mug' }])).layout);
  const third = designOf((await share([{ ...designs[0], name: 'Pot' }])).layout);

  expect(second).not.toBe(id);
  expect(third).toBe(second);
  expect(expectOk(await loadDesign(second)).name).toBe('Pot');
  expect(await allDesigns()).toEqual(['My cup', 'Pot']);
});

it('keeps a changed copy beside a changed design', async () => {
  const id = designOf((await share(designs)).layout);
  expectOk(await updateDesignName(id, 'My cup'));
  const second = designOf((await share(designs)).layout);
  expectOk(await updateDesignName(second, 'My mug'));

  const third = designOf((await share(designs)).layout);
  await share(designs);

  expect(expectOk(await loadDesign(third)).name).toBe('Cup');
  expect(await allDesigns()).toEqual(['Cup', 'My cup', 'My mug']);
});

it('keeps a change that is still on its way to storage', async () => {
  const id = designOf((await share(designs)).layout);
  const change = updateDesignName(id, 'My cup');

  await share(designs);

  expectOk(await change);
  expect(expectOk(await loadDesign(id)).name).toBe('My cup');
});

it('writes nothing over a design that cannot be read now', async () => {
  const id = designOf((await share(designs)).layout);
  expectOk(await updateDesignName(id, 'My cup'));
  const get = vi.spyOn(IDBObjectStore.prototype, 'get').mockImplementationOnce(() => {
    throw new Error('no connection');
  });

  await share(designs);

  expect(get).toHaveBeenCalled();
  get.mockRestore();
  expect(await allDesigns()).toEqual(['My cup']);
});

it('updates the copy that is left after the changed design was deleted', async () => {
  const id = designOf((await share(designs)).layout);
  expectOk(await updateDesignName(id, 'My cup'));
  const copy = designOf((await share(designs)).layout);
  expectOk(await deleteDesign(id));

  expect(designOf((await share([{ ...designs[0], name: 'Mug' }])).layout)).toBe(copy);
  expect(await allDesigns()).toEqual(['Mug']);
});

it('gives the update to a design that only the app rewrote', async () => {
  const id = designOf((await share(designs)).layout);
  const db = await getDb();
  const migrated = { ...DEFAULT_BIN_PARAMS, wallThickness: 1.6 };
  await db.put(DESIGNS_STORE, { ...(await db.get(DESIGNS_STORE, id)), params: migrated });

  await share([{ ...designs[0], name: 'Mug' }]);

  expect(await allDesigns()).toEqual(['Mug']);
});
