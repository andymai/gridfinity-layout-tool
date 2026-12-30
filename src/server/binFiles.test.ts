/**
 * The server's print files against the worker's, with the real kernel, which
 * the server loads from files as it does in its function.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { TooManyColorsError } from '@/shared/generation/export';
import type { BinParams } from '@/shared/types/bin';
import { buildBinDownloadPayload } from '@/features/bin-designer/utils/binDownloadHelpers';
import {
  DEFAULT_EXPORT_FILE_NAME_CONFIG,
  generateFileName,
} from '@/features/bin-designer/utils/fileNaming';
import { exportBin } from '@/features/generation/worker/generators/binGenerator';
import type * as WorkerContext from '@/features/generation/worker/handlers/workerContext';
import { handleExportCombined } from '@/features/generation/worker/handlers/exportHandler';
import { runBaseplateSetup } from '@/agent/tools/baseplateSetup';
import { baseplateSetupInput } from '@/agent/contract';
import type { Bin, Layout } from '@/core/types';
import { designId, gridUnits, heightUnits, mm } from '@/core/types';
import {
  LAYOUT_FILE_BIN_FILES_MAX,
  LAYOUT_FILE_LABEL_PLATES_MAX,
} from '@/shared/plan/layoutPrintFiles';
import { STAGING_ID } from '@/core/constants';
import { countLabelPlates } from '@/features/bin-designer/domain';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import {
  designForFiles,
  layoutExportForFiles,
  layoutForFiles,
  makeBaseplateFile,
  makeBinFile,
  makeLayoutFile,
} from './binFiles';
import type { BinDesign } from './binFiles';

const workerResult = vi.hoisted(() => ({ current: null as unknown }));

// The fonts are the ones makeBinFile loaded; the worker's loader fetches Vite assets.
vi.mock('@/features/generation/worker/wasmInstantiator', () => ({
  ensureDesignFonts: vi.fn(async () => undefined),
  ensureFontsLoaded: vi.fn(async () => undefined),
}));

vi.mock('@/features/generation/worker/handlers/workerContext', async (importOriginal) => ({
  ...(await importOriginal<typeof WorkerContext>()),
  runExport: vi.fn(async (_requestId: string, _type: string, build: () => Promise<unknown>) => {
    workerResult.current = await build();
  }),
  reportProgress: vi.fn(),
}));

const TIMEOUT = 120_000;

function designFile(params: BinParams, name: string): string {
  return JSON.stringify({ type: 'gridfinity-bin-design', version: '1.0', name, params });
}

function loaded(params: BinParams, name: string): BinDesign {
  const design = designForFiles(designFile(params, name));
  if (!design.ok) throw new Error(design.error.reason);
  return design.value;
}

const MAGNET_BIN: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 3,
  height: 6,
  base: { ...DEFAULT_BIN_PARAMS.base, style: 'magnet' },
};

const stlTriangles = (data: Uint8Array): number =>
  new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(80, true);

describe('makeBinFile', () => {
  let magnet: BinDesign;
  beforeAll(() => {
    magnet = loaded(MAGNET_BIN, 'Magnet bin');
  });

  it(
    'makes the STL that exportBin makes for the same design',
    async () => {
      const file = await makeBinFile(magnet, 'stl');
      const direct = await exportBin(magnet.params, 'stl');
      expect(file.fileName).toBe(
        generateFileName(magnet.params, 'stl', DEFAULT_EXPORT_FILE_NAME_CONFIG, 'Magnet bin')
      );
      expect(stlTriangles(file.data)).toBeGreaterThan(0);
      expect(stlTriangles(file.data)).toBe(stlTriangles(new Uint8Array(direct.data)));
    },
    TIMEOUT
  );

  it(
    'makes a STEP file of one solid',
    async () => {
      const file = await makeBinFile(magnet, 'step');
      const text = new TextDecoder().decode(file.data);
      expect(file.fileName.endsWith('.step')).toBe(true);
      expect(text.startsWith('ISO-10303-21')).toBe(true);
      expect(text.match(/MANIFOLD_SOLID_BREP/g)).toHaveLength(1);
    },
    TIMEOUT
  );

  it(
    'makes a 3MF file: a ZIP that holds the model',
    async () => {
      const file = await makeBinFile(magnet, '3mf');
      expect(file.fileName.endsWith('.3mf')).toBe(true);
      expect(file.contentType).toBe('model/3mf');
      const entries = unzipSync(file.data);
      expect(Object.keys(entries)).toContain('3D/3dmodel.model');
      const model = new TextDecoder().decode(entries['3D/3dmodel.model']);
      expect(model.match(/<object /g)).toHaveLength(1);
    },
    TIMEOUT
  );

  it(
    'gives a design with dividers the pieces of the worker combined export',
    async () => {
      const slotted = loaded({ ...MAGNET_BIN, style: 'slotted' }, 'Slotted bin');
      const file = await makeBinFile(slotted, 'stl');

      await handleExportCombined({
        type: 'EXPORT_COMBINED',
        payload: { params: slotted.params, requestId: 'r1', format: 'stl' },
      });
      const fileName = generateFileName(
        slotted.params,
        'stl',
        DEFAULT_EXPORT_FILE_NAME_CONFIG,
        'Slotted bin'
      );
      const worker = buildBinDownloadPayload(
        'stl',
        workerResult.current as Parameters<typeof buildBinDownloadPayload>[1],
        slotted.params,
        fileName,
        null
      );

      expect(file.fileName).toBe(worker.downloadName);
      expect(file.contentType).toBe('application/zip');
      const ours = unzipSync(file.data);
      const theirs = unzipSync(new Uint8Array(await worker.blob.arrayBuffer()));
      expect(Object.keys(ours).length).toBeGreaterThan(1);
      expect(Object.keys(ours)).toEqual(Object.keys(theirs));
      for (const name of Object.keys(ours)) {
        expect(stlTriangles(ours[name]), name).toBe(stlTriangles(theirs[name]));
      }
    },
    TIMEOUT
  );
});

describe('designForFiles', () => {
  it('refuses a design with an STL imprint', () => {
    const params = {
      ...MAGNET_BIN,
      cutouts: [{ ...({} as object), id: 'm1', shape: 'mesh', meshId: 'x' }],
    } as unknown as BinParams;
    const design = designForFiles(designFile(params, 'Imprint'));
    expect(design.ok).toBe(false);
    if (!design.ok) expect(design.error.kind).toBe('imprint');
  });

  it('refuses a design that fails the designer rules, with the reason', () => {
    const design = designForFiles(designFile({ ...MAGNET_BIN, width: 0 }, 'Too small'));
    expect(design.ok).toBe(false);
    if (!design.ok) expect(design.error.reason).not.toBe('');
  });
});

/** The layout that baseplate_setup sends for a print file, as the link endpoint reads it. */
async function setupLayout(input: unknown): Promise<{ layout: Layout; pieces: number }> {
  let sent = '';
  const run = await runBaseplateSetup(baseplateSetupInput.parse(input), {
    origin: 'https://example.test',
    printFileLink: async (file) => {
      sent = file;
      return 'https://example.test/api/bin-files/1';
    },
  });
  if (run.isError || run.data === undefined) throw new Error(run.content);
  const layout = layoutForFiles(sent);
  if (!layout.ok) throw new Error(layout.error.reason);
  return { layout: layout.value, pieces: run.data.pieces.length };
}

describe('makeBaseplateFile', () => {
  it(
    'makes one STL for a plate that prints in one piece',
    async () => {
      const { layout, pieces } = await setupLayout({
        grid: { width: 3, depth: 2 },
        exportFormat: 'stl',
      });
      expect(pieces).toBe(0);
      const file = await makeBaseplateFile(layout, 'stl');
      expect(file.contentType).toBe('model/stl');
      expect(file.fileName).toMatch(/^gridfinity-baseplate-3x2.*\.stl$/);
      expect(stlTriangles(file.data)).toBeGreaterThan(0);
    },
    TIMEOUT
  );

  it(
    'makes a ZIP of the pieces and the print guide for a plate split for the bed',
    async () => {
      const { layout, pieces } = await setupLayout({
        grid: { width: 6, depth: 2 },
        bed: { width: 150, unit: 'mm' },
        exportFormat: 'stl',
      });
      expect(pieces).toBeGreaterThan(1);
      const file = await makeBaseplateFile(layout, 'stl');
      expect(file.contentType).toBe('application/zip');
      expect(file.fileName.endsWith('.zip')).toBe(true);
      const entries = unzipSync(file.data);
      const stls = Object.keys(entries).filter((name) => name.endsWith('.stl'));
      expect(stls).toHaveLength(pieces);
      for (const name of stls) expect(stlTriangles(entries[name]), name).toBeGreaterThan(0);
      expect(Object.keys(entries)).toContain('print-guide.txt');
    },
    TIMEOUT
  );
});

describe('layoutForFiles', () => {
  it('refuses a file that is not JSON, and a layout that the app does not import', () => {
    const notJson = layoutForFiles('{');
    expect(notJson.ok).toBe(false);
    const empty = layoutForFiles('{}');
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.error.reason).toContain('Missing version');
  });

  it('completes the baseplate settings of a file as the app does', () => {
    const baseplateParams = { paddingLeft: 0, stackPrint: { enabled: true, copies: 2 } };
    const layout = layoutForFiles(JSON.stringify({ ...createTestLayout(), baseplateParams }));
    const stackPrint = layout.ok ? layout.value.baseplateParams?.stackPrint : undefined;
    expect(stackPrint).toEqual({ enabled: true, copies: 2, gapMm: expect.any(Number) });
  });
});

/** A layout file as "export with designs" writes it: two bins of one design and a bin of none. */
function layoutFile(designs: readonly { id: string; name: string; params: unknown }[]): string {
  const layout = createTestLayout({
    name: 'Desk drawer',
    drawer: { width: gridUnits(3), depth: gridUnits(2), height: heightUnits(6) },
    bins: [
      createTestBin({ x: gridUnits(0), y: gridUnits(0), linkedDesignId: designId('d1') }),
      createTestBin({ x: gridUnits(1), y: gridUnits(0), linkedDesignId: designId('d1') }),
      createTestBin({ x: gridUnits(2), y: gridUnits(0) }),
    ],
  });
  return JSON.stringify({ ...layout, linkedDesigns: designs });
}

const SMALL_BIN = { ...DEFAULT_BIN_PARAMS, width: 1, depth: 1, height: 3 };
const CAPTIONED_BIN = {
  ...SMALL_BIN,
  label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'text' },
};
const SOCKET_BIN: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 1,
  height: 3,
  label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, mode: 'socket', depth: 14 },
  compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells: [0, 1] },
};

/** How many bin files the export makes, where a bin that cannot be built gets none. */
function binFilesOf(file: object): number {
  const result = layoutExportForFiles(JSON.stringify(file));
  if (!result.ok) throw new Error(result.error.reason);
  expect(result.value.loaded[0].design).not.toBeNull();
  return result.value.binFiles;
}

describe('layoutExportForFiles', () => {
  it('reads each linked design as the designer would, and a missing or refused one as null', () => {
    const read = layoutExportForFiles(
      layoutFile([
        { id: 'd1', name: 'Cup', params: SMALL_BIN },
        { id: 'd9', name: 'Unused', params: SMALL_BIN },
      ])
    );
    if (!read.ok) throw new Error(read.error.reason);
    expect(read.value.loaded.map(({ id, design }) => [id, design?.name])).toEqual([['d1', 'Cup']]);

    const refused = layoutExportForFiles(
      layoutFile([{ id: 'd1', name: 'Cup', params: { ...SMALL_BIN, width: 0 } }])
    );
    if (!refused.ok) throw new Error(refused.error.reason);
    expect(refused.value.loaded).toEqual([{ id: 'd1', design: null }]);
    expect(layoutExportForFiles(layoutFile([])).ok).toBe(true);
  });

  it('refuses a layout that the app does not import', () => {
    const read = layoutExportForFiles('{"linkedDesigns": []}');
    expect(read.ok).toBe(false);
  });

  it('refuses units that the app cannot set, which would size what the server builds', () => {
    const file = JSON.parse(layoutFile([{ id: 'd1', name: 'Cup', params: SMALL_BIN }])) as object;
    expect(layoutExportForFiles(JSON.stringify({ ...file, gridUnitMm: 1e9 })).ok).toBe(false);
    expect(layoutExportForFiles(JSON.stringify({ ...file, heightUnitMm: 1e9 })).ok).toBe(false);
  });

  it("checks a design in the layout's units, not only in those it was saved with", () => {
    const split = {
      ...SMALL_BIN,
      compartments: {
        ...SMALL_BIN.compartments,
        cols: 4,
        rows: 1,
        cells: [0, 1, 2, 3],
      },
    };
    const file = JSON.parse(layoutFile([{ id: 'd1', name: 'Split', params: split }])) as object;
    expect(binFilesOf({ ...file })).toBe(1);
    expect(binFilesOf({ ...file, gridUnitMm: 30 })).toBe(1);
    expect(binFilesOf({ ...file, gridUnitMm: 8 })).toBe(0);
  });

  it('refuses a hollow bin that the grid unit leaves no cavity in, and says why', () => {
    const file = JSON.parse(
      layoutFile([{ id: 'd1', name: 'Cup', params: { ...SMALL_BIN, wallThickness: 2.4 } }])
    ) as object;
    expect(binFilesOf({ ...file, gridUnitMm: 8 })).toBe(1);
    expect(binFilesOf({ ...file, gridUnitMm: 5 })).toBe(0);
  });

  it('takes a bin whose overhang makes room for its compartments', () => {
    const split = {
      ...SMALL_BIN,
      compartments: { ...SMALL_BIN.compartments, cols: 3, rows: 1, cells: [0, 1, 2] },
    };
    const wide = { ...split, overhang: { left: 4, right: 4, front: 0, back: 0 } };
    const at = (params: object): number =>
      binFilesOf({
        ...(JSON.parse(layoutFile([{ id: 'd1', name: 'Split', params }])) as object),
        gridUnitMm: 10,
      });
    expect(at(split)).toBe(0);
    expect(at(wide)).toBe(1);
  });

  it('takes a bin that reaches into the drawer margin far enough for its compartments', () => {
    const split = {
      ...SMALL_BIN,
      compartments: { ...SMALL_BIN.compartments, cols: 3, rows: 1, cells: [0, 1, 2] },
    };
    const wide = { enabled: true, left: 4, right: 4, front: 0, back: 0 };
    const layoutWith = (bins: readonly Bin[]) => ({
      ...createTestLayout({
        drawer: { width: gridUnits(3), depth: gridUnits(1), height: heightUnits(6) },
        gridUnitMm: mm(10),
        bins: [...bins],
      }),
      linkedDesigns: [{ id: 'd1', name: 'Split', params: split }],
    });
    const plain = createTestBin({ x: gridUnits(1), linkedDesignId: designId('d1') });
    const reaching = createTestBin({ overhang: wide, linkedDesignId: designId('d1') });
    expect(binFilesOf(layoutWith([reaching]))).toBe(1);
    expect(binFilesOf(layoutWith([plain]))).toBe(0);
    expect(binFilesOf(layoutWith([reaching, plain]))).toBe(1);
  });

  it("refuses a bin too short for its base at the layout's height unit", () => {
    const file = JSON.parse(layoutFile([{ id: 'd1', name: 'Low', params: SMALL_BIN }])) as object;
    const short = { ...SMALL_BIN, height: 2 };
    const low = JSON.parse(layoutFile([{ id: 'd1', name: 'Low', params: short }])) as object;
    expect(binFilesOf({ ...file, heightUnitMm: 3 })).toBe(1);
    expect(binFilesOf({ ...low, heightUnitMm: 4 })).toBe(1);
    expect(binFilesOf({ ...low, heightUnitMm: 3 })).toBe(0);
  });

  it('checks a design the way that each of its bins stands', () => {
    const long = {
      ...SMALL_BIN,
      width: 2,
      compartments: { ...SMALL_BIN.compartments, cols: 5, rows: 1, cells: [0, 1, 2, 3, 4] },
    };
    const layoutWith = (pitch: readonly [number, number], bins: readonly Bin[]) => ({
      ...createTestLayout({
        drawer: { width: gridUnits(4), depth: gridUnits(4), height: heightUnits(6) },
        gridUnitMm: mm(pitch[0]),
        gridUnitMmY: mm(pitch[1]),
        bins: [...bins],
      }),
      linkedDesigns: [{ id: 'd1', name: 'Long', params: long }],
    });
    const asDesigned = createTestBin({ width: gridUnits(2), linkedDesignId: designId('d1') });
    const turned = createTestBin({
      x: gridUnits(2),
      depth: gridUnits(2),
      linkedDesignId: designId('d1'),
    });
    expect(binFilesOf(layoutWith([42, 8], [asDesigned]))).toBe(1);
    expect(binFilesOf(layoutWith([42, 8], [asDesigned, turned]))).toBe(1);
    expect(binFilesOf(layoutWith([8, 42], [turned]))).toBe(1);
    expect(binFilesOf(layoutWith([8, 42], [asDesigned, turned]))).toBe(1);
    // A knife rest has its block's design, and a footprint of its own.
    expect(binFilesOf(layoutWith([42, 8], [asDesigned, { ...turned, pairRole: 'rest' }]))).toBe(1);
  });

  it('refuses a layout whose export makes more bin files than one link makes', () => {
    // One design, but its label tab prints each bin's own caption: a file for each bin.
    const count = LAYOUT_FILE_BIN_FILES_MAX + 1;
    const captioned = Array.from({ length: count }, (_, i) =>
      createTestBin({
        x: gridUnits(i % 3),
        y: gridUnits(Math.floor(i / 3)),
        label: `Drawer ${i}`,
        linkedDesignId: designId('d1'),
      })
    );
    const layout = createTestLayout({
      drawer: { width: gridUnits(3), depth: gridUnits(6), height: heightUnits(6) },
      bins: captioned,
    });
    const linkedDesigns = [{ id: 'd1', name: 'Tagged', params: CAPTIONED_BIN }];
    const read = layoutExportForFiles(JSON.stringify({ ...layout, linkedDesigns }));
    expect(read.ok ? null : read.error.reason).toBe(
      `The layout export makes ${count} bin files, and one print file link makes ${LAYOUT_FILE_BIN_FILES_MAX} at most.`
    );
    const fewer = { ...layout, bins: captioned.slice(0, 2), linkedDesigns };
    const ok = layoutExportForFiles(JSON.stringify(fewer));
    expect(ok.ok ? ok.value.binFiles : null).toBe(2);
  });

  it('refuses a layout whose label plates pass the limit, with one bin file for all', () => {
    // Socket plates repeat for each placed bin, stashed ones too, but the bins share a file.
    const perBin = countLabelPlates(
      createTestLayout({ bins: [createTestBin({ linkedDesignId: designId('d1') })] }),
      () => SOCKET_BIN,
      0.4
    );
    expect(perBin).toBeGreaterThan(1);
    const count = Math.floor(LAYOUT_FILE_LABEL_PLATES_MAX / perBin) + 1;
    const stashed = Array.from({ length: count }, () =>
      createTestBin({ layerId: STAGING_ID, linkedDesignId: designId('d1') })
    );
    const layout = createTestLayout({ bins: stashed });
    const linkedDesigns = [{ id: 'd1', name: 'Sockets', params: SOCKET_BIN }];
    const read = layoutExportForFiles(JSON.stringify({ ...layout, linkedDesigns }));
    expect(read.ok ? null : read.error.reason).toBe(
      `The layout export makes ${count * perBin} label plates, and one print file link makes ${LAYOUT_FILE_LABEL_PLATES_MAX} at most.`
    );
    const fewer = { ...layout, bins: stashed.slice(0, count - 1), linkedDesigns };
    const ok = layoutExportForFiles(JSON.stringify(fewer));
    expect(ok.ok ? ok.value.binFiles : null).toBe(1);
  });
});

describe('makeLayoutFile', () => {
  it(
    'makes the ZIP of the layout export: the linked bins, the baseplate and the manifest',
    async () => {
      const read = layoutExportForFiles(layoutFile([{ id: 'd1', name: 'Cup', params: SMALL_BIN }]));
      if (!read.ok) throw new Error(read.error.reason);
      const file = await makeLayoutFile(read.value, 'stl');
      expect(file.fileName).toBe('Desk-drawer.zip');
      expect(file.contentType).toBe('application/zip');
      const entries = unzipSync(file.data);
      const names = Object.keys(entries);
      expect(names).toContain('manifest.txt');
      const bins = names.filter((name) => name.startsWith('bins/') && name.endsWith('.stl'));
      expect(bins).toHaveLength(1);
      expect(names.some((name) => name.startsWith('baseplate/') && name.endsWith('.stl'))).toBe(
        true
      );
      for (const name of names.filter((n) => n.endsWith('.stl'))) {
        expect(stlTriangles(entries[name]), name).toBeGreaterThan(0);
      }
    },
    TIMEOUT
  );

  it(
    'gives each bin its own label on a floor that follows it, and one file for two alike',
    async () => {
      const surfaceText = { floorText: 'Own', floorTextFromBin: true } as const;
      const labels = ['M3', 'M4', 'M3', '', 'Phillips pan head stainless steel'];
      const layout = createTestLayout({
        name: 'Desk drawer',
        drawer: { width: gridUnits(5), depth: gridUnits(1), height: heightUnits(6) },
        bins: labels.map((label, i) =>
          createTestBin({ x: gridUnits(i), y: gridUnits(0), linkedDesignId: designId('d1'), label })
        ),
      });
      const linkedDesigns = [{ id: 'd1', name: 'Cup', params: { ...SMALL_BIN, surfaceText } }];
      const read = layoutExportForFiles(JSON.stringify({ ...layout, linkedDesigns }));
      if (!read.ok) throw new Error(read.error.reason);
      const entries = unzipSync((await makeLayoutFile(read.value, 'stl')).data);
      const bins = Object.keys(entries).filter((name) => name.startsWith('bins/'));
      const named = (part: string): string => {
        const [found, ...more] = bins.filter((name) => name.includes(part));
        expect(more).toEqual([]);
        return found;
      };
      expect(bins).toHaveLength(4);
      const [m3, m4] = [named('(M3) x2'), named('(M4)')];
      expect(Buffer.from(entries[m3]).equals(Buffer.from(entries[m4]))).toBe(false);
      const list = strFromU8(entries['print-list.txt']);
      for (const name of bins) expect(list).toContain(name);
      const blank = list.split('\n').filter((line) => line.includes('no room for the floor text'));
      expect(blank).toEqual([expect.stringContaining('(Phillips')]);
    },
    TIMEOUT
  );

  it(
    'gives the reason when the 3MF project cannot hold the colors',
    async () => {
      const ids = Array.from({ length: 9 }, (_, i) => i);
      const layout = createTestLayout({
        name: 'Desk drawer',
        drawer: { width: gridUnits(9), depth: gridUnits(1), height: heightUnits(6) },
        bins: ids.map((i) =>
          createTestBin({ x: gridUnits(i), y: gridUnits(0), linkedDesignId: designId(`d${i}`) })
        ),
      });
      const linkedDesigns = ids.map((i) => ({
        id: `d${i}`,
        name: `Cup ${i}`,
        params: {
          ...SMALL_BIN,
          featureColors: {
            ...DEFAULT_BIN_PARAMS.featureColors,
            enabled: true,
            body: `#0000${i}0`,
            base: `#00${i}0ff`,
          },
        },
      }));
      const read = layoutExportForFiles(JSON.stringify({ ...layout, linkedDesigns }));
      if (!read.ok) throw new Error(read.error.reason);

      await expect(makeLayoutFile(read.value, '3mf')).rejects.toBeInstanceOf(TooManyColorsError);
    },
    TIMEOUT
  );
});
