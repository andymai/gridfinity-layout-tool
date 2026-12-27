// @vitest-environment jsdom
import { reloadAfter, saveEdits } from '@/shared/pwa/saveBeforeReload';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const trackDesignCreatedMock = vi.fn();
vi.mock('@/shared/analytics/posthog', () => ({
  trackDesignCreated: () => {
    trackDesignCreatedMock();
  },
}));
vi.mock('@/shared/analytics/posthog/eventsErrors', () => ({ captureException: vi.fn() }));
vi.mock('@/shared/generation/meshRefs', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, storeHolderMeshes: vi.fn(actual.storeHolderMeshes as () => unknown) };
});
import { storeHolderMeshes } from '@/shared/generation/meshRefs';
import {
  saveDesign,
  loadDesign,
  listDesigns,
  deleteDesign,
  duplicateDesign,
  replaceDesignParams,
  updateDesignParams,
  closeDesignerDb,
  getActiveDesignId,
  setActiveDesignId,
  createNewDesign,
  initializeDesigner,
  updateDesignTags,
  clearDesignPublishedId,
  setDesignPublishedId,
  updateDesignThumbnail,
  updateDesignName,
  createVariant,
  updateVariantOverrides,
} from '@/features/bin-designer/storage/DesignerStorage';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { DEFAULT_EXPORT_FILE_NAME_CONFIG } from '../utils/fileNaming';
import { THUMBNAIL_VERSION } from '../types';
import type { BinParams, SavedDesign } from '../types';
import { getDb } from '@/features/bin-designer/storage/designerDb';
import { subscribe } from '@/features/bin-designer/sync/designerEvents';
import { loadRegistry } from '@/features/bin-designer/store/customBinRegistry';
import { useToastStore } from '@/core/store/toast';
import { _resetAppDataCleared, beginDataClear, endDataClear } from '@/core/storage/dataCleared';
import { expectOk, expectErr } from '@/test/testUtils';
import { breakDatabase, installIndexedDbFaults } from '@/test/indexedDbFaults';
import { designId } from '@/core/types';
import type { DesignId } from '@/core/types';
import type { StorageError, StorageCorruptedError } from '@/core/result';

function expectStorageCorrupted(error: StorageError): StorageCorruptedError {
  if (error.code !== 'STORAGE_CORRUPTED') {
    throw new Error(`expected STORAGE_CORRUPTED, got ${error.code}`);
  }
  return error;
}

function expectBinParams(design: SavedDesign): BinParams {
  expect(design.params).toBeDefined();
  if (!design.params) throw new Error('expected design.params to be defined');
  return design.params;
}

describe('DesignerStorage', () => {
  beforeEach(async () => {
    closeDesignerDb();
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase('gridfinity-designer-v1');
      req.onsuccess = () => resolve();
      req.onerror = () => reject(new Error(req.error?.message ?? 'Failed to delete database'));
    });
  });

  it.each([
    ['puts no design back during a data clear', true, []],
    ['stores a design that was saved during a clear that failed', false, ['Late']],
  ])('%s', async (_title, works, stored) => {
    beginDataClear(false);
    setTimeout(() => endDataClear(works), 20);
    const late = { name: 'Late', params: DEFAULT_BIN_PARAMS, thumbnail: null };
    const { id } = expectOk(await saveDesign({ ...late, exportFileNameConfig: null }));
    setActiveDesignId(id);
    _resetAppDataCleared();
    expect(expectOk(await listDesigns()).map((design) => design.name)).toEqual(stored);
    expect(getActiveDesignId()).toBe(works ? null : id);
    setActiveDesignId(null);
  });

  describe('saveDesign', () => {
    // A device whose clock runs fast can stamp a copy ahead of this clock. Sync
    // keeps the later stamp, so an edit here must still sort after it.
    it('stamps a save 1 ms after a stored copy that is ahead of this clock', async () => {
      const ahead = Date.now() + 5 * 60 * 60 * 1000;
      const pulled = expectOk(
        await saveDesign({
          name: 'Pulled',
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
          remoteModifiedAt: ahead,
        })
      );

      const edited = expectOk(await updateDesignName(pulled.id, 'Edited'));

      expect(edited.updatedAt).toBe(new Date(ahead + 1).toISOString());
    });

    it('should save a new design with generated ID', async () => {
      const result = await saveDesign({
        name: 'Test Bin',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      });

      const value = expectOk(result);
      expect(value.id).toMatch(/^design_/);
      expect(value.name).toBe('Test Bin');
      expect(value.params).toEqual(DEFAULT_BIN_PARAMS);
      expect(value.createdAt).toBeTruthy();
      expect(value.updatedAt).toBeTruthy();
    });

    it('should save with a provided ID', async () => {
      const result = await saveDesign({
        id: designId('custom-id-123'),
        name: 'Custom ID Bin',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      });

      const value = expectOk(result);
      expect(value.id).toBe('custom-id-123');
    });

    it('should update existing design preserving createdAt', async () => {
      const firstResult = await saveDesign({
        id: designId('update-test'),
        name: 'First',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      });

      const firstValue = expectOk(firstResult);
      const firstCreatedAt = firstValue.createdAt;

      // Small delay to ensure different timestamps
      await new Promise((r) => setTimeout(r, 10));

      const secondResult = await saveDesign({
        id: designId('update-test'),
        name: 'Updated',
        params: { ...DEFAULT_BIN_PARAMS, width: 4 },
        thumbnail: null,
        exportFileNameConfig: null,
      });

      const secondValue = expectOk(secondResult);
      expect(secondValue.name).toBe('Updated');
      expect(secondValue.createdAt).toBe(firstCreatedAt);
      expect(secondValue.updatedAt).not.toBe(firstCreatedAt);
    });

    it('lands saves to one design in the order they were made', async () => {
      const id = designId('save-order');
      let release = (): void => undefined;
      const storing = new Promise<void>((resolve) => {
        release = resolve;
      });
      vi.mocked(storeHolderMeshes).mockImplementationOnce(async (holder) => {
        await storing;
        return holder;
      });
      const save = (name: string) =>
        saveDesign({
          id,
          name,
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
        });

      const older = save('Older, still storing its mesh');
      const newer = save('Newer');
      await Promise.race([newer, new Promise((r) => setTimeout(r, 50))]);
      release();
      await Promise.all([older, newer]);

      expect(expectOk(await loadDesign(id)).name).toBe('Newer');
    });

    it.each([
      [
        'a rename',
        (id: DesignId) => updateDesignName(id, 'Renamed'),
        (design: SavedDesign) => expect(design.name).toBe('Renamed'),
      ],
      [
        'a tag change',
        (id: DesignId) => updateDesignTags(id, ['pens']),
        (design: SavedDesign) => expect(design.tags).toEqual(['pens']),
      ],
      [
        'a published id',
        (id: DesignId) => setDesignPublishedId(id, 'pub-1'),
        (design: SavedDesign) => expect(design.publishedId).toBe('pub-1'),
      ],
    ])(
      'applies %s to the save queued before it, not to the design as it was',
      async (_label, update, landed) => {
        const id = designId('update-order');
        const base = {
          id,
          name: 'Pens',
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
        };
        expectOk(await saveDesign(base));
        let release = (): void => undefined;
        const storing = new Promise<void>((resolve) => {
          release = resolve;
        });
        vi.mocked(storeHolderMeshes).mockImplementationOnce(async (holder) => {
          await storing;
          return holder;
        });

        const edit = updateDesignParams(id, { ...DEFAULT_BIN_PARAMS, width: 3 });
        const other = update(id);
        await new Promise((r) => setTimeout(r, 50));
        release();
        expectOk(await edit);
        expectOk(await other);

        const stored = expectOk(await loadDesign(id));
        expect(stored.params?.width).toBe(3);
        landed(stored);
      }
    );

    it('keeps an override edit made while the parent is saving', async () => {
      const parentId = designId('variant-parent');
      expectOk(
        await saveDesign({
          id: parentId,
          name: 'Parent',
          params: { ...DEFAULT_BIN_PARAMS, height: 6 },
          thumbnail: null,
          exportFileNameConfig: null,
        })
      );
      const variant = expectOk(
        await createVariant(parentId, 'Tall', { dimensions: { height: 9 } })
      );
      let release = (): void => undefined;
      const storing = new Promise<void>((resolve) => {
        release = resolve;
      });
      vi.mocked(storeHolderMeshes).mockImplementationOnce(async (holder) => {
        await storing;
        return holder;
      });

      const parentEdit = updateDesignParams(parentId, {
        ...DEFAULT_BIN_PARAMS,
        height: 6,
        width: 3,
      });
      const overrideEdit = updateVariantOverrides(variant.id, { dimensions: { height: 12 } });
      await new Promise((r) => setTimeout(r, 50));
      release();
      expectOk(await parentEdit);
      expectOk(await overrideEdit);

      const stored = expectOk(await loadDesign(variant.id));
      expect(stored.overrides).toEqual({ dimensions: { height: 12 } });
      expect(stored.params?.height).toBe(12);
      expect(stored.params?.width).toBe(3);
    });

    it('turns bad override data into an error and keeps the queue moving', async () => {
      const parentId = designId('bad-override-parent');
      const withBit: BinParams = {
        ...DEFAULT_BIN_PARAMS,
        cutouts: [
          {
            id: 'bit',
            shape: 'circle',
            x: 10,
            y: 10,
            width: 6.35,
            depth: 6.35,
            cutDepth: 10,
            rotation: 0,
            cornerRadius: 0,
            label: '',
            groupId: null,
          },
        ],
      };
      expectOk(
        await saveDesign({
          id: parentId,
          name: 'Parent',
          params: withBit,
          thumbnail: null,
          exportFileNameConfig: null,
        })
      );
      const variantId = designId('bad-override-variant');
      const cutouts = { bit: null };
      expectOk(
        await saveDesign({
          id: variantId,
          name: 'Broken',
          params: withBit,
          thumbnail: null,
          exportFileNameConfig: null,
          variantOf: parentId,
          overrides: { cutouts } as unknown as SavedDesign['overrides'],
        })
      );

      expectErr(
        await updateVariantOverrides(variantId, {
          cutouts,
        } as unknown as SavedDesign['overrides'] & object)
      );
      expectOk(await updateDesignName(variantId, 'Still saves'));

      expect(expectOk(await loadDesign(variantId)).name).toBe('Still saves');
    });

    it('does not hang an override edit on a design linked to itself', async () => {
      const id = designId('self-linked');
      expectOk(
        await saveDesign({
          id,
          name: 'Loop',
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
          variantOf: id,
          overrides: {},
        })
      );

      const outcome = await Promise.race([
        updateVariantOverrides(id, { dimensions: { height: 9 } }).then(() => 'done'),
        new Promise((r) => setTimeout(() => r('hung'), 1000)),
      ]);

      expect(outcome).toBe('done');
    });

    it('applies a thumbnail to the save queued before it, not to the design as it was', async () => {
      const id = designId('thumbnail-order');
      const base = {
        id,
        name: 'Pens',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      };
      expectOk(await saveDesign(base));
      let release = (): void => undefined;
      const storing = new Promise<void>((resolve) => {
        release = resolve;
      });
      vi.mocked(storeHolderMeshes).mockImplementationOnce(async (holder) => {
        await storing;
        return holder;
      });

      const edit = saveDesign({ ...base, params: { ...DEFAULT_BIN_PARAMS, width: 3 } });
      const thumbnail = updateDesignThumbnail(id, 'data:image/webp;base64,THUMB');
      await new Promise((r) => setTimeout(r, 50));
      release();
      await Promise.all([edit, thumbnail]);

      const stored = expectOk(await loadDesign(id));
      expect(stored.params?.width).toBe(3);
      expect(stored.thumbnail).toBe('data:image/webp;base64,THUMB');
    });
  });

  describe('loadDesign', () => {
    it('should load a saved design', async () => {
      await saveDesign({
        id: designId('load-test'),
        name: 'Load Test',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      });

      const result = await loadDesign(designId('load-test'));
      const value = expectOk(result);
      expect(value.name).toBe('Load Test');
      expect(value.params).toEqual(DEFAULT_BIN_PARAMS);
    });

    it('should migrate old designs without compartments field', async () => {
      // Simulate an old design saved before compartments feature
      const oldParams = { ...DEFAULT_BIN_PARAMS };
      // @ts-expect-error - Simulating old data without compartments
      delete oldParams.compartments;

      await saveDesign({
        id: designId('old-design'),
        name: 'Old Design',
        params: oldParams,
        thumbnail: null,
        exportFileNameConfig: null,
      });

      const result = await loadDesign(designId('old-design'));
      const value = expectOk(result);
      expect(value.name).toBe('Old Design');
      // Should have migrated compartments
      const params = expectBinParams(value);
      expect(params.compartments).toBeDefined();
      expect(params.compartments.cells).toBeDefined();
      expect(Array.isArray(params.compartments.cells)).toBe(true);
    });

    it('should return error for non-existent design', async () => {
      const result = await loadDesign(designId('nonexistent'));
      expectErr(result);
    });

    it('should return corruption error when params is null', async () => {
      // First save a valid design to ensure DB is initialized
      await saveDesign({
        id: designId('temp-design'),
        name: 'Temp',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      });

      // Injected through the module's own connection: pinning a schema version
      // here would break every time the designer database gains a store.
      const db = await getDb();
      await db.put('designs', {
        id: 'corrupted-null',
        name: 'Corrupted Design',
        params: null,
        thumbnail: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const result = await loadDesign(designId('corrupted-null'));
      const error = expectStorageCorrupted(expectErr(result));
      expect(error.code).toBe('STORAGE_CORRUPTED');
      expect(error.key).toBe('corrupted-null');
    });

    it('should return corruption error when params is a primitive', async () => {
      // First save a valid design to ensure DB is initialized
      await saveDesign({
        id: designId('temp-design-2'),
        name: 'Temp 2',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      });

      // Injected through the module's own connection: pinning a schema version
      // here would break every time the designer database gains a store.
      const db = await getDb();
      await db.put('designs', {
        id: 'corrupted-primitive',
        name: 'Corrupted Design',
        params: 'invalid-string' as unknown,
        thumbnail: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const result = await loadDesign(designId('corrupted-primitive'));
      const error = expectStorageCorrupted(expectErr(result));
      expect(error.code).toBe('STORAGE_CORRUPTED');
      expect(error.key).toBe('corrupted-primitive');
    });

    it('should return corruption error when params is an array', async () => {
      // First save a valid design to ensure DB is initialized
      await saveDesign({
        id: designId('temp-design-3'),
        name: 'Temp 3',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      });

      // Injected through the module's own connection: pinning a schema version
      // here would break every time the designer database gains a store.
      const db = await getDb();
      await db.put('designs', {
        id: 'corrupted-array',
        name: 'Corrupted Design',
        params: [] as unknown,
        thumbnail: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const result = await loadDesign(designId('corrupted-array'));
      const error = expectStorageCorrupted(expectErr(result));
      expect(error.code).toBe('STORAGE_CORRUPTED');
      expect(error.key).toBe('corrupted-array');
    });
  });

  describe('listDesigns', () => {
    it('should list all designs sorted by updatedAt', async () => {
      await saveDesign({
        id: designId('first'),
        name: 'First',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      });
      await new Promise((r) => setTimeout(r, 10));
      await saveDesign({
        id: designId('second'),
        name: 'Second',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      });

      const result = await listDesigns();
      const value = expectOk(result);
      expect(value.length).toBe(2);
      expect(value[0].name).toBe('Second'); // most recent first
      expect(value[1].name).toBe('First');
    });

    it('should migrate old designs without compartments field', async () => {
      const oldParams = { ...DEFAULT_BIN_PARAMS };
      // @ts-expect-error - Simulating old data without compartments
      delete oldParams.compartments;

      await saveDesign({
        id: designId('old-list-test'),
        name: 'Old Design in List',
        params: oldParams,
        thumbnail: null,
        exportFileNameConfig: null,
      });

      const result = await listDesigns();
      const value = expectOk(result);
      expect(value.length).toBe(1);
      const params = expectBinParams(value[0]);
      expect(params.compartments).toBeDefined();
      expect(params.compartments.cells).toBeDefined();
    });

    it('should return empty list when no designs exist', async () => {
      const result = await listDesigns();
      const value = expectOk(result);
      expect(value).toEqual([]);
    });

    it('should filter out corrupted designs with null params', async () => {
      // Save one valid design
      await saveDesign({
        id: designId('valid-design'),
        name: 'Valid Design',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      });

      // Injected through the module's own connection: pinning a schema version
      // here would break every time the designer database gains a store.
      const db = await getDb();
      await db.put('designs', {
        id: 'corrupted-list',
        name: 'Corrupted Design',
        params: null,
        thumbnail: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const result = await listDesigns();
      const value = expectOk(result);
      // Should only return the valid design, filtering out the corrupted one
      expect(value.length).toBe(1);
      expect(value[0].id).toBe('valid-design');
    });

    it('should filter out corrupted designs with primitive params', async () => {
      // Save one valid design
      await saveDesign({
        id: designId('valid-design-2'),
        name: 'Valid Design 2',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      });

      // Injected through the module's own connection: pinning a schema version
      // here would break every time the designer database gains a store.
      const db = await getDb();
      await db.put('designs', {
        id: 'corrupted-string',
        name: 'Corrupted String',
        params: 'invalid' as unknown,
        thumbnail: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const result = await listDesigns();
      const value = expectOk(result);
      expect(value.length).toBe(1);
      expect(value[0].id).toBe('valid-design-2');
    });

    it('should handle mix of valid and corrupted designs', async () => {
      // Save valid designs
      await saveDesign({
        id: designId('valid-1'),
        name: 'Valid 1',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      });
      await saveDesign({
        id: designId('valid-2'),
        name: 'Valid 2',
        params: { ...DEFAULT_BIN_PARAMS, width: 3 },
        thumbnail: null,
        exportFileNameConfig: null,
      });

      // Injected through the module's own connection: pinning a schema version
      // here would break every time the designer database gains a store.
      const db = await getDb();
      await db.put('designs', {
        id: 'corrupted-1',
        name: 'Corrupted 1',
        params: null,
        thumbnail: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      await db.put('designs', {
        id: 'corrupted-2',
        name: 'Corrupted 2',
        params: 123 as unknown,
        thumbnail: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });

      const result = await listDesigns();
      const value = expectOk(result);
      // Should return only the 2 valid designs
      expect(value.length).toBe(2);
      expect(value.map((d) => d.id).sort()).toEqual(['valid-1', 'valid-2']);
    });
  });

  describe('deleteDesign', () => {
    it('lets the app reload past an edit of it that failed to save', async () => {
      await saveDesign({
        id: designId('delete-test'),
        name: 'Delete Me',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      });
      for (const item of ['design:delete-test', 'design-name:delete-test'])
        reloadAfter(item, Promise.resolve(false));
      expect(await saveEdits()).toBe(false);

      expectOk(await deleteDesign(designId('delete-test')));
      expect(await saveEdits()).toBe(true);
    });

    it('should delete an existing design', async () => {
      await saveDesign({
        id: designId('delete-test'),
        name: 'Delete Me',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      });

      const deleteResult = await deleteDesign(designId('delete-test'));
      expectOk(deleteResult);

      const loadResult = await loadDesign(designId('delete-test'));
      expectErr(loadResult);
    });

    it('should return error for non-existent design', async () => {
      const result = await deleteDesign(designId('nonexistent'));
      expectErr(result);
    });
  });

  describe('duplicateDesign', () => {
    it('should duplicate a design with new ID and name', async () => {
      await saveDesign({
        id: designId('original-design'),
        name: 'My Bin',
        params: { ...DEFAULT_BIN_PARAMS, width: 3 },
        thumbnail: 'data:image/test',
        exportFileNameConfig: null,
      });

      const result = await duplicateDesign(designId('original-design'));

      const value = expectOk(result);
      expect(value.id).not.toBe('original-design');
      expect(value.id).toMatch(/^design_/);
      expect(value.name).toBe('Copy of My Bin');
      expect(expectBinParams(value).width).toBe(3);
      expect(value.thumbnail).toBe('data:image/test');
    });

    it('should return error for non-existent design', async () => {
      const result = await duplicateDesign(designId('nonexistent'));
      expectErr(result);
    });

    it("puts the copy in the layout planner's registry", async () => {
      await saveDesign({
        id: designId('original-design'),
        name: 'My Bin',
        params: { ...DEFAULT_BIN_PARAMS, width: 3 },
        thumbnail: null,
        exportFileNameConfig: null,
      });
      const copy = expectOk(await duplicateDesign(designId('original-design')));
      expect(loadRegistry().find((ref) => ref.id === copy.id)).toMatchObject({
        name: 'Copy of My Bin',
        width: 3,
      });
    });

    it('keeps the copy and shows an error when the registry cannot save it', async () => {
      await saveDesign({
        id: designId('original-design'),
        name: 'My Bin',
        params: { ...DEFAULT_BIN_PARAMS, width: 3 },
        thumbnail: null,
        exportFileNameConfig: null,
      });
      const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
        throw new DOMException('full', 'QuotaExceededError');
      });
      const copy = expectOk(await duplicateDesign(designId('original-design')));
      setItem.mockRestore();
      expect(copy.name).toBe('Copy of My Bin');
      expect(loadRegistry().some((ref) => ref.id === copy.id)).toBe(false);
      expect(useToastStore.getState().toasts).toEqual([expect.objectContaining({ type: 'error' })]);
    });
  });

  describe('updateDesignParams', () => {
    it('should update params of existing design', async () => {
      await saveDesign({
        id: designId('params-test'),
        name: 'Params Test',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      });

      const newParams: BinParams = { ...DEFAULT_BIN_PARAMS, width: 4, height: 6 };
      const result = await updateDesignParams(designId('params-test'), newParams);

      const value = expectOk(result);
      expect(expectBinParams(value).width).toBe(4);
      expect(expectBinParams(value).height).toBe(6);
      expect(value.name).toBe('Params Test'); // name preserved
    });

    it('should return error for non-existent design', async () => {
      const result = await updateDesignParams(designId('nonexistent'), DEFAULT_BIN_PARAMS);
      expectErr(result);
    });

    it('keeps the thumbnail but marks it outdated when the params change without a new one', async () => {
      await saveDesign({
        id: designId('thumb-test'),
        name: 'Thumb Test',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: 'data:image/png;base64,old',
        exportFileNameConfig: null,
      });

      const value = expectOk(
        await updateDesignParams(designId('thumb-test'), { ...DEFAULT_BIN_PARAMS, width: 4 })
      );

      expect(value.thumbnail).toBe('data:image/png;base64,old');
      expect(value.thumbnailVersion).toBeUndefined();
    });

    it('keeps an outdated thumbnail outdated through a later rename', async () => {
      await saveDesign({
        id: designId('thumb-test'),
        name: 'Thumb Test',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: 'data:image/png;base64,old',
        exportFileNameConfig: null,
      });
      await updateDesignParams(designId('thumb-test'), { ...DEFAULT_BIN_PARAMS, width: 4 });

      const value = expectOk(await updateDesignName(designId('thumb-test'), 'Renamed'));

      expect(value.thumbnailVersion).toBeUndefined();
    });

    it('marks a regenerated thumbnail current even when its bytes match the old one', async () => {
      await saveDesign({
        id: designId('thumb-test'),
        name: 'Thumb Test',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: 'data:image/png;base64,same',
        exportFileNameConfig: null,
      });
      await updateDesignParams(designId('thumb-test'), { ...DEFAULT_BIN_PARAMS, width: 4 });

      const value = expectOk(
        await updateDesignThumbnail(designId('thumb-test'), 'data:image/png;base64,same')
      );

      expect(value.thumbnailVersion).toBe(THUMBNAIL_VERSION);
    });

    it('takes a thumbnail drawn from the params it holds', async () => {
      const { id } = expectOk(await createNewDesign('Thumb Test'));
      const { params } = expectOk(await loadDesign(id));

      expectOk(await updateDesignThumbnail(id, 'data:image/png;base64,new', params));

      expect(expectOk(await loadDesign(id))).toMatchObject({
        thumbnail: 'data:image/png;base64,new',
        thumbnailVersion: THUMBNAIL_VERSION,
      });
    });

    it('refuses a thumbnail drawn from params that a save queued before it replaced', async () => {
      const { id, params } = expectOk(await createNewDesign('Thumb Test'));

      const edit = updateDesignParams(id, { ...DEFAULT_BIN_PARAMS, width: 4 });
      const drawing = updateDesignThumbnail(id, 'data:image/png;base64,old', params);
      expectOk(await edit);

      expect(expectOk(await drawing)).toMatchObject({ thumbnail: null, params: { width: 4 } });
      const stored = expectOk(await loadDesign(id));
      expect(stored.thumbnail).toBeNull();
      expect(stored.thumbnailVersion).toBeUndefined();
    });

    it.each([
      ['a new picture', (id: DesignId) => updateDesignThumbnail(id, 'data:image/png;base64,new')],
      [
        'another export name',
        (id: DesignId) =>
          updateDesignParams(id, DEFAULT_BIN_PARAMS, undefined, {
            ...DEFAULT_EXPORT_FILE_NAME_CONFIG,
            format: '3mf' as const,
          }),
      ],
      ['its own name', (id: DesignId) => updateDesignName(id, 'Thumb Test')],
    ])('takes %s as no edit: it keeps the time and announces nothing', async (_label, write) => {
      const { id, updatedAt } = expectOk(await createNewDesign('Thumb Test'));
      await new Promise((r) => setTimeout(r, 5));
      const announced = vi.fn();
      const stop = subscribe(announced);

      expectOk(await write(id));
      stop();

      expect(expectOk(await loadDesign(id)).updatedAt).toBe(updatedAt);
      expect(announced).not.toHaveBeenCalled();
    });

    it('stores an export name that is saved with unchanged params', async () => {
      const { id } = expectOk(await createNewDesign('Named'));
      const config = { ...DEFAULT_EXPORT_FILE_NAME_CONFIG, format: '3mf' as const };

      expectOk(await updateDesignParams(id, DEFAULT_BIN_PARAMS, 'data:image/png;base64,n', config));

      expect(expectOk(await loadDesign(id))).toMatchObject({
        exportFileNameConfig: config,
        thumbnail: 'data:image/png;base64,n',
        thumbnailVersion: THUMBNAIL_VERSION,
      });
    });

    // A step is one turn of the event loop. Another tab has its own queue, so
    // its save can land at any stage of this write.
    it.each([0, 1, 2, 3, 4])(
      'leaves a save of another tab that lands %i steps into a regenerated thumbnail',
      async (steps) => {
        const before = expectOk(await createNewDesign('Old'));
        const db = await getDb();

        const drawing = updateDesignThumbnail(before.id, 'data:image/png;base64,new');
        for (let step = 0; step < steps; step++) await new Promise((done) => setImmediate(done));
        await db.put('designs', { ...before, name: 'New', updatedAt: '2099-01-01' });
        expectOk(await drawing);

        expect(expectOk(await loadDesign(before.id))).toMatchObject({
          name: 'New',
          updatedAt: '2099-01-01',
        });
      }
    );

    it('puts a new name on a save of another tab that lands while it is written', async () => {
      const before = expectOk(await createNewDesign('Old'));
      const params = { ...DEFAULT_BIN_PARAMS, width: 4 };
      const db = await getDb();

      const renaming = updateDesignName(before.id, 'New');
      // Turns of the microtask queue: the design is being read, not yet written.
      for (let turn = 0; turn < 10; turn++) await Promise.resolve();
      await db.put('designs', { ...before, params, updatedAt: '2099-01-01T00:00:00.000Z' });
      expectOk(await renaming);

      expect(expectOk(await loadDesign(before.id))).toMatchObject({
        name: 'New',
        params: { width: 4 },
      });
    });

    it('checks again when another tab saves during a write that changes nothing', async () => {
      const before = expectOk(await createNewDesign('Old'));
      const params = { ...DEFAULT_BIN_PARAMS, width: 4 };
      const db = await getDb();

      const writing = replaceDesignParams(before.id, DEFAULT_BIN_PARAMS, DEFAULT_BIN_PARAMS);
      // Turns of the microtask queue: the design is being read, not yet written.
      for (let turn = 0; turn < 10; turn++) await Promise.resolve();
      await db.put('designs', { ...before, params, updatedAt: '2099-01-01T00:00:00.000Z' });

      expect(expectOk(await writing)).toBeNull();
      expect(expectOk(await loadDesign(before.id)).params?.width).toBe(4);
    });

    it('brings back no design that another tab deletes while a change is written', async () => {
      const before = expectOk(await createNewDesign('Old'));
      const db = await getDb();
      const renaming = updateDesignName(before.id, 'New');
      for (let turn = 0; turn < 10; turn++) await Promise.resolve();
      await db.delete('designs', before.id);
      expect(expectErr(await renaming).code).toBe('STORAGE_NOT_FOUND');
      expect(expectErr(await loadDesign(before.id)).code).toBe('STORAGE_NOT_FOUND');
    });

    it('leaves an export name that another tab saves while a thumbnail is written', async () => {
      const before = expectOk(await createNewDesign('Bin'));
      const exportFileNameConfig = { ...DEFAULT_EXPORT_FILE_NAME_CONFIG, format: '3mf' as const };
      const db = await getDb();

      const drawing = updateDesignThumbnail(before.id, 'data:image/png;base64,new');
      // Turns of the microtask queue: the design is being read, not yet written.
      for (let turn = 0; turn < 10; turn++) await Promise.resolve();
      await db.put('designs', { ...before, exportFileNameConfig });
      expectOk(await drawing);

      expect(expectOk(await loadDesign(before.id))).toMatchObject({
        exportFileNameConfig,
        thumbnail: 'data:image/png;base64,new',
      });
    });

    it('writes no picture of params that another tab replaces while it is written', async () => {
      const before = expectOk(await createNewDesign('Bin'));
      const params = { ...DEFAULT_BIN_PARAMS, width: 4 };
      const db = await getDb();

      const drawing = updateDesignThumbnail(before.id, 'data:image/png;base64,old', before.params);
      // Turns of the microtask queue: the design is being read, not yet written.
      for (let turn = 0; turn < 10; turn++) await Promise.resolve();
      await db.put('designs', { ...before, params, updatedAt: '2099-01-01' });

      const drawn = expectOk(await drawing);
      expect(drawn).toMatchObject({ params: { width: 4 }, thumbnail: null });
      expect(drawn.thumbnailVersion).toBeUndefined();
    });

    it('takes a picture with no params of its own for the design as it was first read', async () => {
      const before = expectOk(await createNewDesign('Bin'));
      const db = await getDb();

      const drawing = updateDesignThumbnail(before.id, 'data:image/png;base64,old');
      // Turns of the microtask queue: the design is being read, not yet written.
      for (let turn = 0; turn < 10; turn++) await Promise.resolve();
      const params = { ...DEFAULT_BIN_PARAMS, width: 4 };
      await db.put('designs', { ...before, params, updatedAt: '2099-01-01' });

      expect(expectOk(await drawing)).toMatchObject({ params: { width: 4 }, thumbnail: null });
    });

    it('stamps a thumbnail passed with the params as current', async () => {
      await saveDesign({
        id: designId('thumb-test'),
        name: 'Thumb Test',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      });

      const value = expectOk(
        await updateDesignParams(
          designId('thumb-test'),
          { ...DEFAULT_BIN_PARAMS, width: 4 },
          'data:image/png;base64,new'
        )
      );

      expect(value.thumbnailVersion).toBe(THUMBNAIL_VERSION);
    });
  });

  describe('the size in a name', () => {
    const at = async (name: string, width: number): Promise<string> => {
      const id = designId('size-name');
      const params = { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, height: 3 };
      await saveDesign({ id, name, params, thumbnail: null, exportFileNameConfig: null });
      const { renamedFrom } = expectOk(await updateDesignParams(id, { ...params, width }));
      const stored = expectOk(await loadDesign(id));
      expect(renamedFrom).toBe(stored.name === name ? undefined : name);
      expect(stored).not.toHaveProperty('renamedFrom');
      return stored.name;
    };

    it('follows a resize when the name states the old size', async () => {
      expect(await at('2×2×3 Bin', 4)).toBe('4×2×3 Bin');
    });

    it('leaves a name that the user typed', async () => {
      expect(await at('Screws', 4)).toBe('Screws');
    });
  });

  describe('activeDesignId', () => {
    const ACTIVE_DESIGN_KEY = 'gridfinity-designer-active-v1';

    afterEach(() => {
      localStorage.removeItem(ACTIVE_DESIGN_KEY);
    });

    it('should return null when no active design is set', () => {
      expect(getActiveDesignId()).toBeNull();
    });

    it('should set and get active design ID', () => {
      setActiveDesignId(designId('test-design-123'));
      expect(getActiveDesignId()).toBe('test-design-123');
    });

    it('should clear active design ID when set to null', () => {
      setActiveDesignId(designId('test-design-123'));
      setActiveDesignId(null);
      expect(getActiveDesignId()).toBeNull();
    });
  });

  describe('createNewDesign', () => {
    it('should create a new design with default params', async () => {
      const result = await createNewDesign();

      const value = expectOk(result);
      expect(value.id).toMatch(/^design_/);
      expect(value.name).toBe('Untitled Bin');
      expect(value.params).toEqual(DEFAULT_BIN_PARAMS);
    });

    it('should create a new design with custom name', async () => {
      const result = await createNewDesign('My Custom Bin');

      const value = expectOk(result);
      expect(value.name).toBe('My Custom Bin');
    });
  });

  describe('initializeDesigner', () => {
    const ACTIVE_DESIGN_KEY = 'gridfinity-designer-active-v1';

    afterEach(() => {
      localStorage.removeItem(ACTIVE_DESIGN_KEY);
    });

    it('should create a new design when no active design exists', async () => {
      const result = await initializeDesigner();

      const value = expectOk(result);
      expect(value.name).toBe('Untitled Bin');
      expect(value.params).toEqual(DEFAULT_BIN_PARAMS);
    });

    it('should load existing active design', async () => {
      // Create a design first
      const createResult = await saveDesign({
        id: designId('existing-design'),
        name: 'Existing Design',
        params: { ...DEFAULT_BIN_PARAMS, width: 5 },
        thumbnail: null,
        exportFileNameConfig: null,
      });
      expectOk(createResult);

      setActiveDesignId(designId('existing-design'));

      // Initialize should load it
      const result = await initializeDesigner();

      const value = expectOk(result);
      expect(value.id).toBe('existing-design');
      expect(value.name).toBe('Existing Design');
      expect(expectBinParams(value).width).toBe(5);
    });

    it('should create new design if active design was deleted', async () => {
      // Set a non-existent design as active
      setActiveDesignId(designId('deleted-design'));

      const result = await initializeDesigner();

      const value = expectOk(result);
      // Should create a new design, not the deleted one
      expect(value.id).not.toBe('deleted-design');
      expect(value.name).toBe('Untitled Bin');

      // Should have cleared the stale reference
      expect(getActiveDesignId()).not.toBe('deleted-design');
    });

    it('keeps the remembered design when storage fails, and opens it once storage works', async () => {
      expectOk(
        await saveDesign({
          id: designId('kept-design'),
          name: 'Kept',
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
        })
      );
      setActiveDesignId(designId('kept-design'));
      const uninstallFaults = installIndexedDbFaults();
      try {
        breakDatabase('gridfinity-designer-v1');

        const failed = expectErr(await initializeDesigner());

        expect(failed.code).toBe('STORAGE_UNAVAILABLE');
        expect(getActiveDesignId()).toBe('kept-design');
      } finally {
        uninstallFaults();
      }

      expect(expectOk(await initializeDesigner()).id).toBe('kept-design');
      expect(expectOk(await listDesigns()).map((d) => d.id)).toEqual(['kept-design']);
    });

    it('starts a new design when the remembered design is corrupted, since no retry can open it', async () => {
      const db = await getDb();
      await db.put('designs', {
        id: 'corrupted-active',
        name: 'Corrupted Design',
        params: null,
        thumbnail: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      setActiveDesignId(designId('corrupted-active'));

      const value = expectOk(await initializeDesigner());

      expect(value.id).not.toBe('corrupted-active');
      expect(getActiveDesignId()).toBe(value.id);
    });
  });

  describe('tags', () => {
    it('persists and reloads tags', async () => {
      const saved = expectOk(
        await saveDesign({
          name: 'Tagged',
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
          tags: ['kitchen', 'screws'],
        })
      );
      const loaded = expectOk(await loadDesign(saved.id));
      expect(loaded.tags).toEqual(['kitchen', 'screws']);
    });

    it('normalizes tags on save (trim, dedupe, drop empty)', async () => {
      const saved = expectOk(
        await saveDesign({
          name: 'Messy',
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
          tags: [' Kitchen ', 'kitchen', '', '  '],
        })
      );
      expect(saved.tags).toEqual(['Kitchen']);
    });

    it('omits the tags field entirely when there are no tags', async () => {
      const saved = expectOk(
        await saveDesign({
          name: 'Untagged',
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
        })
      );
      expect(saved.tags).toBeUndefined();
    });

    it('preserves existing tags when an update omits them', async () => {
      const saved = expectOk(
        await saveDesign({
          name: 'Keep',
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
          tags: ['keep-me'],
        })
      );
      const renamed = expectOk(
        await saveDesign({
          id: saved.id,
          name: 'Renamed',
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
        })
      );
      expect(renamed.tags).toEqual(['keep-me']);
    });

    it('updateDesignTags replaces the tag set and can clear it', async () => {
      const saved = expectOk(
        await saveDesign({
          name: 'Edit',
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
          tags: ['old'],
        })
      );
      const tagged = expectOk(await updateDesignTags(saved.id, ['new', 'fresh']));
      expect(tagged.tags).toEqual(['new', 'fresh']);
      const cleared = expectOk(await updateDesignTags(saved.id, []));
      expect(cleared.tags).toBeUndefined();
    });

    it('carries tags through duplicate', async () => {
      const saved = expectOk(
        await saveDesign({
          name: 'Original',
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
          tags: ['kitchen'],
        })
      );
      const dup = expectOk(await duplicateDesign(saved.id));
      expect(dup.tags).toEqual(['kitchen']);
    });
  });

  describe('publishedId + lineage', () => {
    const LINEAGE = {
      parentId: 'AbCdEf123456',
      rootId: 'ZyXwVu654321',
      parentName: 'Parent Bin',
      parentAuthorName: 'Ann Author',
      rootAuthorName: 'Root Author',
    };

    async function savePublished(): Promise<SavedDesign> {
      return expectOk(
        await saveDesign({
          name: 'Published',
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
          publishedId: 'PubLish12345',
          lineage: LINEAGE,
        })
      );
    }

    it('saveDesign persists both fields and they round-trip through loadDesign', async () => {
      const saved = await savePublished();
      expect(saved.publishedId).toBe('PubLish12345');
      expect(saved.lineage).toEqual(LINEAGE);
      const loaded = expectOk(await loadDesign(saved.id));
      expect(loaded.publishedId).toBe('PubLish12345');
      expect(loaded.lineage).toEqual(LINEAGE);
    });

    it('an update that omits both fields keeps the stored values', async () => {
      const saved = await savePublished();
      const updated = expectOk(
        await saveDesign({
          id: saved.id,
          name: 'Renamed',
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
        })
      );
      expect(updated.publishedId).toBe('PubLish12345');
      expect(updated.lineage).toEqual(LINEAGE);
    });

    it('an explicit null clears the stored value', async () => {
      const saved = await savePublished();
      const updated = expectOk(
        await saveDesign({
          id: saved.id,
          name: saved.name,
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
          publishedId: null,
        })
      );
      expect(updated.publishedId).toBe(null);
      expect(updated.lineage).toEqual(LINEAGE);
    });

    it('duplicateDesign drops publishedId and carries lineage', async () => {
      const saved = await savePublished();
      const dup = expectOk(await duplicateDesign(saved.id));
      expect(dup.publishedId).toBeUndefined();
      expect(dup.lineage).toEqual(LINEAGE);
      const original = expectOk(await loadDesign(saved.id));
      expect(original.publishedId).toBe('PubLish12345');
    });

    it('setDesignPublishedId records the id and keeps lineage', async () => {
      const saved = await savePublished();
      const updated = expectOk(await setDesignPublishedId(saved.id, 'NewPublish99'));
      expect(updated.publishedId).toBe('NewPublish99');
      expect(updated.lineage).toEqual(LINEAGE);
      const loaded = expectOk(await loadDesign(saved.id));
      expect(loaded.publishedId).toBe('NewPublish99');
    });

    it('setDesignPublishedId works for a never-published design', async () => {
      const saved = expectOk(
        await saveDesign({
          name: 'Local Only',
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
        })
      );
      const updated = expectOk(await setDesignPublishedId(saved.id, 'FirstPub1234'));
      expect(updated.publishedId).toBe('FirstPub1234');
    });

    it('clearDesignPublishedId persists null and keeps lineage', async () => {
      const saved = await savePublished();
      const cleared = expectOk(await clearDesignPublishedId(saved.id));
      expect(cleared.publishedId).toBe(null);
      expect(cleared.lineage).toEqual(LINEAGE);
      const loaded = expectOk(await loadDesign(saved.id));
      expect(loaded.publishedId).toBe(null);
    });

    it('clearDesignPublishedId is a no-op for a never-published design', async () => {
      const saved = expectOk(
        await saveDesign({
          name: 'Local Only',
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
        })
      );
      const before = saved.updatedAt;
      const result = expectOk(await clearDesignPublishedId(saved.id));
      expect(result.publishedId).toBeUndefined();
      expect(result.updatedAt).toBe(before);
    });
  });
});

describe('design-created counting', () => {
  // Same reset the main suite runs: without it a leftover record from an
  // earlier test makes a supplied id look like an update, and these
  // assertions turn on exactly that distinction.
  beforeEach(async () => {
    trackDesignCreatedMock.mockReset();
    closeDesignerDb();
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.deleteDatabase('gridfinity-designer-v1');
      req.onsuccess = () => resolve();
      req.onerror = () => reject(new Error(req.error?.message ?? 'Failed to delete database'));
    });
  });

  it('counts a design with no id', async () => {
    expectOk(
      await saveDesign({
        name: 'a',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      })
    );

    expect(trackDesignCreatedMock).toHaveBeenCalledTimes(1);
  });

  // Autosave re-enters saveDesign on every parameter change. Counting those
  // would turn "designs made" into "edits made", which is the measure the
  // milestone ladder was moved off in the first place.
  it('does not count re-saves of the same design', async () => {
    const created = expectOk(
      await saveDesign({
        name: 'a',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      })
    );
    trackDesignCreatedMock.mockReset();

    for (let i = 0; i < 5; i++) {
      expectOk(
        await saveDesign({
          id: created.id,
          name: `a${i}`,
          params: DEFAULT_BIN_PARAMS,
          thumbnail: null,
          exportFileNameConfig: null,
        })
      );
    }

    expect(trackDesignCreatedMock).not.toHaveBeenCalled();
  });

  // An id can be supplied for a design that was never stored (import, restore),
  // so "has an id" is a different question from "already exists".
  it('counts a supplied id that has no stored record', async () => {
    expectOk(
      await saveDesign({
        id: designId('design_imported_1'),
        name: 'imported',
        params: DEFAULT_BIN_PARAMS,
        thumbnail: null,
        exportFileNameConfig: null,
      })
    );

    expect(trackDesignCreatedMock).toHaveBeenCalledTimes(1);
  });

  it('does not count a rejected write', async () => {
    expectErr(await saveDesign({ name: 'bad', thumbnail: null } as never));

    expect(trackDesignCreatedMock).not.toHaveBeenCalled();
  });
});
