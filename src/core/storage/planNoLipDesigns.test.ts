import { afterEach, describe, expect, it, vi } from 'vitest';
import { ok } from '@/core/result';
import { STAGING_ID } from '@/core/constants';
import { binId, designId, gridUnits, heightUnits, layerId } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { listNoDesignSummaries, prepareBinParamsAsIs } from '@/test/mocks/designStorePort';
import { registerDesignStorePort, resetDesignStorePort } from '@/core/storage/designStorePort';
import type { DesignStorePort } from '@/core/storage/designStorePort';
import { linkNoLipDesigns } from '@/core/storage/planNoLipDesigns';

const nameOf = ({ width, depth, height }: { width: number; depth: number; height: number }) =>
  `${width}x${depth}x${height}`;

const layout = createTestLayout({
  bins: [
    createTestBin({ id: binId('plain'), width: gridUnits(2) }),
    createTestBin({
      id: binId('shaped'),
      x: gridUnits(2),
      width: gridUnits(2),
      cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] },
    }),
  ],
});

describe('linkNoLipDesigns', () => {
  afterEach(() => resetDesignStorePort());

  it('keeps each bin plain and counts it when no design store is registered', async () => {
    const result = await linkNoLipDesigns(layout, [binId('plain')], nameOf);
    expect(result.failed).toBe(1);
    expect(result.layout).toBe(layout);
  });

  it('makes no design for a bin with a custom shape', async () => {
    const saveDesign = vi.fn<DesignStorePort['saveDesign']>(async (input) =>
      ok({ id: designId('made'), name: input.name, updatedAt: '2026-12-24T00:00:00Z' })
    );
    registerDesignStorePort({
      loadDesign: vi.fn(),
      saveDesign,
      prepareBinParams: prepareBinParamsAsIs,
      listDesignSummaries: listNoDesignSummaries,
    });
    const result = await linkNoLipDesigns(layout, [binId('plain'), binId('shaped')], nameOf);
    expect(saveDesign).toHaveBeenCalledOnce();
    expect(result.failed).toBe(0);
    expect(result.layout.bins.map((bin) => bin.linkedDesignId)).toEqual(['made', undefined]);
  });

  it('keeps the lip on a bin that is no longer on the top layer', async () => {
    const saveDesign = vi.fn<DesignStorePort['saveDesign']>(async (input) =>
      ok({ id: designId('made'), name: input.name, updatedAt: '2026-12-24T00:00:00Z' })
    );
    registerDesignStorePort({
      loadDesign: vi.fn(),
      saveDesign,
      prepareBinParams: prepareBinParamsAsIs,
      listDesignSummaries: listNoDesignSummaries,
    });
    const stacked = createTestLayout({
      layers: [
        { id: layerId('bottom'), name: 'Bottom', height: heightUnits(3) },
        { id: layerId('upper'), name: 'Upper', height: heightUnits(3) },
      ],
      bins: [
        createTestBin({ id: binId('below'), layerId: layerId('bottom') }),
        createTestBin({ id: binId('stash'), layerId: STAGING_ID }),
        createTestBin({ id: binId('above'), x: gridUnits(1), layerId: layerId('upper') }),
      ],
    });
    const result = await linkNoLipDesigns(
      stacked,
      [binId('below'), binId('stash'), binId('above')],
      nameOf
    );
    expect(saveDesign).toHaveBeenCalledOnce();
    expect(result.keptLip).toBe(2);
    expect(result.failed).toBe(0);
    expect(result.layout.bins.map((bin) => bin.linkedDesignId)).toEqual([
      undefined,
      undefined,
      'made',
    ]);
  });
});
