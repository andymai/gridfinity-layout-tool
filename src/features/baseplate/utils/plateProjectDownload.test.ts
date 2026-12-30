// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { err, isErr, ok, unwrapOr, validationImportFailed } from '@/core/result';
import type { Result, ValidationError } from '@/core/result';
import { FORMAT_MIME_TYPES } from '@/shared/generation/exportUtils';
import { buildSTLBufferFromIndexed } from '@/shared/generation/export';
import type { ProjectFileResult } from '@/shared/generation/buildProjectFile';
import type { BaseplateExportPieces } from '@/features/baseplate/utils/buildBaseplateExportPieces';
import type { PlateProjectDownload } from '@/features/baseplate/utils/plateProjectDownload';
import { plateProjectDownload } from '@/features/baseplate/utils/plateProjectDownload';
import type { PlateProjectRequest } from '@/features/baseplate/utils/plateProject';

const STL = buildSTLBufferFromIndexed(
  new Float32Array([0, 0, 0, 40, 0, 0, 0, 40, 0]),
  new Float32Array(9),
  new Uint32Array([0, 1, 2])
);
const BED = {
  bedWidthMm: 256,
  bedDepthMm: 256,
  printSettings: { layerHeightMm: 0.2, infillPercent: 15 },
};
const MADE: ProjectFileResult = {
  data: new Uint8Array([7]).buffer,
  plateCount: 1,
  partCount: 3,
  oversizeNames: ['B1'],
};

const exported = (overrides: Partial<BaseplateExportPieces> = {}): BaseplateExportPieces => ({
  pieces: ['B1', 'A10', 'A2'].map((label) => ({ data: STL, label, copies: 1 })),
  guideText: 'guide',
  baseNameNoExt: 'gridfinity-baseplate-10x7',
  extension: '.stl',
  ...overrides,
});

class FakeWorker {
  static last: FakeWorker;
  onmessage: ((event: { data: Result<ProjectFileResult, ValidationError> | null }) => void) | null =
    null;
  onerror: ((event: { preventDefault: () => void }) => void) | null = null;
  postMessage = vi.fn<(request: PlateProjectRequest) => void>();
  terminate = vi.fn();
  constructor() {
    FakeWorker.last = this;
  }
}

async function made(
  pending: ReturnType<typeof plateProjectDownload>
): Promise<PlateProjectDownload> {
  const download = unwrapOr(await pending, null);
  if (download === null) throw new Error('No download');
  return download;
}

const names = async (blob: Blob): Promise<string[]> => {
  const files = unzipSync(new Uint8Array(await blob.arrayBuffer()));
  return [...strFromU8(files['3D/3dmodel.model']).matchAll(/<object [^>]*name="([^"]*)"/g)].map(
    ([, name]) => name
  );
};

describe('plateProjectDownload', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('gives one 3MF file with the parts in the order of their names', async () => {
    vi.stubGlobal('Worker', undefined);
    const { blob, fileName, oversizeNames } = await made(plateProjectDownload(exported(), BED));
    expect(fileName).toBe('gridfinity-baseplate-10x7.3mf');
    expect(blob.type).toBe(FORMAT_MIME_TYPES['3mf']);
    expect(await names(blob)).toEqual(['A2', 'A10', 'B1']);
    expect(oversizeNames).toEqual([]);
  });

  it('keeps the name that tells a file of margin strips from the full plate', async () => {
    vi.stubGlobal('Worker', undefined);
    const strips = exported({ archiveNameNoExt: 'gridfinity-baseplate-10x7_margins' });
    expect((await made(plateProjectDownload(strips, BED))).fileName).toBe(
      'gridfinity-baseplate-10x7_margins.3mf'
    );
  });

  it('packs in a worker, and ends it', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const download = plateProjectDownload(exported(), BED);
    expect(FakeWorker.last.postMessage.mock.calls[0][0]).toMatchObject({
      name: 'gridfinity-baseplate-10x7',
      bedWidthMm: 256,
      parts: [{ name: 'A2' }, { name: 'A10' }, { name: 'B1' }],
    });
    FakeWorker.last.onmessage?.({ data: ok(MADE) });
    const { blob, oversizeNames } = await made(download);
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array([7]));
    expect(oversizeNames).toEqual(['B1']);
    expect(FakeWorker.last.terminate).toHaveBeenCalled();
  });

  it('packs on the page when the browser refuses to make a worker', async () => {
    vi.stubGlobal('Worker', function blocked() {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(await names((await made(plateProjectDownload(exported(), BED))).blob)).toHaveLength(3);
  });

  it('gives the reason of the worker, and does not build again', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const reason = validationImportFailed(['A2']);
    const download = plateProjectDownload(exported(), BED);
    FakeWorker.last.onmessage?.({ data: err(reason) });
    expect(await download).toEqual(err(reason));
  });

  it('fails when a piece cannot be read', async () => {
    vi.stubGlobal('Worker', undefined);
    const pieces = [{ data: new ArrayBuffer(4), label: 'A1', copies: 1 }];
    expect(isErr(await plateProjectDownload(exported({ pieces }), BED))).toBe(true);
  });

  it.each([
    ['does not start', () => FakeWorker.last.onerror?.({ preventDefault: () => {} })],
    ['fails', () => FakeWorker.last.onmessage?.({ data: null })],
  ])('packs on the page when the worker %s', async (_case, fail) => {
    vi.stubGlobal('Worker', FakeWorker);
    const download = plateProjectDownload(exported(), BED);
    fail();
    expect(await names((await made(download)).blob)).toHaveLength(3);
    expect(FakeWorker.last.terminate).toHaveBeenCalled();
  });
});
