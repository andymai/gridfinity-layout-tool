import { beforeEach, expect, it } from 'vitest';
import { clearAllData } from '@/core/storage/backends/indexedDB';
import { registerDesignStorePort } from '@/core/storage/designStorePort';
import { importLayoutLink } from '@/core/storage/layoutLinkImport';
import { restoreSharedDesigns } from '@/core/storage/ShareService';
import { designId } from '@/core/types';
import type { DesignId, Layout } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { encodeLayoutLink } from '@/shared/plan/layoutLink';
import { createTestBin, createTestLayout, expectOk } from '@/test/testUtils';
import {
  clearDesigns,
  listDesigns,
  loadDesign,
  saveDesign,
  updateDesignName,
} from '@/features/bin-designer/storage/DesignerStorage';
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
  ['layout link', async () => (await importLayoutLink(link)).layout],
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
