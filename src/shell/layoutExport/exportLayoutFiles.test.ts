import { beforeEach, describe, expect, it, vi } from 'vitest';
import { unzipSync } from 'fflate';
import { designId } from '@/core/types';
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
});
