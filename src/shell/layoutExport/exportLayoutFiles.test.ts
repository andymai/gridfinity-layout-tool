import { beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { designId, gridUnits } from '@/core/types';
import type { DesignId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { DEFAULT_PRINT_SETTINGS } from '@/shared/printSettings';
import { clearExportCache } from '@/features/baseplate/utils/exportCache';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { exportLayoutFiles } from './exportLayoutFiles';
import type { LayoutExportBridge, LayoutExportRequest } from './exportLayoutFiles';

function oneTriangleStl(): ArrayBuffer {
  const buf = new ArrayBuffer(84 + 50);
  new DataView(buf).setUint32(80, 1, true);
  return buf;
}

const stl = async () => ({ data: oneTriangleStl(), fileName: 'x.stl', format: 'stl' as const });

function bridge(overrides: Partial<Record<keyof LayoutExportBridge, unknown>> = {}) {
  return {
    exportBin: vi.fn(stl),
    exportCombined: vi.fn(),
    exportItem: vi.fn(),
    exportLabelPlates: vi.fn(),
    exportSplitBin: vi.fn(),
    exportBaseplate: vi.fn(stl),
    exportMargin: vi.fn(stl),
    exportConnectorKey: vi.fn(stl),
    ...overrides,
  } as unknown as LayoutExportBridge;
}

function request(id: DesignId, overrides: Partial<LayoutExportRequest> = {}): LayoutExportRequest {
  return {
    layout: createTestLayout({
      name: 'Desk',
      bins: [createTestBin({ linkedDesignId: id })],
    }),
    loaded: [
      {
        id,
        design: {
          id,
          name: 'Box',
          params: { ...DEFAULT_BIN_PARAMS, width: 1, depth: 1, height: 6 },
          thumbnail: null,
          createdAt: '2026-01-01T00:00:00Z',
          updatedAt: '2026-01-01T00:00:00Z',
          exportFileNameConfig: null,
        },
      },
    ],
    printSettings: DEFAULT_PRINT_SETTINGS,
    splitMode: 'equal',
    format: 'stl',
    zipBaseName: 'desk',
    fileNameConfig: { style: 'descriptive', customName: '', format: 'stl' },
    bridge: bridge(),
    pool: null,
    resolveMeshAsset: async () => null,
    ...overrides,
  };
}

function socketDesign(id: DesignId, name: string) {
  return {
    id,
    name,
    params: {
      ...DEFAULT_BIN_PARAMS,
      width: 2,
      depth: 1,
      height: 6,
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket' as const, depth: 14 },
      compartments: {
        ...DEFAULT_BIN_PARAMS.compartments,
        cols: 2,
        rows: 1,
        cells: [0, 1],
        compartmentTexts: [`${name} A`, `${name} B`],
      },
    },
    thumbnail: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    exportFileNameConfig: null,
  };
}

function socketRequest(overrides: Partial<LayoutExportRequest> = {}): LayoutExportRequest {
  const screws = designId('screws');
  const bits = designId('bits');
  return request(screws, {
    layout: createTestLayout({
      name: 'Desk',
      bins: [
        createTestBin({ linkedDesignId: screws }),
        createTestBin({ linkedDesignId: bits, x: gridUnits(2) }),
      ],
    }),
    loaded: [
      { id: screws, design: socketDesign(screws, 'Screws') },
      { id: bits, design: socketDesign(bits, 'Bits') },
    ],
    bridge: bridge({ exportLabelPlates: vi.fn(stl) }),
    ...overrides,
  });
}

async function zipFiles(result: Awaited<ReturnType<typeof exportLayoutFiles>>) {
  if (result.kind !== 'zip') throw new Error('No ZIP');
  return unzipSync(new Uint8Array(await result.zip.arrayBuffer()));
}

describe('exportLayoutFiles', () => {
  // The baseplate pieces of one test would otherwise come from the cache in the next.
  beforeEach(async () => {
    await clearExportCache();
  });

  it('gives the bins, the baseplate and the manifest in one ZIP, with progress by phase', async () => {
    const phases = new Set<string>();
    const result = await exportLayoutFiles(
      request(designId('d1'), { onProgress: (p) => p && phases.add(p.phase) })
    );
    if (result.kind !== 'zip') throw new Error('No ZIP');
    expect(result).toMatchObject({
      fileName: 'desk.zip',
      shippedParts: 1,
      failedItems: 0,
      baseplate: true,
    });
    const names = Object.keys(unzipSync(new Uint8Array(await result.zip.arrayBuffer())));
    expect(names).toContain('manifest.txt');
    expect(names).toContain('bins/Box_1x1x6.stl');
    expect(names).toContain('baseplate/print-guide.txt');
    expect(
      names.filter((name) => name.startsWith('baseplate/') && name.endsWith('.stl'))
    ).toHaveLength(4);
    expect([...phases]).toEqual(['bins', 'baseplate']);
  });

  it('gives nothing when no part and no baseplate come out', async () => {
    const id = designId('d1');
    const failing = bridge({ exportBaseplate: vi.fn(async () => Promise.reject(new Error('x'))) });
    const result = await exportLayoutFiles(
      request(id, { loaded: [{ id, design: null }], bridge: failing })
    );
    expect(result).toEqual({ kind: 'nothing', failedItems: 0 });
  });

  it('puts the label plates of designs with one text style on shared sheets', async () => {
    const req = socketRequest();
    const files = await zipFiles(await exportLayoutFiles(req));

    const exportPlates = vi.mocked(req.bridge.exportLabelPlates);
    expect(exportPlates).toHaveBeenCalledOnce();
    const groups = exportPlates.mock.calls[0][0].map((p) => p.textSizeGroup);
    expect(new Set(groups)).toEqual(new Set(['screws', 'bits']));
    expect(exportPlates.mock.calls[0][1].textSizeCaptions).toEqual({
      screws: ['Screws A', 'Screws B'],
      bits: ['Bits A', 'Bits B'],
    });
    expect(Object.keys(files).filter((n) => n.startsWith('labels/'))).toEqual([
      'labels/label-plates_1.stl',
    ]);
    expect(strFromU8(files['manifest.txt'])).toContain('Sheets for 2 designs:');
  });

  it('gives each design its own label sheets when asked', async () => {
    const req = socketRequest({ labelSheets: 'perDesign' });
    const files = await zipFiles(await exportLayoutFiles(req));

    expect(req.bridge.exportLabelPlates).toHaveBeenCalledTimes(2);
    for (const [, options] of vi.mocked(req.bridge.exportLabelPlates).mock.calls) {
      expect(options.v1Channels).toBe(false);
    }
    expect(Object.keys(files).filter((n) => n.startsWith('labels/'))).toEqual([
      'labels/screws_plates_1.stl',
      'labels/bits_plates_1.stl',
    ]);
  });
});
