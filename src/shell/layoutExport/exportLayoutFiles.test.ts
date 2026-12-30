import { beforeEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { binId as toBinId, designId, gridUnits, heightUnits, mm } from '@/core/types';
import type { Bin, DesignId, StoredBaseplateParams } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { WorkerRequestError } from '@/features/generation/bridge/bridgeTypes';
import type { WorkerPool } from '@/shared/generation/bridge';
import { generateBaseplateDirect } from '@/shared/generation/directMesh';
import { buildSTLBufferFromIndexed, TooManyColorsError } from '@/shared/generation/export';
import type { BinParams, ResolvedBaseplateParams } from '@/shared/types/bin';
import type { ImportedMeshStructure } from '@/shared/types/item';
import type { AssemblyStructure } from '@/shared/types/assembly';
import { DEFAULT_PRINT_SETTINGS } from '@/shared/printSettings';
import { clearExportCache } from '@/features/baseplate/utils/exportCache';
import { boxStl } from '@/test/meshFixtures';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { exportLayoutFiles } from './exportLayoutFiles';
import type { LayoutExportBridge, LayoutExportRequest } from './exportLayoutFiles';

function oneTriangleStl(): ArrayBuffer {
  const buf = new ArrayBuffer(84 + 50);
  new DataView(buf).setUint32(80, 1, true);
  return buf;
}

function triangleStl(): ArrayBuffer {
  const buf = new ArrayBuffer(84 + 50);
  const view = new DataView(buf);
  view.setUint32(80, 1, true);
  const coords = [0, 0, 0, 10, 0, 0, 0, 10, 0];
  coords.forEach((c, i) => view.setFloat32(84 + 12 + i * 4, c, true));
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

/** One bin for each holder or imported mesh, side by side. */
function itemRequest(
  items: Readonly<Record<string, AssemblyStructure | ImportedMeshStructure>>,
  overrides: Partial<LayoutExportRequest> = {}
): LayoutExportRequest {
  const names = Object.keys(items);
  const envelope = {
    width: 1,
    depth: 1,
    gridUnitMm: 42,
    heightUnitMm: 7,
    attachment: {
      magnetHoles: false,
      magnetDiameter: 6,
      magnetDepth: 2,
      screwHoles: false,
      screwDiameter: 3,
    },
    featureColors: DEFAULT_BIN_PARAMS.featureColors,
  };
  return request(designId(names[0]), {
    layout: createTestLayout({
      name: 'Desk',
      bins: names.map((name, i) =>
        createTestBin({ id: toBinId(name), linkedDesignId: designId(name), x: gridUnits(i) })
      ),
    }),
    loaded: names.map((name) => ({
      id: designId(name),
      design: {
        id: designId(name),
        name,
        kind: items[name].kind,
        envelope,
        structure: items[name],
        thumbnail: null,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
        exportFileNameConfig: null,
      },
    })),
    ...overrides,
  });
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
        createTestBin({ id: toBinId('screws'), linkedDesignId: screws }),
        createTestBin({ id: toBinId('bits'), linkedDesignId: bits, x: gridUnits(2) }),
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

  it('puts the count in the file name and a print list in the ZIP', async () => {
    const id = designId('d1');
    const files = await zipFiles(
      await exportLayoutFiles(
        request(id, {
          layout: createTestLayout({
            name: 'Desk',
            bins: [
              createTestBin({ linkedDesignId: id }),
              createTestBin({ linkedDesignId: id, x: gridUnits(1) }),
            ],
          }),
        })
      )
    );
    expect(Object.keys(files)).toContain('bins/Box_1x1x6 x2.stl');
    const printList = strFromU8(files['print-list.txt']);
    expect(printList).toContain('2x  bins/Box_1x1x6 x2.stl');
    expect(printList).toContain('each piece in baseplate/ (4 pieces)');
  });

  it('puts the count in the names of the lid and body objects of a project file', async () => {
    const id = designId('d1');
    const base = request(id);
    const design = base.loaded[0].design;
    if (!design?.params) throw new Error('No design');
    const lidded = {
      ...design,
      params: { ...design.params, lid: { ...design.params.lid, enabled: true } },
    };
    const exportCombined = vi.fn(async () => ({
      pieces: [
        { label: 'bin', data: triangleStl(), fileName: 'bin.stl' },
        { label: 'lid', data: triangleStl(), fileName: 'lid.stl' },
      ],
      format: 'stl' as const,
    }));
    const files = await zipFiles(
      await exportLayoutFiles({
        ...base,
        format: '3mf',
        fileNameConfig: { style: 'descriptive', customName: '', format: '3mf' },
        loaded: [{ id, design: lidded }],
        layout: createTestLayout({
          name: 'Desk',
          bins: [
            createTestBin({ linkedDesignId: id }),
            createTestBin({ linkedDesignId: id, x: gridUnits(1) }),
          ],
        }),
        bridge: bridge({ exportCombined }),
      })
    );
    expect(exportCombined).toHaveBeenCalledOnce();
    const project = unzipSync(files['desk.3mf']);
    const model = strFromU8(project['3D/3dmodel.model']);
    const names = [...model.matchAll(/<object [^>]*name="([^"]*)"/g)].map((m) => m[1]);
    expect(names.filter((n) => n.startsWith('Box_1x1x6 x2 - '))).toHaveLength(2);
    expect(strFromU8(files['print-list.txt'])).toContain(
      '2x  each object named "Box_1x1x6 x2 - …" (with lid)'
    );
  });

  describe('baseplate parts that print more than once', () => {
    const box = async () => ({ data: boxStl(), fileName: 'x.stl', format: 'stl' as const });
    const exportPlate = async (
      format: 'stl' | 'step' | '3mf',
      width: number,
      depth: number,
      params: Partial<StoredBaseplateParams>
    ) =>
      zipFiles(
        await exportLayoutFiles(
          request(designId('d1'), {
            format,
            layout: createTestLayout({
              name: 'Desk',
              drawer: {
                width: gridUnits(width),
                depth: gridUnits(depth),
                height: heightUnits(12),
              },
              baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, ...params },
            }),
            bridge: bridge({
              exportBaseplate: vi.fn(box),
              exportMargin: vi.fn(box),
              exportConnectorKey: vi.fn(box),
            }),
          })
        )
      );
    const objectNames = (files: Awaited<ReturnType<typeof zipFiles>>): string[] => {
      const model = strFromU8(unzipSync(files['desk.3mf'])['3D/3dmodel.model']);
      return [...model.matchAll(/<object [^>]*name="([^"]*)"/g)].map((m) => m[1]);
    };
    const printLines = (files: Awaited<ReturnType<typeof zipFiles>>): string[] =>
      strFromU8(files['print-list.txt']).split('\n');
    const keyed = { connectorNubs: true, connectorStyle: 'dovetailKey' } as const;

    it.each([
      ['keys', 12, keyed, '12x6-connectors', ['A1', 'B1'], 'key'],
      [
        'clips',
        12,
        { ...keyed, connectorStyle: 'snapClip' },
        '12x6-connectors',
        ['A1', 'B1'],
        'clip',
      ],
      ['keys of a half-grid plate', 11.5, keyed, '11.5x6-connectors', ['A1', 'B1'], 'key'],
    ] as const)(
      'puts the count in the object name of the %s',
      async (_name, width, params, dims, plates, label) => {
        const files = await exportPlate('3mf', width, 6, params);
        const base = `gridfinity-baseplate-${dims}`;
        expect(objectNames(files).filter((name) => name.includes('baseplate'))).toEqual([
          ...plates.map((plate) => `${base}_${plate}`),
          `${base}_${label} x5`,
        ]);
        expect(printLines(files)).toContain(`  5x  ${base}_${label} x5`);
      }
    );

    it('ships the keys for the outer slots of a plate in one piece', async () => {
      const files = await exportPlate('stl', 5, 4, { ...keyed, connectorSlotsAllEdges: true });
      const base = 'baseplate/gridfinity-baseplate-5x4-connectors';
      expect(Object.keys(files)).toEqual(
        expect.arrayContaining([`${base}_body.stl`, `${base}_key.stl`, 'baseplate/print-guide.txt'])
      );
      expect(printLines(files)).toContain(`  7x  ${base}_key.stl`);
    });

    it('puts the count in the object names of the margin strips of a stack', async () => {
      const files = await exportPlate('3mf', 4, 4, {
        paddingLeft: mm(10),
        detachMargins: true,
        stackPrint: { enabled: true, gapMm: mm(0.2), copies: 3 },
      });
      const base = 'gridfinity-baseplate-4x4-padded';
      expect(objectNames(files).filter((name) => name.includes('baseplate'))).toEqual([
        `${base}_body`,
        `${base}_margin-left-1 x3`,
      ]);
      expect(printLines(files)).toContain(`  3x  ${base}_margin-left-1 x3`);
    });

    it.each(['stl', 'step'] as const)('keeps the file names of a %s export', async (format) => {
      const files = await exportPlate(format, 12, 6, keyed);
      const path = `baseplate/gridfinity-baseplate-12x6-connectors_key.${format}`;
      expect(Object.keys(files)).toContain(path);
      expect(printLines(files)).toContain(`  5x  ${path}`);
    });
  });

  it('does not call the 252 mm baseplate pieces for a 256 mm bed too large', async () => {
    const exportBaseplate = vi.fn(async (params: ResolvedBaseplateParams) => {
      const { vertices, normals, indices } = generateBaseplateDirect(params, () => {});
      const data = buildSTLBufferFromIndexed(vertices, normals, indices);
      return { data, fileName: 'x.stl', format: 'stl' as const };
    });
    const base = createTestLayout({ name: 'Desk' });
    const files = await zipFiles(
      await exportLayoutFiles(
        request(designId('d1'), {
          format: '3mf',
          layout: {
            ...base,
            drawer: { ...base.drawer, width: gridUnits(12), depth: gridUnits(6) },
            printBedSize: mm(256),
          },
          bridge: bridge({ exportBaseplate }),
        })
      )
    );
    const model = strFromU8(unzipSync(files['desk.3mf'])['3D/3dmodel.model']);
    const widths = [...model.matchAll(/<object [^>]*name="[^"]*baseplate.*?<\/object>/gs)].map(
      ([xml]) => {
        const xs = [...xml.matchAll(/<vertex x="([^"]+)"/g)].map(([, x]) => Number(x));
        return Math.max(...xs) - Math.min(...xs);
      }
    );
    expect(widths).toEqual([expect.closeTo(252, 2), expect.closeTo(252, 2)]);
    const manifest = strFromU8(files['manifest.txt']);
    expect(manifest).toContain('about 2 build plates on your bed');
    expect(manifest).not.toContain('Larger than the print bed');
  });

  describe('bins whose floor text finds no room', () => {
    const id = designId('d1');
    const LABELS = ['Screws', 'M3', 'Washers', 'Washers'];
    const files = async (params: Partial<BinParams>, own: Partial<LayoutExportBridge> = {}) => {
      const base = request(id);
      const design = base.loaded[0].design;
      if (!design?.params) throw new Error('No design');
      const omits = ({ surfaceText, width }: BinParams) =>
        surfaceText?.floorText === 'M3' ? {} : { floorTextOmitted: true as const, width };
      const piece = { data: oneTriangleStl(), label: 'bin' };
      return exportLayoutFiles({
        ...base,
        loaded: [{ id, design: { ...design, params: { ...design.params, ...params } } }],
        layout: createTestLayout({
          name: 'Desk',
          bins: LABELS.map((label, i) =>
            createTestBin({ linkedDesignId: id, label, x: gridUnits(i) })
          ),
        }),
        bridge: bridge({
          exportBin: async (p: BinParams) => ({ ...(await stl()), ...omits(p) }),
          exportCombined: async (p: BinParams) => ({
            pieces: [piece],
            format: 'stl',
            ...omits(p),
          }),
          exportSplitBin: async (p: BinParams) => ({
            pieces: [{ ...piece, label: 'A1', col: 0, row: 0 }],
            ...omits(p),
          }),
          ...own,
        }),
      });
    };
    const follows = { surfaceText: { floorText: 'Own', floorTextFromBin: true } } as const;
    const lines = async (result: Awaited<ReturnType<typeof exportLayoutFiles>>) =>
      strFromU8((await zipFiles(result))['print-list.txt'])
        .split('\n')
        .filter((line) => line.includes('bins/'));

    it.each([
      ['whole', follows],
      ['with a lid', { ...follows, lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true } }],
      ['cut for the print bed', { ...follows, width: 8 }],
    ])('names them by their labels, and marks their lines: %s', async (_name, params) => {
      const result = await files(params);
      expect(result).toMatchObject({ kind: 'zip', floorTextOmitted: ['Screws', 'Washers'] });
      const list = await lines(result);
      expect(list).toHaveLength(3);
      for (const line of list) {
        expect(line.endsWith('(no room for the floor text)')).toBe(!line.includes('(M3)'));
      }
    });

    it('names the design when its own text is on every bin', async () => {
      expect(await files({ surfaceText: { floorText: 'Own' } })).toMatchObject({
        floorTextOmitted: ['Box'],
      });
    });

    it('names none when every text fits', async () => {
      const result = await files(follows, { exportBin: stl });
      expect(result).toMatchObject({ kind: 'zip', floorTextOmitted: [] });
      expect((await lines(result)).join()).not.toContain('floor text');
    });
  });

  it('gives nothing when no part and no baseplate come out', async () => {
    const id = designId('d1');
    const failing = bridge({ exportBaseplate: vi.fn(async () => Promise.reject(new Error('x'))) });
    const result = await exportLayoutFiles(
      request(id, { loaded: [{ id, design: null }], bridge: failing })
    );
    expect(result).toEqual({
      kind: 'nothing',
      failedItems: 0,
      crashedDesigns: [],
      engineCrashed: false,
      errors: [new Error('x')],
    });
  });

  describe('why files failed', () => {
    const HOLDER: AssemblyStructure = {
      kind: 'assembly',
      schemaVersion: 1,
      base: { floorThickness: 2 },
      mirrorAxis: 'x',
      parts: [],
    };
    const importedMesh = (name: string, triangleCount: number): ImportedMeshStructure => ({
      kind: 'importedMesh',
      heightUnits: 1,
      asset: { name, data: '', triangleCount, sizeMm: { x: 1, y: 1, z: 1 }, outlines: [] },
    });

    it('gives the error of each file that failed, and still ships the others', async () => {
      const [first, second] = [new Error('no solid'), new Error('no wire')];
      const exportItem = vi.fn(stl).mockRejectedValueOnce(first).mockRejectedValueOnce(second);

      const result = await exportLayoutFiles(
        itemRequest(
          { Pens: HOLDER, Bits: HOLDER, Keys: HOLDER },
          { bridge: bridge({ exportItem }) }
        )
      );

      expect(result).toMatchObject({ kind: 'zip', failedItems: 2, shippedParts: 1 });
      expect(result).toHaveProperty('errors', [first, second]);
    });

    it('gives none when no file failed', async () => {
      const result = await exportLayoutFiles(request(designId('d1')));
      expect(result).toHaveProperty('errors', []);
    });

    it('tells a stored mesh that is gone from one that is damaged', async () => {
      const result = await exportLayoutFiles(
        itemRequest(
          { Gone: importedMesh('Gone', 1), Damaged: importedMesh('Damaged', 0) },
          {
            resolveMeshAsset: async (entry) =>
              entry.name === 'Gone' ? null : { ...entry, data: '', outlines: [] },
          }
        )
      );

      expect(result).toMatchObject({ failedItems: 2 });
      expect(result).toHaveProperty('errors', [
        new Error('The stored mesh is missing'),
        new Error('Mesh decode failed: bad declared triangle count'),
      ]);
    });

    it('gives the error of the label plates, which the ZIP then leaves out', async () => {
      const failure = new Error('no glyph');
      const exportLabelPlates = vi.fn(stl).mockRejectedValue(failure);

      const result = await exportLayoutFiles(
        socketRequest({ bridge: bridge({ exportLabelPlates }) })
      );

      expect(result).toHaveProperty('errors', [failure]);
      const files = Object.keys(await zipFiles(result));
      expect(files.filter((name) => name.startsWith('labels/'))).toEqual([]);
    });

    describe('when the second of two label sheets fails', () => {
      const failure = new Error('no glyph');
      const box = async () => ({ data: boxStl(), fileName: 'x.stl', format: 'stl' as const });
      const failingRequest = (format: 'stl' | '3mf'): LayoutExportRequest =>
        socketRequest({
          format,
          labelSheets: 'perDesign',
          bridge: bridge({
            exportBin: vi.fn(box),
            exportLabelPlates: vi.fn(box).mockImplementationOnce(box).mockRejectedValue(failure),
            exportBaseplate: vi.fn(box),
          }),
        });

      it('ships the bins and the baseplate as STL, with no label sheet', async () => {
        const req = failingRequest('stl');
        const result = await exportLayoutFiles(req);

        expect(req.bridge.exportLabelPlates).toHaveBeenCalledTimes(2);
        expect(result).toMatchObject({ shippedParts: 2, baseplate: true, labelsFailed: true });
        expect(result).toHaveProperty('errors', [failure]);
        const files = await zipFiles(result);
        const names = Object.keys(files);
        expect(names.filter((name) => name.startsWith('bins/'))).toHaveLength(2);
        expect(names.filter((name) => name.startsWith('labels/'))).toEqual([]);
        expect(strFromU8(files['manifest.txt'])).not.toContain('labels/');
        expect(strFromU8(files['print-list.txt'])).not.toContain('plates_');
      });

      it('keeps the finished sheet out of the 3MF project file', async () => {
        const req = failingRequest('3mf');
        const result = await exportLayoutFiles(req);

        expect(req.bridge.exportLabelPlates).toHaveBeenCalledTimes(2);
        expect(result).toMatchObject({ shippedParts: 2, baseplate: true, labelsFailed: true });
        const files = await zipFiles(result);
        const model = strFromU8(unzipSync(files['desk.3mf'])['3D/3dmodel.model']);
        const names = [...model.matchAll(/<object [^>]*name="([^"]*)"/g)].map((m) => m[1]);
        expect(names.filter((name) => /^(Screws|Bits)_/.test(name))).toHaveLength(2);
        expect(names.filter((name) => name.includes('baseplate'))).not.toEqual([]);
        expect(names.filter((name) => name.includes('plates_'))).toEqual([]);
        expect(strFromU8(files['manifest.txt'])).not.toContain('labels/');
        expect(strFromU8(files['print-list.txt'])).not.toContain('plates_');
      });
    });

    it('does not say that label sheets failed when all came out', async () => {
      const result = await exportLayoutFiles(socketRequest({ labelSheets: 'perDesign' }));
      expect(result).toHaveProperty('labelsFailed', false);
    });

    it('gives the error of the baseplate', async () => {
      const failure = new Error('degenerate drawer');
      const result = await exportLayoutFiles(
        request(designId('d1'), {
          bridge: bridge({ exportBaseplate: vi.fn(stl).mockRejectedValue(failure) }),
        })
      );
      expect(result).toMatchObject({ kind: 'zip', baseplate: false });
      expect(result).toHaveProperty('errors', [failure]);
    });

    const exportColored = (
      count: number,
      colorsOf: (i: number) => Partial<BinParams['featureColors']>
    ): ReturnType<typeof exportLayoutFiles> => {
      const id = (i: number): DesignId => designId(`colors-${i}`);
      const base = request(id(0), {
        format: '3mf',
        bridge: bridge({
          exportBin: vi.fn(async () => ({
            data: boxStl(),
            fileName: 'x.stl',
            format: 'stl' as const,
            faceGroups: [{ tag: 0, start: 0, count: 1 }],
          })),
        }),
      });
      const { design } = base.loaded[0];
      if (!design?.params) throw new Error('No design');
      const { params } = design;
      const all = Array.from({ length: count }, (_, i) => i);

      return exportLayoutFiles({
        ...base,
        layout: createTestLayout({
          name: 'Desk',
          bins: all.map((i) =>
            createTestBin({ id: toBinId(`b${i}`), linkedDesignId: id(i), x: gridUnits(i) })
          ),
        }),
        loaded: all.map((i) => ({
          id: id(i),
          design: {
            ...design,
            id: id(i),
            name: `Box ${i}`,
            params: {
              ...params,
              featureColors: { ...params.featureColors, enabled: true, ...colorsOf(i) },
            },
          },
        })),
      });
    };
    const twoColors = (i: number) => ({ body: `#0000${i}0`, base: `#00${i}0ff` });

    it('gives the error of the 3MF project file', async () => {
      const result = await exportColored(9, twoColors);

      expect(result).toHaveProperty('errors', [expect.any(TooManyColorsError)]);
      expect(result).toMatchObject({
        kind: 'projectFailed',
        projectError: expect.any(TooManyColorsError),
      });
      expect(result).not.toHaveProperty('zip');
    });

    it('gives the color limit also when one design alone has too many colors', async () => {
      const cells = Object.fromEntries(
        Object.keys(DEFAULT_BIN_PARAMS.featureColors.lip.cells).map((cell, i) => [
          cell,
          `#${i.toString(16).repeat(6)}`,
        ])
      );
      const result = await exportColored(1, () => ({ lip: { corners: 4, bands: 4, cells } }));

      expect(result).toMatchObject({
        kind: 'projectFailed',
        projectError: expect.any(TooManyColorsError),
      });
    });

    it('gives no ZIP when the 3MF project file fails for another reason', async () => {
      const result = await exportColored(1, () => ({ body: 'blue', base: '#00ff00' }));

      const failure = new Error(
        '3MF color config: material 0 color "blue" is not in #RRGGBB or #RRGGBBAA format'
      );
      expect(result).toMatchObject({ kind: 'projectFailed', projectError: failure });
      expect(result).toHaveProperty('errors', [failure]);
      expect(result).not.toHaveProperty('zip');
    });

    it('ships a 3MF project file with 16 colors', async () => {
      const sharedColor = DEFAULT_BIN_PARAMS.featureColors.labelTab;
      const result = await exportColored(8, (i) =>
        i === 0 ? { ...twoColors(i), body: sharedColor } : twoColors(i)
      );

      expect(result).toMatchObject({ kind: 'zip', shippedParts: 8, errors: [] });
      expect(Object.keys(await zipFiles(result))).toContain('desk.3mf');
    });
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

  it('makes no plates for a bin that it cannot build', async () => {
    const id = designId('screws');
    const { params, ...rest } = socketDesign(id, 'Screws');
    const cols = 12;
    const compartments = {
      ...DEFAULT_BIN_PARAMS.compartments,
      cols,
      rows: 1,
      cells: Array.from({ length: cols }, (_, i) => i),
    };
    const design = { ...rest, params: { ...params, width: 4, depth: 3, compartments } };
    const bin = (binId: string, width: number, depth: number): Bin =>
      createTestBin({
        id: toBinId(binId),
        linkedDesignId: id,
        width: gridUnits(width),
        depth: gridUnits(depth),
      });
    const platesWith = async (bins: Bin[], gridUnitMmY: number): Promise<number> => {
      const layout = createTestLayout({ bins, gridUnitMm: mm(42), gridUnitMmY: mm(gridUnitMmY) });
      const req = socketRequest({ layout, loaded: [{ id, design }] });
      await exportLayoutFiles(req);
      return vi.mocked(req.bridge.exportLabelPlates).mock.calls.flatMap(([plates]) => plates)
        .length;
    };
    const asDesigned = bin('as-designed', 4, 3);
    const turned = bin('turned', 3, 4);

    const plates = await platesWith([asDesigned], 10);
    expect(plates).toBeGreaterThan(0);
    expect(await platesWith([asDesigned, turned], 42)).toBe(2 * plates);
    expect(await platesWith([asDesigned, turned], 10)).toBe(plates);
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

  it.each<[string, Partial<BinParams>, Partial<LayoutExportRequest>, 'bin' | 'lid' | null, string]>(
    [
      ['a whole bin', {}, {}, 'bin', 'meshFault'],
      ['a lid', { lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true } }, {}, 'lid', 'meshFault'],
      ['a split bin', { width: 11 }, {}, 'bin', 'meshFault'],
      ['a bin of a project file', {}, { format: '3mf' }, 'bin', 'meshFault'],
      ['a STEP file', {}, { format: 'step' }, 'bin', 'zip'],
      ['no part', {}, {}, null, 'zip'],
      ['an accepted part', {}, { stopAtFault: false }, 'bin', 'zip'],
    ]
  )('with a fault in the mesh of %s', async (_name, params, options, faulty, kind) => {
    const part = (label: string) => ({ label, data: boxStl({ open: label === faulty }) });
    const worker = bridge({
      exportBin: vi.fn(async () => part('bin')),
      exportCombined: vi.fn(async () => ({ pieces: [part('bin'), part('lid')], format: 'stl' })),
      exportSplitBin: vi.fn(async () => ({ pieces: [part('A1'), part('bin')] })),
    });
    const base = request(designId('d'), { bridge: worker, stopAtFault: true, ...options });
    const { design } = base.loaded[0];
    if (!design?.params) throw new Error('No design');
    const loaded = [
      { id: designId('d'), design: { ...design, params: { ...design.params, ...params } } },
    ];

    const result = await exportLayoutFiles({ ...base, loaded });

    expect(result.kind).toBe(kind);
    if (result.kind !== 'meshFault') return;
    expect(result.designs).toMatchObject([{ designName: 'Box', positions: [{ x: 0, y: 0 }] }]);
    expect(worker.exportBaseplate).not.toHaveBeenCalled();
  });

  describe('with one absent triangle in a sheet of label plates', () => {
    const box = async ({ open = false } = {}) => ({ data: boxStl({ open }), format: 'stl' });
    const openSheet = (overrides: Partial<LayoutExportRequest> = {}): LayoutExportRequest =>
      socketRequest({
        stopAtFault: true,
        bridge: bridge({
          exportBin: vi.fn(() => box()),
          exportLabelPlates: vi.fn(() => box({ open: true })),
        }),
        ...overrides,
      });

    it.each(['stl', '3mf'] as const)('stops a ZIP of %s', async (format) => {
      const req = openSheet({ format });
      const result = await exportLayoutFiles(req);
      expect(result).toEqual({ kind: 'meshFault', designs: [], labelPlates: true });
      expect(req.bridge.exportBaseplate).not.toHaveBeenCalled();
    });

    it('gives all files when accepted', async () => {
      const files = await zipFiles(await exportLayoutFiles(openSheet({ stopAtFault: false })));
      const names = Object.keys(files);
      expect(names).toContain('labels/label-plates_1.stl');
      expect(names.filter((name) => name.startsWith('bins/'))).toHaveLength(2);
      expect(names).toContain('baseplate/print-guide.txt');
    });

    it('accepts only the faults that the person saw, and names each fault when it stops', async () => {
      const open = vi.fn(() => box({ open: true }));
      const base = openSheet({ bridge: bridge({ exportBin: open, exportLabelPlates: open }) });
      const [first, second] = base.loaded.map(({ id }) => id);
      const accept = (designIds: DesignId[], labelPlates: boolean) =>
        exportLayoutFiles({ ...base, acceptedFaults: { designIds, labelPlates } });

      expect(await accept([first], true)).toMatchObject({
        kind: 'meshFault',
        designs: [{ designId: first }, { designId: second }],
        labelPlates: true,
      });
      expect((await accept([first, second], false)).kind).toBe('meshFault');
      expect((await accept([first, second], true)).kind).toBe('zip');
    });

    it('does not stop a ZIP of STEP files', async () => {
      expect((await exportLayoutFiles(openSheet({ format: 'step' }))).kind).toBe('zip');
    });

    it('names the bins with a fault too', async () => {
      const open = vi.fn(() => box({ open: true }));
      const result = await exportLayoutFiles(
        openSheet({ bridge: bridge({ exportBin: open, exportLabelPlates: open }) })
      );
      expect(result).toMatchObject({
        kind: 'meshFault',
        designs: [{ designName: 'Screws' }, { designName: 'Bits' }],
        labelPlates: true,
      });
    });
  });

  describe('when the engine crashes', () => {
    const crash = (): Error => new WorkerRequestError('Geometry kernel crashed', 'KERNEL_CRASHED');

    /** One bin of each design, side by side. */
    function designs(
      all: Readonly<Record<string, Partial<BinParams>>>,
      overrides: Partial<LayoutExportRequest> = {}
    ): LayoutExportRequest {
      const names = Object.keys(all);
      const base = request(designId(names[0]), overrides);
      const { design } = base.loaded[0];
      if (!design?.params) throw new Error('No design');
      const { params } = design;
      return {
        ...base,
        layout: createTestLayout({
          name: 'Desk',
          bins: names.map((name, i) =>
            createTestBin({
              id: toBinId(name),
              linkedDesignId: designId(name),
              x: gridUnits(i),
            })
          ),
        }),
        loaded: names.map((name) => ({
          id: designId(name),
          design: { ...design, id: designId(name), name, params: { ...params, ...all[name] } },
        })),
      };
    }

    /** Fails with a crash the first `times` that it builds a bin `width` wide. */
    function crashing<T>(width: number, times: number, build: () => Promise<T>) {
      let left = times;
      return vi.fn(async (params: BinParams): Promise<T> => {
        if (params.width === width && left-- > 0) throw crash();
        return build();
      });
    }

    function poolOf(workers: readonly LayoutExportBridge[]): WorkerPool {
      return {
        isDestroyed: false,
        size: workers.length,
        onEachWorker: async (work: (worker: LayoutExportBridge) => Promise<void>) => {
          const settled = await Promise.allSettled(workers.map(work));
          for (const s of settled) if (s.status === 'rejected') throw s.reason;
        },
        exportBaseplates: async (pieces: readonly unknown[]) =>
          pieces.map((_, index) => ({ index, data: oneTriangleStl() })),
      } as unknown as WorkerPool;
    }

    const LID = { ...DEFAULT_BIN_PARAMS.lid, enabled: true };
    const combined = async () => ({
      pieces: [
        { label: 'bin', data: triangleStl(), fileName: 'bin.stl' },
        { label: 'lid', data: triangleStl(), fileName: 'lid.stl' },
      ],
      format: 'stl' as const,
    });
    const split = async () => ({
      pieces: ['A1', 'B1'].map((label, col) => ({ label, data: triangleStl(), col, row: 0 })),
    });

    it('builds a bin again, on the one worker or in the pool', async () => {
      const bins = { Box: {}, Tray: { width: 2 }, Tub: { width: 3 } };
      const names = ['bins/Box_1x1x6.stl', 'bins/Tray_2x1x6.stl', 'bins/Tub_3x1x6.stl'];

      const alone = bridge({ exportBin: crashing(2, 1, stl) });
      const one = await exportLayoutFiles(designs(bins, { bridge: alone }));
      expect(Object.keys(await zipFiles(one))).toEqual(expect.arrayContaining(names));
      expect(one).toMatchObject({ shippedParts: 3, crashedDesigns: [] });
      expect(alone.exportBin).toHaveBeenCalledTimes(4);

      const exportBin = crashing(2, 1, stl);
      const pool = poolOf([bridge({ exportBin }), bridge({ exportBin })]);
      const idle = bridge();
      const many = await exportLayoutFiles(designs(bins, { bridge: idle, pool }));
      expect(Object.keys(await zipFiles(many))).toEqual(expect.arrayContaining(names));
      expect(many).toMatchObject({ shippedParts: 3, crashedDesigns: [] });
      expect(exportBin).toHaveBeenCalledTimes(4);
      expect(idle.exportBin).not.toHaveBeenCalled();
    });

    it('builds a cut bin again, and has the bridge do so for a lidded bin', async () => {
      const worker = bridge({
        exportCombined: vi.fn(combined),
        exportSplitBin: vi.fn(split).mockRejectedValueOnce(crash()),
      });
      const req = designs({ Box: { lid: LID }, Wide: { width: 11 } }, { bridge: worker });

      const names = Object.keys(await zipFiles(await exportLayoutFiles(req)));

      expect(names).toEqual(
        expect.arrayContaining([
          'bins/Box_1x1x6.stl',
          'bins/Box_1x1x6_lid.stl',
          'bins/Wide_11x1x6/A1.stl',
          'bins/Wide_11x1x6/B1.stl',
        ])
      );
      expect(worker.exportCombined).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ lid: LID }),
        'stl',
        expect.objectContaining({ bedFit: expect.anything(), rerunAfterCrash: true })
      );
      expect(worker.exportSplitBin).toHaveBeenCalledTimes(2);
    });

    it('makes the label plates and the baseplate again', async () => {
      const exportLabelPlates = vi.fn(stl).mockRejectedValueOnce(crash());
      const exportBaseplate = vi.fn(stl).mockRejectedValueOnce(crash());
      const req = socketRequest({ bridge: bridge({ exportLabelPlates, exportBaseplate }) });

      const result = await exportLayoutFiles(req);

      expect(Object.keys(await zipFiles(result))).toContain('labels/label-plates_1.stl');
      expect(result).toMatchObject({ baseplate: true });
    });

    it('leaves out a bin that crashes twice, and names its design', async () => {
      const exportBin = crashing(2, 2, stl);
      const pool = poolOf([bridge({ exportBin }), bridge({ exportBin })]);
      const req = designs(
        { Box: {}, Tray: { width: 2 }, Shelf: { width: 4, lid: LID }, Wide: { width: 11 } },
        {
          pool,
          bridge: bridge({
            exportCombined: crashing(4, 1, combined),
            exportSplitBin: crashing(11, 2, split),
          }),
        }
      );
      const progress: number[] = [];

      const result = await exportLayoutFiles({
        ...req,
        onProgress: (p) => p?.phase === 'bins' && progress.push(p.current),
      });

      expect(result).toMatchObject({
        shippedParts: 1,
        failedItems: 0,
        crashedDesigns: [
          { designName: 'Tray', widthUnits: 2, positions: [{ x: 1, y: 0 }] },
          { designName: 'Shelf', widthUnits: 4, positions: [{ x: 2, y: 0 }] },
          { designName: 'Wide', widthUnits: 11, positions: [{ x: 3, y: 0 }] },
        ],
        baseplate: true,
      });
      const files = await zipFiles(result);
      expect(Object.keys(files).filter((name) => name.startsWith('bins/'))).toEqual([
        'bins/Box_1x1x6.stl',
      ]);
      const manifest = strFromU8(files['manifest.txt']);
      expect(manifest).toContain('Bins:     1 (1 unique design)');
      expect(manifest).toContain('1 bin of Tray skipped (the 3D engine crashed): grid (1, 0).');
      expect(strFromU8(files['print-list.txt'])).not.toContain('Tray');
      expect(progress.at(-1)).toBe(4);
    });

    it('gives the crash of each bin that it leaves out', async () => {
      const result = await exportLayoutFiles(
        designs(
          { Box: {}, Tray: { width: 2 }, Wide: { width: 11 } },
          {
            bridge: bridge({
              exportBin: crashing(2, 2, stl),
              exportSplitBin: crashing(11, 2, split),
            }),
          }
        )
      );
      expect(result).toMatchObject({ kind: 'zip', shippedParts: 1 });
      expect(result).toHaveProperty('errors', [crash(), crash()]);
    });

    it('counts only the bins in the ZIP in the totals', async () => {
      const total = async (req: LayoutExportRequest): Promise<string | undefined> => {
        const files = await zipFiles(await exportLayoutFiles(req));
        return /Estimated total: .*/.exec(strFromU8(files['manifest.txt']))?.[0];
      };
      const both = { Box: {}, Tray: { width: 4 } };

      const boxOnly = await total(designs({ Box: {} }));
      const crashed = { bridge: bridge({ exportBin: crashing(4, 2, stl) }) };

      expect(boxOnly).toMatch(/~[1-9]\d* g/);
      expect(await total(designs(both, crashed))).toBe(boxOnly);
      expect(await total(designs(both))).not.toBe(boxOnly);
    });

    it('keeps two designs with one name apart, and counts the bins of each', async () => {
      const req = designs(
        { a: { width: 2 }, b: { width: 3 } },
        { bridge: bridge({ exportBin: vi.fn(stl).mockRejectedValue(crash()) }) }
      );
      const { layout } = req;
      const second = createTestBin({
        id: toBinId('a2'),
        linkedDesignId: designId('a'),
        x: gridUnits(5),
        y: gridUnits(1),
      });

      const result = await exportLayoutFiles({
        ...req,
        layout: { ...layout, bins: [...layout.bins, second] },
        loaded: req.loaded.map(({ id, design }) => ({
          id,
          design: design && { ...design, name: 'Tray' },
        })),
      });

      expect(result).toMatchObject({
        shippedParts: 0,
        crashedDesigns: [
          { designName: 'Tray', widthUnits: 2, depthUnits: 1, heightUnits: 6 },
          { designName: 'Tray', widthUnits: 3, depthUnits: 1, heightUnits: 6 },
        ],
      });
      const manifest = strFromU8((await zipFiles(result))['manifest.txt']);
      expect(manifest).toContain(
        '2 bins of Tray skipped (the 3D engine crashed): grid (0, 0), (5, 1).'
      );
      expect(manifest).toContain('1 bin of Tray skipped (the 3D engine crashed): grid (1, 0).');
    });

    /** The captions of the plates that `worker` made, over all the sheets. */
    const captions = ({ exportLabelPlates }: LayoutExportBridge): string[] =>
      vi.mocked(exportLabelPlates).mock.calls.flatMap(([plates]) => plates.map((p) => p.text));

    it('leaves out the label plates of a bin that it leaves out', async () => {
      const worker = bridge({
        exportBin: vi.fn(stl).mockRejectedValueOnce(crash()).mockRejectedValueOnce(crash()),
        exportLabelPlates: vi.fn(stl),
      });

      const files = await zipFiles(await exportLayoutFiles(socketRequest({ bridge: worker })));

      expect(Object.keys(files).filter((name) => name.startsWith('bins/'))).toEqual([
        expect.stringContaining('Bits'),
      ]);
      expect(captions(worker)).toEqual(['Bits A', 'Bits B']);
      expect(strFromU8(files['manifest.txt'])).not.toContain('Design: Screws');
      expect(strFromU8(files['print-list.txt'])).not.toContain('screws');
    });

    it('keeps the plates of a bin that shipped when another bin of its design crashed', async () => {
      const worker = bridge({
        exportBin: vi.fn(async (params: BinParams) => {
          if (params.overhang?.right === 6) throw crash();
          return stl();
        }),
        exportLabelPlates: vi.fn(stl),
      });
      const req = socketRequest({ bridge: worker });
      const [screws] = req.layout.bins;
      const extended = createTestBin({
        id: toBinId('extended'),
        linkedDesignId: screws.linkedDesignId,
        x: gridUnits(4),
        overhang: { left: 0, right: 6, front: 0, back: 0 },
      });

      const result = await exportLayoutFiles({
        ...req,
        layout: { ...req.layout, bins: [screws, extended] },
      });

      expect(result).toMatchObject({
        shippedParts: 1,
        crashedDesigns: [{ designName: 'Screws', positions: [{ x: 4, y: 0 }] }],
      });
      expect(captions(worker)).toEqual(['Screws A', 'Screws B']);
    });

    it('leaves out the plates of a knife rest with its block', async () => {
      const worker = bridge({
        exportBin: vi.fn(stl).mockRejectedValue(crash()),
        exportLabelPlates: vi.fn(stl),
      });
      const req = socketRequest({ bridge: worker });
      const [screws] = req.layout.bins;
      const rest = createTestBin({
        id: toBinId('rest'),
        linkedDesignId: screws.linkedDesignId,
        x: gridUnits(4),
      });

      await exportLayoutFiles({
        ...req,
        layout: {
          ...req.layout,
          bins: [
            { ...screws, pairId: 'pair', pairRole: 'block' },
            { ...rest, pairId: 'pair', pairRole: 'rest' },
          ],
        },
      });

      expect(captions(worker)).toEqual([]);
    });

    it('still stops on any other failure of a bin', async () => {
      const failure = new WorkerRequestError('no wire', 'BREP_BOOLEAN_FAILED');
      const exportBin = vi.fn(stl).mockRejectedValue(failure);

      await expect(
        exportLayoutFiles(designs({ Box: {} }, { bridge: bridge({ exportBin }) }))
      ).rejects.toBe(failure);
      expect(exportBin).toHaveBeenCalledTimes(1);
    });

    it('takes no more bins in the pool after such a failure', async () => {
      const failure = new WorkerRequestError('no wire', 'BREP_BOOLEAN_FAILED');
      const exportBin = vi.fn(stl).mockRejectedValueOnce(failure);
      const pool = poolOf([bridge({ exportBin }), bridge({ exportBin })]);
      const bins = Object.fromEntries([1, 2, 3, 4, 5].map((width) => [`w${width}`, { width }]));

      await expect(exportLayoutFiles(designs(bins, { pool }))).rejects.toBe(failure);
      expect(exportBin).toHaveBeenCalledTimes(2);
    });
  });
});
