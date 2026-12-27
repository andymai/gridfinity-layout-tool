// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest';

vi.mock('@/shared/analytics/posthog', () => ({ trackDesignCreated: () => {} }));

import { designId } from '@/core/types';
import { migrateParams } from '@/features/bin-designer/constants/paramMigration';
import { expectOk } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { loadRegistry } from '../store/customBinRegistry';
import type { BinParams, SavedDesign } from '../types';
import { createVariant, loadDesign, saveDesign, updateDesignParams } from './DesignerStorage';
import { closeDesignerDb, DESIGNS_STORE, getDb } from './designerDb';

const PARENT = designId('design_variant_parent');
const NONE = { left: 0, right: 0, front: 0, back: 0 };

/** A 3u bin whose right wall leans outward. */
const leaning = (deg: number): BinParams =>
  migrateParams({
    ...DEFAULT_BIN_PARAMS,
    height: 3,
    overhang: {
      ...NONE,
      enabled: true,
      taper: { ...NONE, profile: 'draft', bandHeight: 0, angleDeg: { ...NONE, right: deg } },
    },
  });

beforeEach(async () => {
  closeDesignerDb();
  localStorage.clear();
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase('gridfinity-designer-v1');
    req.onsuccess = () => resolve();
    req.onerror = () => reject(new Error(req.error?.message ?? 'delete failed'));
  });
});

it('stores and registers a variant with the overhang that it prints', async () => {
  expectOk(
    await saveDesign({
      id: PARENT,
      name: 'Leaning Bin',
      params: leaning(8),
      thumbnail: null,
      exportFileNameConfig: null,
    })
  );
  const variant = expectOk(await createVariant(PARENT, 'Tall', { dimensions: { height: 9 } }));
  expect(variant.params?.overhang?.right).toBe(8.19);

  expectOk(await updateDesignParams(PARENT, leaning(5)));

  const stored = (await (await getDb()).get(DESIGNS_STORE, variant.id)) as SavedDesign;
  const registered = loadRegistry().find((ref) => ref.id === variant.id);
  const loaded = expectOk(await loadDesign(variant.id));
  expect({
    stored: stored.params?.overhang?.right,
    registered: registered?.overhangMm?.right,
    loaded: loaded.params?.overhang?.right,
  }).toEqual({ stored: 5.1, registered: 5.1, loaded: 5.1 });
});
