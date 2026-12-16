// Real storage end to end: the registered port, IndexedDB (fake-indexeddb) and
// the localStorage registry, so a design that arrives with a layout file is
// checked where the layout reads it.
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/shared/analytics/posthog', () => ({ trackDesignCreated: vi.fn() }));

import { restoreEmbeddedDesigns } from '@/core/storage';
import { designId } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '@/features/bin-designer/types';
import { loadRegistry, registryParamsEntry } from '@/features/bin-designer/store/customBinRegistry';
import {
  closeDesignerDb,
  listDesigns,
  loadDesign,
} from '@/features/bin-designer/storage/DesignerStorage';
import '@/shell/registrations/DesignStoreRegistration';

const KNIFE_BLOCK: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 6,
  depth: 1,
  height: 8,
  base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
  cutouts: [
    {
      id: 'k1',
      shape: 'knifeSlot',
      x: 20,
      y: 16,
      width: 215,
      depth: 3.8,
      cutDepth: 51,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
      knife: {
        bladeLengthMm: 205,
        heelHeightMm: 47,
        spineThicknessMm: 2.3,
        handleWidthMm: 23,
        handleHeightMm: 23,
        openEnd: 'end',
      },
    },
  ],
  knifeRest: { enabled: true },
};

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

describe('a layout file that carries its designs', () => {
  it('registers each parametric design it saves, split switch included', async () => {
    const layout = createTestLayout({
      bins: [createTestBin({ linkedDesignId: designId('file-design') })],
    });
    const json = JSON.stringify({
      ...layout,
      linkedDesigns: [
        {
          id: 'file-design',
          name: 'Long tray',
          params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 1, splitToFitBed: false },
        },
      ],
    });

    const { layout: restored, importedDesignCount } = await restoreEmbeddedDesigns(json, layout);

    expect(importedDesignCount).toBe(1);
    const id = restored.bins[0].linkedDesignId;
    expect(id).toBeDefined();
    expect(id).not.toBe('file-design');
    const stored = await loadDesign(designId(String(id)));
    expect(stored.ok).toBe(true);
    expect(loadRegistry().find((r) => r.id === id)).toMatchObject({
      name: 'Long tray',
      width: 8,
      depth: 1,
      splitToFitBed: false,
    });
  });

  // A broken design must cost only itself: before, its params reached storage
  // as they were, and registering them threw inside migrateParams, which
  // rejected the whole restore and left the import unfinished.
  it('skips a design whose params cannot migrate, and imports the rest', async () => {
    const layout = createTestLayout({
      bins: [
        createTestBin({ linkedDesignId: designId('broken') }),
        createTestBin({ linkedDesignId: designId('good') }),
      ],
    });
    const json = JSON.stringify({
      ...layout,
      linkedDesigns: [
        { id: 'broken', name: 'Broken', params: { ...DEFAULT_BIN_PARAMS, cutouts: {} } },
        {
          id: 'good',
          name: 'Good',
          params: { ...DEFAULT_BIN_PARAMS, width: 8, depth: 1, splitToFitBed: false },
        },
      ],
    });

    const { layout: restored, importedDesignCount } = await restoreEmbeddedDesigns(json, layout);

    expect(importedDesignCount).toBe(1);
    const [brokenBin, goodBin] = restored.bins;
    expect(brokenBin.linkedDesignId).toBe('broken');
    expect(goodBin.linkedDesignId).not.toBe('good');
    const stored = await listDesigns();
    expect(stored.ok && stored.value.map((d) => d.name)).toEqual(['Good']);
    expect(loadRegistry().map((r) => [r.name, r.splitToFitBed])).toEqual([['Good', false]]);
  });

  // The layout deletes a paired rest whose block names none, and the print-bed
  // check reads the overhang from the entry.
  it('registers the same entry that the designer would, overhang and knife rest included', async () => {
    const layout = createTestLayout({
      bins: [
        createTestBin({ linkedDesignId: designId('block') }),
        createTestBin({ linkedDesignId: designId('wide') }),
      ],
    });
    const json = JSON.stringify({
      ...layout,
      linkedDesigns: [
        { id: 'block', name: 'Knife block', params: KNIFE_BLOCK },
        {
          id: 'wide',
          name: 'Wide',
          params: { ...DEFAULT_BIN_PARAMS, overhang: { left: 10, right: 0, front: 0, back: 5 } },
        },
      ],
    });

    await restoreEmbeddedDesigns(json, layout);

    const entries = loadRegistry();
    expect(entries.find((r) => r.name === 'Knife block')?.knifeRest).toBeDefined();
    expect(entries.find((r) => r.name === 'Wide')?.overhangMm).toEqual({
      left: 10,
      right: 0,
      front: 0,
      back: 5,
    });
    const stored = await listDesigns();
    if (!stored.ok) throw new Error('not listed');
    for (const design of stored.value) {
      expect(entries.find((r) => r.id === design.id)).toMatchObject(
        JSON.parse(JSON.stringify(registryParamsEntry(design)))
      );
    }
  });

  it('registers a Workshop design it saves', async () => {
    const layout = createTestLayout({
      bins: [createTestBin({ linkedDesignId: designId('holder') })],
    });
    const json = JSON.stringify({
      ...layout,
      linkedDesigns: [
        {
          id: 'holder',
          name: 'Holder',
          kind: 'assembly',
          envelope: { width: 4, depth: 2, height: 3, gridUnitMm: 42, heightUnitMm: 7 },
          structure: {
            kind: 'assembly',
            schemaVersion: 1,
            base: { floorThickness: 2 },
            mirrorAxis: 'x',
            parts: [],
          },
        },
      ],
    });

    const { layout: restored } = await restoreEmbeddedDesigns(json, layout);

    expect(loadRegistry()).toMatchObject([
      { id: restored.bins[0].linkedDesignId, name: 'Holder', kind: 'assembly', width: 4, depth: 2 },
    ]);
  });
});
