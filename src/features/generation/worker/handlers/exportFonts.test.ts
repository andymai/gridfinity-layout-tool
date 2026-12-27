/**
 * Every handler that builds text must register its fonts first. Text geometry
 * skips a missing face with no error, and an export can land on a worker that
 * never previewed the design. A face can also arrive after a build went on
 * without it; no later build may use the shapes of that build.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { TEXT_FONT_URLS } from '@/shared/fonts/fontAssets';
import { paramsFingerprint } from '@/shared/generation/paramsFingerprint';
import type { BinParams, TextFontFamily } from '@/shared/types/bin';
import type {
  ExportCombinedMessage,
  ExportSplitMessage,
  WorkerMessage,
  WorkerResponse,
} from '../../bridge/types';
import type * as WasmInstantiator from '../wasmInstantiator';
import type * as WorkerContext from './workerContext';
import type * as MeshImprint from '../generators/meshImprint';

vi.mock('../wasmInstantiator', async (importOriginal) => {
  const real = await importOriginal<typeof WasmInstantiator>();
  return {
    ...real,
    ensureDesignFonts: vi.fn(real.ensureDesignFonts),
    ensureFontsLoaded: vi.fn(real.ensureFontsLoaded),
  };
});

vi.mock('./workerContext', async (importOriginal) => {
  const real = await importOriginal<typeof WorkerContext>();
  return { ...real, runExport: vi.fn(real.runExport), runWarm: vi.fn(real.runWarm) };
});

vi.mock('../generators/meshImprint', async (importOriginal) => ({
  ...(await importOriginal<typeof MeshImprint>()),
  prepareMeshImprints: vi.fn(async () => undefined),
}));

import { ensureDesignFonts, ensureFontsLoaded } from '../wasmInstantiator';
import {
  handleExport,
  handleExportCombined,
  handleExportFitTest,
  handleExportLabelPlates,
} from './exportHandler';
import { handleWarm } from './generateHandler';
import { handleSplitExport } from './splitHandler';
import { runExport, runWarm } from './workerContext';
import {
  clearAllCaches,
  getAllShapeCacheStats,
  getLastSolid,
  isLastSolidReusableFor,
} from '../generators/shapeCache';

const params = { ...DEFAULT_BIN_PARAMS, surfaceText: { floorText: 'HELLO' } };

describe('handlers register the design fonts before building', () => {
  const order: string[] = [];

  beforeEach(() => {
    order.length = 0;
    const load = async (): Promise<void> => {
      await new Promise((r) => setTimeout(r, 5));
      order.push('fonts');
    };
    vi.mocked(ensureDesignFonts).mockReset().mockImplementation(load);
    vi.mocked(ensureFontsLoaded).mockReset().mockImplementation(load);
    vi.mocked(runExport)
      .mockReset()
      .mockImplementation(async () => {
        order.push('build');
      });
    vi.mocked(runWarm)
      .mockReset()
      .mockImplementation(() => {
        order.push('build');
      });
  });

  afterAll(() => {
    for (const mock of [ensureDesignFonts, ensureFontsLoaded, runExport, runWarm]) {
      vi.mocked(mock).mockReset();
    }
  });

  it.each([
    [
      'EXPORT',
      () =>
        handleExport({
          type: 'EXPORT',
          payload: { params, requestId: 'r', format: 'stl' },
        }),
    ],
    [
      'EXPORT_COMBINED',
      () =>
        handleExportCombined({
          type: 'EXPORT_COMBINED',
          payload: { params, requestId: 'r', format: 'stl' },
        } as unknown as ExportCombinedMessage),
    ],
    [
      'EXPORT_SPLIT',
      () =>
        handleSplitExport({
          type: 'EXPORT_SPLIT',
          payload: { params, requestId: 'r', format: 'stl', cutPlanesX: [], cutPlanesY: [] },
        } as unknown as ExportSplitMessage),
    ],
    [
      'EXPORT_FIT_TEST',
      () =>
        handleExportFitTest({
          type: 'EXPORT_FIT_TEST',
          payload: { params, requestId: 'r', format: 'stl' },
        }),
    ],
    ['WARM', () => handleWarm({ type: 'WARM', payload: { params, requestId: 'r' } })],
  ])('%s', async (_name, run) => {
    await run();
    expect(ensureDesignFonts).toHaveBeenCalledWith(params);
    expect(order).toEqual(['fonts', 'build']);
  });

  it('EXPORT_LABEL_PLATES loads the face the plates are written in', async () => {
    await handleExportLabelPlates({
      type: 'EXPORT_LABEL_PLATES',
      payload: {
        plates: [{ widthU: 1, text: 'M4X25' }],
        options: {
          textMode: 'deboss',
          textDepthMm: 0.4,
          textDefaults: { ...DEFAULT_BIN_PARAMS.textDefaults, font: 'poppins' },
          v1Channels: true,
        },
        requestId: 'r',
        format: 'stl',
      },
    });
    expect(ensureFontsLoaded).toHaveBeenCalledWith(['poppins']);
    expect(order).toEqual(['fonts', 'build']);
  });
});

describe('builds that wait for a face, on the real worker', { timeout: 120_000 }, () => {
  /** The families whose file the network refuses. */
  const offline = new Set<TextFontFamily>();
  const waiting = new Map<string, (reply: WorkerResponse) => void>();
  let send: (message: WorkerMessage) => void;
  let lastId = 0;

  beforeAll(async () => {
    vi.stubGlobal('self', {
      addEventListener: (_type: string, listener: (event: { data: WorkerMessage }) => void) => {
        send = (data) => listener({ data });
      },
      postMessage: (reply: WorkerResponse) => {
        if (reply.type === 'INIT_READY') waiting.get('init')?.(reply);
        else if ('requestId' in reply && reply.type !== 'PROGRESS') {
          waiting.get(reply.requestId)?.(reply);
        }
      },
    });
    vi.stubGlobal('fetch', async (url: string) =>
      [...offline].some((family) => TEXT_FONT_URLS[family] === url)
        ? new Response(null, { status: 503 })
        : new Response(readFileSync(join(process.cwd(), url)))
    );
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await import('../generation.worker');
    await new Promise<WorkerResponse>((resolve) => {
      waiting.set('init', resolve);
      send({ type: 'INIT' });
    });
  }, 60_000);

  beforeEach(() => {
    offline.clear();
    clearAllCaches();
  });

  afterAll(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function ask(build: (requestId: string) => WorkerMessage): Promise<WorkerResponse> {
    const requestId = `r${++lastId}`;
    return new Promise((resolve) => {
      waiting.set(requestId, resolve);
      send(build(requestId));
    });
  }

  // brepjs never forgets a face, so each test writes in a face of its own.
  const labelled = (font: TextFontFamily, extra: Partial<BinParams> = {}): BinParams => ({
    ...DEFAULT_BIN_PARAMS,
    ...extra,
    width: 2,
    depth: 1,
    height: 3,
    label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
    compartments: { ...DEFAULT_BIN_PARAMS.compartments, compartmentTexts: ['SCREWS'] },
    textDefaults: { ...DEFAULT_BIN_PARAMS.textDefaults, font },
  });

  async function preview(bin: BinParams): Promise<number> {
    const reply = await ask((requestId) => ({
      type: 'GENERATE',
      payload: { params: bin, requestId },
    }));
    if (reply.type !== 'MESH_RESULT') throw new Error(`no preview: ${JSON.stringify(reply)}`);
    return reply.triangleCount;
  }

  async function warm(bin: BinParams): Promise<void> {
    const reply = await ask((requestId) => ({ type: 'WARM', payload: { params: bin, requestId } }));
    expect(reply.type).toBe('WARM_DONE');
  }

  async function exportStl(bin: BinParams): Promise<Buffer> {
    const reply = await ask((requestId) => ({
      type: 'EXPORT',
      payload: { params: bin, requestId, format: 'stl' },
    }));
    if (reply.type !== 'EXPORT_RESULT') throw new Error(`no export: ${JSON.stringify(reply)}`);
    return Buffer.from(reply.data);
  }

  /** What a worker that had the face from the start makes. */
  async function cleanBuild(bin: BinParams): Promise<{ triangles: number; stl: Buffer }> {
    clearAllCaches();
    const triangles = await preview(bin);
    clearAllCaches();
    return { triangles, stl: await exportStl(bin) };
  }

  const shapesHeld = (): number =>
    getAllShapeCacheStats().reduce((sum, cache) => sum + cache.size, 0);

  it('previews and exports the text after a preview without it', async () => {
    const bin = labelled('atkinson-bold');
    offline.add('atkinson-bold');
    const withoutText = await preview(bin);
    offline.clear();

    const triangles = await preview(bin);
    const stl = await exportStl(bin);

    const clean = await cleanBuild(bin);
    expect(withoutText).toBeLessThan(clean.triangles);
    expect(triangles).toBe(clean.triangles);
    expect(stl.byteLength).toBe(clean.stl.byteLength);
    expect(stl.equals(clean.stl)).toBe(true);
  });

  it('previews and exports the text after a warm without it', async () => {
    const bin = labelled('barlow-condensed');
    offline.add('barlow-condensed');
    await warm(bin);
    offline.clear();

    const stl = await exportStl(bin);
    const triangles = await preview(bin);

    const clean = await cleanBuild(bin);
    expect(stl.byteLength).toBe(clean.stl.byteLength);
    expect(stl.equals(clean.stl)).toBe(true);
    expect(triangles).toBe(clean.triangles);
  });

  it('warms with the text when no build asked for the face before', async () => {
    const bin = labelled('poppins');
    await warm(bin);
    const stl = await exportStl(bin);

    expect(stl.equals((await cleanBuild(bin)).stl)).toBe(true);
  });

  it('keeps every shape when a face loads the first time it is asked for', async () => {
    await exportStl(labelled('atkinson'));
    const solid = getLastSolid();
    const held = shapesHeld();
    expect(solid).not.toBeNull();
    expect(held).toBeGreaterThan(0);

    await ensureFontsLoaded(['jetbrains-mono-bold']);

    expect(getLastSolid()).toBe(solid);
    expect(shapesHeld()).toBe(held);
  });

  const withLid = labelled('atkinson', { lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true } });
  const otherBin: BinParams = { ...DEFAULT_BIN_PARAMS, width: 1, depth: 1, height: 2 };

  /**
   * The geometry in the STEP assembly of `bin`. `interruption` runs while the
   * export awaits the bytes of the bin, before it reads the bin's solid for the
   * assembly.
   */
  async function assembly(bin: BinParams, interruption?: () => Promise<void>): Promise<string> {
    const readBlob = Blob.prototype.arrayBuffer;
    const firstRead = vi.spyOn(Blob.prototype, 'arrayBuffer');
    if (interruption) {
      firstRead.mockImplementationOnce(async function (this: Blob) {
        await interruption();
        return readBlob.call(this);
      });
    }
    const reply = await ask((requestId) => ({
      type: 'EXPORT_COMBINED',
      payload: { params: bin, requestId, format: 'step' },
    }));
    firstRead.mockRestore();
    if (reply.type !== 'COMBINED_EXPORT_RESULT') {
      throw new Error(`no assembly: ${JSON.stringify(reply)}`);
    }
    expect(reply.pieces.map((piece) => piece.label)).toEqual(['assembly']);
    const file = Buffer.from(reply.pieces[0].data).toString();
    // The writer numbers its products and occurrences across files.
    return file
      .slice(file.indexOf('DATA;'))
      .replace(/STEP translator [\d. ]+|USAGE_OCCURRENCE\('\d+'/g, '');
  }

  let waitingPreview: Promise<void> | undefined;

  it.each([
    [
      'a late face empties the caches',
      async (): Promise<void> => {
        offline.add('osifont');
        await ensureFontsLoaded(['osifont']);
        offline.clear();
        expect(shapesHeld()).toBeGreaterThan(0);
        await ensureFontsLoaded(['osifont']);
        expect(shapesHeld()).toBe(0);
      },
    ],
    [
      'another preview waits',
      async (): Promise<void> => {
        const answered = vi.fn();
        waitingPreview = preview(otherBin).then(answered);
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(answered).not.toHaveBeenCalled();
      },
    ],
    ['another bin is warmed', (): Promise<void> => warm(otherBin)],
  ])('puts its own bin into a STEP assembly when %s during it', async (_name, interruption) => {
    const undisturbed = await assembly(withLid);
    clearAllCaches();
    const interrupted = vi.fn(interruption);

    const disturbed = await assembly(withLid, interrupted);

    expect(interrupted).toHaveBeenCalledTimes(1);
    // The export catches a failure in here and builds again, so ask for it apart.
    await expect(interrupted.mock.results[0]?.value).resolves.toBeUndefined();
    await waitingPreview;
    expect(undisturbed).toContain('MANIFOLD_SOLID_BREP');
    expect(disturbed === undisturbed).toBe(true);
  });

  it('gives up a warm that still waits for its fonts when another request comes', async () => {
    let arrive = (): void => undefined;
    vi.mocked(ensureDesignFonts).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          arrive = resolve;
        })
    );
    const answered = vi.fn();
    void warm(otherBin).then(answered);

    await exportStl(withLid);
    expect(answered).toHaveBeenCalledTimes(1);

    arrive();
    await new Promise((resolve) => setTimeout(resolve));
    expect(isLastSolidReusableFor(paramsFingerprint(withLid))).toBe(true);
  });
});
