import { describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { DEFAULT_PRINT_SETTINGS } from '@/shared/printSettings';
import { buildThreeMFPrintSettings } from '@/shared/generation/stlTo3mf';
import { boxStl } from '@/test/meshFixtures';
import type { BinParams, ExportFileFormat } from '@/features/bin-designer/types';
import type { CombinedExportResult } from '@/shared/generation/bridge';
import { exportLabelList, hasLabelList } from '@/features/bin-designer/utils/labelListExport';
import type {
  LabelListExportBridge,
  LabelListExportRequest,
  LabelListExportResult,
} from '@/features/bin-designer/utils/labelListExport';

function oneTriangleStl(): ArrayBuffer {
  const buf = new ArrayBuffer(84 + 50);
  new DataView(buf).setUint32(80, 1, true);
  return buf;
}

function combined(format: 'stl' | 'step' = 'stl'): CombinedExportResult {
  return { pieces: [{ data: oneTriangleStl(), label: 'bin' }], format };
}

const plateResult = async () => ({
  data: oneTriangleStl(),
  fileName: 'plates.stl',
  format: 'stl' as const,
});

function bridge(overrides: Partial<LabelListExportBridge> = {}): LabelListExportBridge {
  return {
    exportCombined: vi.fn(async (_params: BinParams, format: 'stl' | 'step') => combined(format)),
    exportLabelPlates: vi.fn(plateResult),
    exportSplitBin: vi.fn(async () => ({
      pieces: [
        { data: oneTriangleStl(), label: 'r1c1', col: 0, row: 0 },
        { data: oneTriangleStl(), label: 'r1c2', col: 1, row: 0 },
      ],
    })),
    ...overrides,
  };
}

const printed: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 1,
  height: 6,
  label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
  labelList: [['M3'], ['M4'], ['M5']],
};

const swappable: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 1,
  height: 6,
  label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket', depth: 14 },
  compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells: [0, 1] },
  labelList: [
    ['M3', 'M3 nut'],
    ['M4', 'M4 nut'],
    ['M5', 'M5 nut'],
  ],
};

function request(
  params: BinParams,
  overrides: Partial<LabelListExportRequest> = {}
): LabelListExportRequest {
  return {
    params,
    format: 'stl',
    baseName: 'screws',
    bridge: bridge(),
    printSettings: DEFAULT_PRINT_SETTINGS,
    threeMFPrintSettings: buildThreeMFPrintSettings(DEFAULT_PRINT_SETTINGS),
    ...overrides,
  };
}

async function zipNames(result: LabelListExportResult): Promise<string[]> {
  if (result.kind !== 'zip') throw new Error(`No ZIP: ${result.kind}`);
  return Object.keys(unzipSync(new Uint8Array(await result.zip.arrayBuffer())));
}

function exportedTexts(b: LabelListExportBridge): (readonly string[] | undefined)[] {
  return vi
    .mocked(b.exportCombined)
    .mock.calls.map(([params]) => params.compartments.compartmentTexts);
}

describe('hasLabelList', () => {
  it('is false for a design with no list', () => {
    expect(hasLabelList(DEFAULT_BIN_PARAMS)).toBe(false);
    expect(hasLabelList({ ...DEFAULT_BIN_PARAMS, labelList: [] })).toBe(false);
    expect(hasLabelList(printed)).toBe(true);
  });
});

describe('exportLabelList', () => {
  it('gives one bin file for each line of a design with printed labels', async () => {
    const b = bridge();
    const result = await exportLabelList(request(printed, { bridge: b }));

    const names = await zipNames(result);
    expect(names.filter((n) => n.endsWith('.stl')).sort()).toEqual([
      'screws_M3.stl',
      'screws_M4.stl',
      'screws_M5.stl',
    ]);
    expect(exportedTexts(b)).toEqual([['M3'], ['M4'], ['M5']]);
    expect(b.exportLabelPlates).not.toHaveBeenCalled();
    if (result.kind !== 'zip') throw new Error('No ZIP');
    expect(result.fileName).toBe('screws_labels.zip');
    expect(result.failedLines).toEqual([]);
    expect(result.unfitLines).toEqual([]);
  });

  it('gives the bin one time and the plates of each line for swappable labels', async () => {
    const b = bridge();
    const names = await zipNames(await exportLabelList(request(swappable, { bridge: b })));

    expect(b.exportCombined).toHaveBeenCalledTimes(1);
    expect(vi.mocked(b.exportCombined).mock.calls[0][0].labelList).toBeUndefined();
    expect(names.filter((n) => n.endsWith('.stl')).sort()).toEqual([
      'labels/M3-M3 nut.stl',
      'labels/M4-M4 nut.stl',
      'labels/M5-M5 nut.stl',
      'screws.stl',
    ]);
    const texts = vi
      .mocked(b.exportLabelPlates)
      .mock.calls.map(([specs]) => specs.map((s) => s.text));
    expect(texts).toEqual([
      ['M3', 'M3 nut'],
      ['M4', 'M4 nut'],
      ['M5', 'M5 nut'],
    ]);
  });

  describe('a bin whose mesh has a fault', () => {
    const open = { data: boxStl({ open: true }), label: 'bin' };
    const split = { cutPlanesX: [42], cutPlanesY: [], printBed: { widthMm: 60, depthMm: 60 } };
    const faulty = () =>
      bridge({
        exportCombined: vi.fn(async () => ({ pieces: [open], format: 'stl' as const })),
        exportSplitBin: vi.fn(async () => ({ pieces: [{ ...open, col: 0, row: 0 }] })),
      });

    it.each<[string, BinParams, Partial<LabelListExportRequest>, LabelListExportResult['kind']]>([
      ['printed labels', printed, { stopAtFault: true }, 'fault'],
      ['the bin of label plates', swappable, { stopAtFault: true }, 'fault'],
      ['a split bin', printed, { stopAtFault: true, split }, 'fault'],
      ['a 3MF', printed, { stopAtFault: true, format: '3mf' }, 'fault'],
      ['a STEP file', printed, { stopAtFault: true, format: 'step' }, 'zip'],
      ['an accepted fault', printed, { stopAtFault: false }, 'zip'],
    ])('with %s', async (_name, params, options, kind) => {
      const result = await exportLabelList(request(params, { bridge: faulty(), ...options }));
      expect(result.kind).toBe(kind);
    });

    it.each(['stl', '3mf'] as const)(
      'with a fault only in the label plates, %s',
      async (format) => {
        const b = bridge({
          exportCombined: vi.fn(async () => ({
            pieces: [{ data: boxStl(), label: 'bin' }],
            format: 'stl' as const,
          })),
          exportLabelPlates: vi.fn(async () => ({ ...(await plateResult()), data: open.data })),
        });
        const result = await exportLabelList(
          request(swappable, { bridge: b, stopAtFault: true, format })
        );
        expect(result.kind).toBe('fault');
      }
    );

    it('with a fault only in the lid of a split bin', async () => {
      const b = bridge({
        exportCombined: vi.fn(async () => ({
          pieces: [{ ...open, label: 'lid' }],
          format: 'stl' as const,
        })),
        exportSplitBin: vi.fn(async () => ({
          pieces: [{ data: boxStl(), label: 'r1c1', col: 0, row: 0 }],
        })),
      });
      const params = { ...printed, lid: { ...printed.lid, enabled: true } };
      const result = await exportLabelList(
        request(params, { bridge: b, stopAtFault: true, split })
      );
      expect(result.kind).toBe('fault');
    });
  });

  describe('with a split for the print bed', () => {
    const split = {
      cutPlanesX: [42],
      cutPlanesY: [],
      printBed: { widthMm: 60, depthMm: 60 },
    };

    it('cuts the bin of each line into pieces in its own folder', async () => {
      const b = bridge();
      const result = await exportLabelList(request(printed, { bridge: b, split }));
      const names = await zipNames(result);

      expect(names.filter((n) => n.endsWith('.stl')).sort()).toEqual([
        'screws_M3/screws_M3_r1c1.stl',
        'screws_M3/screws_M3_r1c2.stl',
        'screws_M4/screws_M4_r1c1.stl',
        'screws_M4/screws_M4_r1c2.stl',
        'screws_M5/screws_M5_r1c1.stl',
        'screws_M5/screws_M5_r1c2.stl',
      ]);
      const texts = vi
        .mocked(b.exportSplitBin)
        .mock.calls.map(([params]) => params.compartments.compartmentTexts);
      expect(texts).toEqual([['M3'], ['M4'], ['M5']]);
      expect(vi.mocked(b.exportSplitBin).mock.calls[0].slice(1, 3)).toEqual([[42], []]);
      expect(b.exportCombined).not.toHaveBeenCalled();
    });

    it('names a line whose label does not fit, in the result and the manifest', async () => {
      const b = bridge({
        exportSplitBin: vi.fn(async (params: BinParams) => ({
          pieces: [{ data: oneTriangleStl(), label: 'r1c1', col: 0, row: 0 }],
          ...(params.compartments.compartmentTexts?.[0] === 'M4'
            ? { labelTextOverflow: [{ scope: 'compartment' as const, index: 0 }] }
            : {}),
        })),
      });
      const result = await exportLabelList(request(printed, { bridge: b, split }));

      if (result.kind !== 'zip') throw new Error('No ZIP');
      expect(result.unfitLines).toEqual([{ index: 1, name: 'M4' }]);
      const zip = unzipSync(new Uint8Array(await result.zip.arrayBuffer()));
      expect(strFromU8(zip['manifest.txt'])).toContain('prints blank:\nLine 2: M4\n');
    });

    it('still names that line when the bin has a lid, which a second export writes', async () => {
      const b = bridge({
        exportSplitBin: vi.fn(async () => ({
          pieces: [{ data: oneTriangleStl(), label: 'r1c1', col: 0, row: 0 }],
          labelTextOverflow: [{ scope: 'compartment' as const, index: 0 }],
        })),
        exportCombined: vi.fn(async () => ({
          pieces: [{ data: oneTriangleStl(), label: 'lid' }],
          format: 'stl' as const,
        })),
      });
      const lidded: BinParams = {
        ...printed,
        base: { ...printed.base, stackingLip: true },
        lid: { ...printed.lid, enabled: true },
        labelList: [['M4']],
      };
      const result = await exportLabelList(request(lidded, { bridge: b, split }));

      if (result.kind !== 'zip') throw new Error('No ZIP');
      expect(await zipNames(result)).toContain('screws_M4/screws_M4_lid.stl');
      expect(result.unfitLines).toEqual([{ index: 0, name: 'M4' }]);
    });

    it('cuts the one bin of swappable labels and keeps the plates whole', async () => {
      const b = bridge();
      const names = await zipNames(await exportLabelList(request(swappable, { bridge: b, split })));

      expect(b.exportSplitBin).toHaveBeenCalledTimes(1);
      expect(names.filter((n) => n.endsWith('.stl')).sort()).toEqual([
        'labels/M3-M3 nut.stl',
        'labels/M4-M4 nut.stl',
        'labels/M5-M5 nut.stl',
        'screws/screws_r1c1.stl',
        'screws/screws_r1c2.stl',
      ]);
    });

    it('writes a 3MF file for each piece', async () => {
      const names = await zipNames(
        await exportLabelList(request(printed, { split, format: '3mf' }))
      );
      expect(names).toContain('screws_M3/screws_M3_r1c1.3mf');
      expect(names).toContain('screws_M3/screws_M3_r1c2.3mf');
    });
  });

  it.each<[ExportFileFormat, string]>([
    ['3mf', 'screws_M3.3mf'],
    ['step', 'screws_M3.step'],
  ])('exports %s files', async (format, name) => {
    const b = bridge();
    const names = await zipNames(await exportLabelList(request(printed, { bridge: b, format })));
    expect(names).toContain(name);
    expect(vi.mocked(b.exportCombined).mock.calls[0][1]).toBe(format === 'step' ? 'step' : 'stl');
  });

  it('colors the plates of a 3MF export as a normal plate export does', async () => {
    const names = await zipNames(
      await exportLabelList(
        request({ ...swappable, labelList: [['M3', 'nut']] }, { format: '3mf' })
      )
    );
    expect(names.sort()).toEqual(['labels/M3-nut.3mf', 'manifest.txt', 'screws.3mf']);
  });

  it('gives two equal lines different names, and a valid name to unsafe text', async () => {
    const names = await zipNames(
      await exportLabelList(
        request({ ...printed, labelList: [['M3'], ['M3'], ['a/b:c?'], ['..']] })
      )
    );
    expect(names.filter((n) => n.endsWith('.stl')).sort()).toEqual([
      'screws_M3-2.stl',
      'screws_M3.stl',
      'screws_a_b_c_.stl',
      'screws_line-4.stl',
    ]);
  });

  it('keeps every file when a line name meets the companion of another line', async () => {
    const b = bridge({
      exportCombined: vi.fn(async () => ({
        pieces: [
          { data: oneTriangleStl(), label: 'bin' },
          { data: oneTriangleStl(), label: 'lid' },
        ],
        format: 'stl' as const,
      })),
    });
    const result = await exportLabelList(
      request({ ...printed, labelList: [['M3'], ['M3_lid'], ['m3_LID']] }, { bridge: b })
    );
    const names = (await zipNames(result)).filter((n) => n.endsWith('.stl'));
    expect(names).toHaveLength(6);
    expect(new Set(names.map((n) => n.toLowerCase())).size).toBe(6);
    if (result.kind !== 'zip') throw new Error('No ZIP');
    const manifest = strFromU8(
      unzipSync(new Uint8Array(await result.zip.arrayBuffer()))['manifest.txt']
    );
    const listed = [...manifest.matchAll(/-> (.+)$/gm)].map((m) => m[1]);
    expect(listed).toHaveLength(3);
    for (const path of listed) expect(names).toContain(path);
  });

  it('exports a line whose label does not fit and names it', async () => {
    const b = bridge({
      exportCombined: vi.fn(async (params: BinParams) => ({
        ...combined(),
        ...(params.compartments.compartmentTexts?.[0] === 'M4'
          ? { labelTextOverflow: [{ scope: 'compartment' as const, index: 0 }] }
          : {}),
      })),
    });
    const result = await exportLabelList(request(printed, { bridge: b }));
    expect(await zipNames(result)).toContain('screws_M4.stl');
    if (result.kind !== 'zip') throw new Error('No ZIP');
    expect(result.unfitLines).toEqual([{ index: 1, name: 'M4' }]);
  });

  it('names a line whose plate text does not fit', async () => {
    const b = bridge({
      exportLabelPlates: vi.fn(async (specs) => ({
        ...(await plateResult()),
        ...(specs[0].text === 'M5' ? { textOverflowCount: 1 } : {}),
      })),
    });
    const result = await exportLabelList(request(swappable, { bridge: b }));
    if (result.kind !== 'zip') throw new Error('No ZIP');
    expect(result.unfitLines).toEqual([{ index: 2, name: 'M5, M5 nut' }]);
  });

  it('keeps going past a failed line and names it', async () => {
    const b = bridge({
      exportCombined: vi.fn(async (params: BinParams) => {
        if (params.compartments.compartmentTexts?.[0] === 'M4') throw new Error('boom');
        return combined();
      }),
    });
    const result = await exportLabelList(request(printed, { bridge: b }));
    const names = await zipNames(result);
    expect(names).toContain('screws_M3.stl');
    expect(names).toContain('screws_M5.stl');
    expect(names).not.toContain('screws_M4.stl');
    if (result.kind !== 'zip') throw new Error('No ZIP');
    expect(result.failedLines).toEqual([{ index: 1, name: 'M4' }]);
    const zip = unzipSync(new Uint8Array(await result.zip.arrayBuffer()));
    expect(strFromU8(zip['manifest.txt'])).toContain('M4');
  });

  it('names a line whose plate file cannot be read as 3MF', async () => {
    const b = bridge({
      exportLabelPlates: vi.fn(async (specs) => ({
        ...(await plateResult()),
        ...(specs[0].text === 'M4' ? { data: new ArrayBuffer(4) } : {}),
      })),
    });
    const result = await exportLabelList(request(swappable, { bridge: b, format: '3mf' }));
    const names = await zipNames(result);
    expect(names).toContain('labels/M3-M3 nut.3mf');
    expect(names).toContain('labels/M5-M5 nut.3mf');
    expect(names).not.toContain('labels/M4-M4 nut.3mf');
    if (result.kind !== 'zip') throw new Error('No ZIP');
    expect(result.failedLines).toEqual([{ index: 1, name: 'M4, M4 nut' }]);
  });

  it.each([
    ['printed labels', printed, 'stl', 'M4'],
    ['swappable labels', swappable, '3mf', 'M4, M4 nut'],
  ] as const)(
    'gives the error of each failed line, with %s',
    async (_name, params, format, name) => {
      const boom = new Error('boom');
      const b = bridge({
        exportCombined: vi.fn(async ({ compartments }: BinParams) => {
          if (compartments.compartmentTexts?.[0] === 'M4') throw boom;
          return combined();
        }),
        exportLabelPlates: vi.fn(async (specs) => ({
          ...(await plateResult()),
          ...(specs[0].text === 'M4' ? { data: new ArrayBuffer(4) } : {}),
        })),
      });
      const result = await exportLabelList(request(params, { bridge: b, format }));
      expect(result).toMatchObject({ kind: 'zip', failedLines: [{ index: 1, name }] });
      expect(result).toHaveProperty('errors', [
        format === 'stl' ? boom : new Error('Invalid STL: buffer too small (4 bytes)'),
      ]);
    }
  );

  it('gives the error of every line when none comes out', async () => {
    const boom = new Error('boom');
    const b = bridge({ exportCombined: vi.fn(async () => Promise.reject(boom)) });
    const result = await exportLabelList(request(printed, { bridge: b }));
    expect(result).toHaveProperty('errors', [boom, boom, boom]);
  });

  it('reports nothing when every line fails', async () => {
    const b = bridge({ exportCombined: vi.fn(async () => Promise.reject(new Error('boom'))) });
    const result = await exportLabelList(request(printed, { bridge: b }));
    expect(result.kind).toBe('nothing');
  });

  it('reports progress by line and stops when cancelled', async () => {
    const controller = new AbortController();
    const progress: { current: number; total: number }[] = [];
    const b = bridge();
    const result = await exportLabelList(
      request(printed, {
        bridge: b,
        signal: controller.signal,
        onProgress: (p) => {
          progress.push(p);
          if (p.current === 1) controller.abort();
        },
      })
    );
    expect(result.kind).toBe('cancelled');
    expect(b.exportCombined).toHaveBeenCalledTimes(1);
    expect(progress).toEqual([
      { current: 0, total: 3 },
      { current: 1, total: 3 },
    ]);
  });

  it('reports every line as done when not cancelled', async () => {
    const progress: number[] = [];
    await exportLabelList(request(printed, { onProgress: (p) => progress.push(p.current) }));
    expect(progress).toEqual([0, 1, 2, 3]);
  });
});
