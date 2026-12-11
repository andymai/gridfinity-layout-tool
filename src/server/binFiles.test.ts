/**
 * The server's print files against the worker's, with the real kernel, which
 * the server loads from files as it does in its function.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { unzipSync } from 'fflate';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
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
import type { Layout } from '@/core/types';
import { designForFiles, layoutForFiles, makeBaseplateFile, makeBinFile } from './binFiles';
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
});
