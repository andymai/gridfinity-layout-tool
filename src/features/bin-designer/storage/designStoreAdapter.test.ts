import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/analytics/posthog', () => ({ trackDesignCreated: vi.fn() }));

import { isErr, unwrap } from '@/core/result';
import { collectLinkedDesigns } from '@/core/storage';
import { registerDesignStorePort } from '@/core/storage/designStorePort';
import { designId } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import type { MeshAsset } from '@/shared/generation/meshAsset';
import { createDefaultEnvelope } from '@/shared/items/defaultEnvelope';
import type { ImportedMeshStructure } from '@/shared/types/item';
import { __resetMeshStoreForTests } from '@/shared/generation/meshStore';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { BinParams, Cutout, SavedDesign } from '@/features/bin-designer/types';
import { loadRegistry } from '../store/customBinRegistry';
import { closeDesignerDb, saveDesign } from './DesignerStorage';
import { DESIGNS_STORE, getDb } from './designerDb';
import { designStoreAdapter } from './designStoreAdapter';
import { createDesignVersion } from './DesignVersionService';

function deleteDb(name: string): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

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

const asset: MeshAsset = {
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

beforeEach(async () => {
  localStorage.clear();
  closeDesignerDb();
  __resetMeshStoreForTests();
  await deleteDb('gridfinity-designer-v1');
  await deleteDb('gridfinity-mesh-files');
});

describe('designStoreAdapter.loadDesign', () => {
  it('hands layout exports and shares the meshes inline', async () => {
    const saved = unwrap(
      await saveDesign({
        name: 'd',
        params: { ...DEFAULT_BIN_PARAMS, cutouts: [cutout], meshAssets: { m1: asset } },
        thumbnail: null,
        exportFileNameConfig: null,
      })
    );

    const loaded = unwrap(await designStoreAdapter.loadDesign(saved.id));

    expect((loaded.params as SavedDesign['params'])?.meshAssets).toEqual({ m1: asset });
  });

  it('lowers a side over the limit of the designer only for a recipient', async () => {
    const overhang = { left: 60, right: 10, front: 0, back: 0 };
    const { id } = unwrap(
      await saveDesign({
        name: 'd',
        params: { ...DEFAULT_BIN_PARAMS, overhang },
        thumbnail: null,
        exportFileNameConfig: null,
      })
    );
    registerDesignStorePort(designStoreAdapter);
    const layout = createTestLayout({ bins: [createTestBin({ linkedDesignId: id })] });

    const own = unwrap(await designStoreAdapter.loadDesign(id));
    const [sent] = unwrap(await collectLinkedDesigns(layout));

    expect((own.params as BinParams).overhang).toEqual(overhang);
    expect(sent).toMatchObject({ params: { overhang: { ...overhang, left: 42 } } });
  });

  it('fails a design whose mesh file is missing rather than export it without the mesh', async () => {
    const id = designId('design_missing');
    const design: SavedDesign = {
      id,
      name: 'd',
      params: {
        ...DEFAULT_BIN_PARAMS,
        cutouts: [cutout],
        meshAssets: {
          m1: {
            name: 'gone',
            hash: '8'.repeat(64),
            triangleCount: 1,
            sizeMm: asset.sizeMm,
            bytes: 1,
          },
        },
      },
      thumbnail: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      exportFileNameConfig: null,
    };
    await (await getDb()).put(DESIGNS_STORE, design);

    expect(isErr(await designStoreAdapter.loadDesign(id))).toBe(true);
  });

  it('keeps refs, reading no file, for a payload whose files travel apart', async () => {
    const id = designId('design_refs');
    const ref = {
      name: 'gone',
      hash: '8'.repeat(64),
      triangleCount: 1,
      sizeMm: asset.sizeMm,
      bytes: 1,
    };
    const design: SavedDesign = {
      id,
      name: 'd',
      params: { ...DEFAULT_BIN_PARAMS, cutouts: [cutout], meshAssets: { m1: ref } },
      thumbnail: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      exportFileNameConfig: null,
    };
    await (await getDb()).put(DESIGNS_STORE, design);

    const loaded = unwrap(await designStoreAdapter.loadDesign(id, { meshRefs: true }));

    expect((loaded.params as SavedDesign['params'])?.meshAssets).toEqual({ m1: ref });
  });
});

describe('designStoreAdapter.saveDesign', () => {
  const input = { name: 'Pens', thumbnail: null, exportFileNameConfig: null };

  // The layout reserves a slanted design's end support from these facts.
  it('registers the design it stores with everything the layout reads', async () => {
    const slant = { angleDeg: 45, side: 'back' as const, endSupport: true };
    const params = {
      ...DEFAULT_BIN_PARAMS,
      base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat' as const },
      slant,
      splitToFitBed: false,
    };

    const saved = unwrap(await designStoreAdapter.saveDesign({ ...input, params }));

    expect(loadRegistry()).toMatchObject([
      {
        id: saved.id,
        name: 'Pens',
        socketless: true,
        splitToFitBed: false,
        slant: { config: slant },
      },
    ]);
  });

  it('registers an assembly with its kind and rise', async () => {
    const saved = unwrap(
      await designStoreAdapter.saveDesign({
        ...input,
        kind: 'assembly',
        envelope: { width: 2, depth: 2, gridUnitMm: 42, heightUnitMm: 7 },
        structure: {
          kind: 'assembly',
          schemaVersion: 1,
          base: { floorThickness: 2 },
          mirrorAxis: 'x',
          parts: [
            {
              id: 'p1',
              type: 'post',
              params: { diameter: 8, height: 40 },
              transform: { x: 42, y: 42, seatZ: 0, rotZDeg: 0 },
              children: [],
            },
          ],
        },
      })
    );

    expect(loadRegistry()).toMatchObject([
      {
        id: saved.id,
        kind: 'assembly',
        hasLip: false,
        socketless: false,
        // 40mm post + socket + 2mm floor, in 7mm units.
        height: 7,
        assembledRiseMm: expect.any(Number),
      },
    ]);
  });

  it('still reports a stored design when registering it throws', async () => {
    const { cellMask: _mask, base: _base, ...broken } = DEFAULT_BIN_PARAMS;

    const saved = await designStoreAdapter.saveDesign({ ...input, params: broken });

    expect(isErr(saved)).toBe(false);
    expect(loadRegistry()).toEqual([]);
  });
});

describe('designStoreAdapter.prepareBinParams', () => {
  it('migrates params a file brings', async () => {
    const { slide: _slide, ...legacy } = { ...DEFAULT_BIN_PARAMS, width: 8, splitToFitBed: false };
    const prepared = await designStoreAdapter.prepareBinParams(legacy);
    expect(prepared?.params).toMatchObject({
      width: 8,
      slide: DEFAULT_BIN_PARAMS.slide,
      splitToFitBed: false,
    });
  });

  it.each([
    ['params that throw on migration', { ...DEFAULT_BIN_PARAMS, cutouts: {} }],
    ['a size that is not a number', { ...DEFAULT_BIN_PARAMS, width: 'wide' }],
    ['no object at all', 'params'],
    ['an array', [DEFAULT_BIN_PARAMS]],
  ])('refuses %s', async (_label, params) => {
    expect(await designStoreAdapter.prepareBinParams(params)).toBeNull();
  });
});

describe('designStoreAdapter.listDesignSummaries', () => {
  async function save(name: string, params = DEFAULT_BIN_PARAMS): Promise<SavedDesign> {
    return unwrap(
      await saveDesign({
        name,
        params: { ...params },
        thumbnail: 'data:image/webp;base64,thumb',
        exportFileNameConfig: null,
      })
    );
  }

  it('lists every design with its version dates', async () => {
    const edited = await save('Tall bin', { ...DEFAULT_BIN_PARAMS, height: 9 });
    unwrap(await createDesignVersion(edited.id, 'First try', { name: 'Tall bin' }, null));

    const summaries = unwrap(await designStoreAdapter.listDesignSummaries());
    expect(summaries).toHaveLength(1);
    expect(summaries[0]).toMatchObject({
      id: edited.id,
      name: 'Tall bin',
      thumbnail: 'data:image/webp;base64,thumb',
      remixed: false,
      untouched: false,
    });
    expect(summaries[0]?.versionDates).toHaveLength(1);
  });

  it('marks the untouched default that a first designer visit saves', async () => {
    await save('Untitled Bin');
    const [summary] = unwrap(await designStoreAdapter.listDesignSummaries());
    expect(summary?.untouched).toBe(true);
  });

  it('gives a design that is not a bin its kind, envelope and structure', async () => {
    const envelope = { ...createDefaultEnvelope(DEFAULT_BIN_PARAMS.featureColors), width: 2 };
    const structure: ImportedMeshStructure = {
      kind: 'importedMesh',
      heightUnits: 6,
      asset,
      sourceFileName: 'kobo-tray.stl',
    };
    unwrap(
      await saveDesign({
        name: 'E-reader tray',
        kind: 'importedMesh',
        envelope,
        structure,
        thumbnail: null,
        exportFileNameConfig: null,
      })
    );
    const [summary] = unwrap(await designStoreAdapter.listDesignSummaries());
    expect(summary).not.toHaveProperty('params');
    expect(summary).toMatchObject({
      kind: 'importedMesh',
      envelope: { width: 2, depth: envelope.depth },
      structure: { kind: 'importedMesh', heightUnits: 6, sourceFileName: 'kobo-tray.stl' },
    });
  });

  it('drops thumbnails on request', async () => {
    await save('Tall bin', { ...DEFAULT_BIN_PARAMS, height: 9 });
    const [summary] = unwrap(await designStoreAdapter.listDesignSummaries({ thumbnails: false }));
    expect(summary?.thumbnail).toBeNull();
  });

  it('marks a community remix', async () => {
    unwrap(
      await saveDesign({
        name: 'Remix',
        params: { ...DEFAULT_BIN_PARAMS, height: 6 },
        thumbnail: null,
        exportFileNameConfig: null,
        lineage: {
          parentId: 'p1',
          rootId: 'r1',
          parentName: 'Parent',
          parentAuthorName: 'Someone',
          rootAuthorName: 'Someone',
        },
      })
    );
    const [summary] = unwrap(await designStoreAdapter.listDesignSummaries());
    expect(summary?.remixed).toBe(true);
  });

  it("does not take a duplicate of the library's own published design for a remix", async () => {
    unwrap(
      await saveDesign({
        name: 'Original',
        params: { ...DEFAULT_BIN_PARAMS, height: 6 },
        thumbnail: null,
        exportFileNameConfig: null,
        publishedId: 'mine',
      })
    );
    const copy = unwrap(
      await saveDesign({
        name: 'Original (copy)',
        params: { ...DEFAULT_BIN_PARAMS, height: 6 },
        thumbnail: null,
        exportFileNameConfig: null,
        lineage: {
          parentId: 'mine',
          rootId: 'mine',
          parentName: 'Original',
          parentAuthorName: 'Me',
          rootAuthorName: 'Me',
        },
      })
    );
    const summaries = unwrap(await designStoreAdapter.listDesignSummaries());
    expect(summaries.find((summary) => summary.id === copy.id)?.remixed).toBe(false);
  });
});

describe('designStoreAdapter.loadBinParamsCheck', () => {
  it('gives an error, not a rejection, when the code does not load', async () => {
    expect(await designStoreAdapter.loadBinParamsCheck?.()).toEqual({ ok: true });

    vi.resetModules();
    vi.doMock('@/features/bin-designer/constants/paramMigration', () => {
      throw new Error('offline');
    });
    const { designStoreAdapter: offline } = await import('./designStoreAdapter');
    expect(await offline.loadBinParamsCheck?.()).toMatchObject({
      error: { code: 'STORAGE_UNAVAILABLE' },
    });
    vi.doUnmock('@/features/bin-designer/constants/paramMigration');
  });
});
