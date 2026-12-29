/**
 * The order in which the real worker, on the real kernel, answers requests that
 * wait for it together. Messages arrive over a port, one task each, as in a browser.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { unwrap } from '@/core/result';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { encodeMeshData } from '@/shared/generation/meshAsset';
import { DEFAULT_TOOL_RACK_STRUCTURE } from '@/shared/items/toolRack/descriptor';
import type { BinParams, ResolvedBaseplateParams } from '@/shared/types/bin';
import type { GridfinityItem } from '@/shared/types/item';
import type { WorkerMessage, WorkerResponse } from '../bridge/types';
import { clearAllCaches } from './generators/shapeCache';
import { runExport } from './handlers/workerContext';
import { decodeMeshEntry } from './meshFiles';

vi.mock('./meshFiles', { spy: true });

const worker = new MessageChannel();
let replies: WorkerResponse[] = [];
let repliesBeforeDownload: WorkerResponse[] | undefined;
let engineCacheMode: RequestCache | undefined;

const post = (...messages: WorkerMessage[]): void => {
  for (const message of messages) worker.port1.postMessage(message);
};

const repliesTo = (requestId: string): WorkerResponse[] =>
  replies.filter((reply) => 'requestId' in reply && reply.requestId === requestId);

const answerTo = (requestId: string): Promise<WorkerResponse> =>
  vi.waitFor(
    () => {
      const answer = repliesTo(requestId).find((reply) => reply.type !== 'PROGRESS');
      if (!answer) throw new Error(`no answer to ${requestId}`);
      return answer;
    },
    { timeout: 60_000 }
  );

const cancel = (requestId: string): WorkerMessage => ({ type: 'CANCEL', requestId });

const bin = (width: number, extra: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width,
  depth: 1,
  height: 3,
  ...extra,
});

const previewOf = (params: BinParams, requestId: string): WorkerMessage => ({
  type: 'GENERATE',
  payload: { params, requestId },
});

const plate = (width: number): ResolvedBaseplateParams =>
  ({
    width,
    depth: 1,
    gridUnitMm: 42,
    nozzleSizeMm: 0.4,
    magnetHoles: false,
    magnetDiameter: 6.5,
    magnetDepth: 2.4,
    paddingLeft: 0,
    paddingRight: 0,
    paddingFront: 12,
    paddingBack: 0,
    connectorNubs: false,
    connectorStyle: 'dovetailKey',
    preferIdenticalPieces: false,
    lightweight: false,
    detachMargins: true,
    detachMarginConnector: false,
  }) as ResolvedBaseplateParams;

const itemEnvelope = (width: number): GridfinityItem['envelope'] => ({
  width,
  depth: 1,
  gridUnitMm: 42,
  heightUnitMm: 7,
  attachment: {
    magnetHoles: false,
    magnetDiameter: 6.5,
    magnetDepth: 2.4,
    screwHoles: false,
    screwDiameter: 3,
  },
  featureColors: DEFAULT_BIN_PARAMS.featureColors,
});

/** A preview of an imported tetrahedron. Each length is another mesh. */
async function importedMeshPreview(lengthMm: number, requestId: string): Promise<WorkerMessage> {
  const positions = new Float32Array([0, 0, 0, lengthMm, 0, 0, 0, 20, 0, 0, 0, 10]);
  const indices = new Uint32Array([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]);
  return {
    type: 'GENERATE_ITEM',
    payload: {
      item: {
        envelope: itemEnvelope(1),
        structure: {
          kind: 'importedMesh',
          heightUnits: 2,
          asset: {
            name: `mesh-${lengthMm}`,
            data: unwrap(await encodeMeshData(positions, indices)),
            triangleCount: 4,
            sizeMm: { x: lengthMm, y: 20, z: 10 },
            outlines: [],
          },
        },
      },
      requestId,
    },
  };
}

beforeAll(async () => {
  vi.stubGlobal('self', {
    addEventListener: (_type: string, listener: (event: MessageEvent<WorkerMessage>) => void) => {
      worker.port2.onmessage = listener;
    },
    postMessage: (reply: WorkerResponse) => {
      replies.push(reply);
    },
  });
  vi.stubGlobal('fetch', async (url: string, options?: RequestInit) => {
    repliesBeforeDownload ??= [...replies];
    if (url.endsWith('.wasm')) engineCacheMode ??= options?.cache;
    return new Response(readFileSync(join(process.cwd(), url)));
  });
  await import('./generation.worker');
  post({ type: 'INIT', reloadEngine: true });
  await vi.waitFor(() => expect(replies.some((reply) => reply.type === 'INIT_READY')).toBe(true), {
    timeout: 60_000,
  });
}, 90_000);

beforeEach(() => {
  replies = [];
  clearAllCaches();
});

afterAll(() => {
  worker.port1.close();
  vi.unstubAllGlobals();
});

it('reports that it has loaded before it downloads the kernel', () => {
  expect(repliesBeforeDownload).toEqual([
    { type: 'INIT_PROGRESS', step: 'loaded' },
    { type: 'INIT_PROGRESS', step: 'download' },
  ]);
});

it('asks for the engine file past the browser cache when its start says so', () => {
  expect(engineCacheMode).toBe('reload');
});

describe('previews that a newer edit has replaced', { timeout: 120_000 }, () => {
  it('builds at most two of six edits that wait together, and answers the last', async () => {
    const edits = [1, 2, 3, 4, 5, 6].map((width) => previewOf(bin(width), `edit-${width}`));
    const cancels = [1, 2, 3, 4, 5].map((width) => cancel(`edit-${width}`));
    post(...edits.flatMap((edit, i) => (i < cancels.length ? [edit, cancels[i]] : [edit])));

    expect((await answerTo('edit-6')).type).toBe('MESH_RESULT');

    const built = [1, 2, 3, 4, 5, 6].filter((width) => repliesTo(`edit-${width}`).length > 0);
    expect(built.length).toBeLessThanOrEqual(2);
  });

  it.each<[string, (width: number, requestId: string) => WorkerMessage]>([
    ['GENERATE', (width, requestId) => previewOf(bin(width), requestId)],
    [
      'GENERATE_BASEPLATE',
      (width, requestId) => ({
        type: 'GENERATE_BASEPLATE',
        payload: { params: plate(width), requestId },
      }),
    ],
    [
      'GENERATE_BASEPLATE_MARGIN',
      (width, requestId) => ({
        type: 'GENERATE_BASEPLATE_MARGIN',
        payload: {
          params: plate(width),
          margin: {
            id: 'margin-front-a',
            side: 'front',
            role: 'long',
            col: 0,
            row: 0,
            lengthMm: width * 42,
            bandThicknessMm: 12,
            ownedCorners: [],
            worldOffsetMm: { x: 0, y: -27 },
            seamConnector: { cellUnits: width, centerOffsetMm: 0, fractionalEdge: 'end' },
            overTile: false,
            overTileHalfGrid: false,
            overTileHalfGridSolidLeftover: false,
          },
          requestId,
        },
      }),
    ],
    [
      'GENERATE_ITEM',
      (width, requestId) => ({
        type: 'GENERATE_ITEM',
        payload: {
          item: { envelope: itemEnvelope(width), structure: DEFAULT_TOOL_RACK_STRUCTURE },
          requestId,
        },
      }),
    ],
  ])('skips a replaced %s and answers the next one', async (_type, request) => {
    post(request(1, 'replaced'), cancel('replaced'), request(2, 'next'));

    expect((await answerTo('next')).type).toBe('MESH_RESULT');
    expect(repliesTo('replaced').map((reply) => reply.type)).toEqual([]);
  });

  it('answers the newest imported mesh when four replaced ones decode while it waits', async () => {
    const lengths = [21, 22, 23, 24];
    const replaced = await Promise.all(
      lengths.map((length) => importedMeshPreview(length, `mesh-${length}`))
    );
    const newest = await importedMeshPreview(20, 'newest');
    // The worker keeps this mesh, so the newest request is ready before the others.
    post(await importedMeshPreview(20, 'seen before'));
    await answerTo('seen before');
    vi.mocked(decodeMeshEntry).mockClear();

    let finishExport = (): void => undefined;
    const exportEnds = new Promise<void>((resolve) => (finishExport = resolve));
    const exporting = runExport(
      'export',
      'EXPORT_RESULT',
      async () => {
        await exportEnds;
        return {};
      },
      'Export failed',
      () => []
    );
    post(...replaced, ...lengths.map((length) => cancel(`mesh-${length}`)), newest);
    await vi.waitFor(() => expect(decodeMeshEntry).toHaveBeenCalledTimes(lengths.length));
    await Promise.all(vi.mocked(decodeMeshEntry).mock.results.map((decode) => decode.value));
    finishExport();
    await exporting;

    expect(await answerTo('newest')).toMatchObject({ type: 'MESH_RESULT', triangleCount: 4 });
  });
});

describe('a preview and a STEP export that wait together', { timeout: 120_000 }, () => {
  const exported = bin(2, { lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true } });
  const assembly: WorkerMessage = {
    type: 'EXPORT_COMBINED',
    payload: { params: exported, requestId: 'export', format: 'step' },
  };
  const preview = previewOf(bin(1), 'preview');

  async function exportedGeometry(): Promise<string> {
    const answer = await answerTo('export');
    if (answer.type !== 'COMBINED_EXPORT_RESULT') {
      throw new Error(`no assembly: ${JSON.stringify(answer)}`);
    }
    const file = Buffer.from(answer.pieces[0].data).toString();
    // The writer numbers its products and occurrences across files.
    return file
      .slice(file.indexOf('DATA;'))
      .replace(/STEP translator [\d. ]+|USAGE_OCCURRENCE\('\d+'/g, '');
  }

  it.each([
    ['the preview came first', [preview, assembly], ['preview', 'export']],
    ['the export came first', [assembly, preview], ['export', 'preview']],
  ])('answers both, with the file of the export alone, when %s', async (_name, sent, order) => {
    post(assembly);
    const alone = await exportedGeometry();
    replies = [];
    clearAllCaches();

    post(...sent);

    const together = await exportedGeometry();
    expect((await answerTo('preview')).type).toBe('MESH_RESULT');
    expect(alone).toContain('MANIFOLD_SOLID_BREP');
    expect(together === alone).toBe(true);
    const answered = replies.filter((reply) => reply.type !== 'PROGRESS');
    expect(answered.map((reply) => ('requestId' in reply ? reply.requestId : ''))).toEqual(order);
  });
});
