import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { KERNEL_CRASHED_REFUSAL } from '../../bridge/types';
import type * as WorkerContext from './workerContext';

const heapBytesMock = vi.fn<() => number | null>(() => 128 * 1024 * 1024);

/**
 * The largest heap the linked occt-wasm build can grow to, read from its
 * Emscripten glue: the size a kernel that ran out of memory reports.
 */
function occtHeapMaxBytes(): number {
  const glue = readFileSync(
    join(process.cwd(), 'node_modules/occt-wasm/dist/occt-wasm.js'),
    'utf8'
  );
  const match = /getHeapMax=\(\)=>(\d+)/.exec(glue);
  if (!match) throw new Error('occt-wasm glue no longer states getHeapMax as a literal');
  return Number(match[1]);
}

vi.mock('../wasmInstantiator', () => ({
  recoverBrepkitKernel: vi.fn(() => false),
  getLastBrepkitPanic: vi.fn(() => undefined),
  getKernelHeapBytes: () => heapBytesMock(),
}));
vi.mock('../generators/shapeCache', () => ({ clearAllCaches: vi.fn() }));
vi.mock('../generators/baseplateGenerator', () => ({ clearBaseplateCaches: vi.fn() }));
vi.mock('../generators/meshImprint', () => ({ clearMeshImprintCache: vi.fn() }));
vi.mock('../generators/estimateBin', () => ({ recordCompletedGeneration: vi.fn() }));

const {
  __queuedPreviewIdsForTests,
  cancelRequest,
  classifyExportError,
  runExport,
  runGeneration,
  runPreview,
  setKernelInitialized,
} = await import('./workerContext');

describe('classifyExportError', () => {
  beforeEach(() => {
    heapBytesMock.mockReturnValue(128 * 1024 * 1024);
  });

  it('reports a WASM trap as a kernel crash', () => {
    expect(classifyExportError(new WebAssembly.RuntimeError('table index is out of bounds'))).toBe(
      'KERNEL_CRASHED'
    );
  });

  it('reports a trap with the heap at the kernel maximum as out of memory', () => {
    heapBytesMock.mockReturnValue(occtHeapMaxBytes());
    expect(classifyExportError(new WebAssembly.RuntimeError('memory access out of bounds'))).toBe(
      'OUT_OF_MEMORY'
    );
  });

  it('does not read a grown heap as out of memory without a trap', () => {
    heapBytesMock.mockReturnValue(occtHeapMaxBytes());
    expect(classifyExportError(new Error('BRep boolean operation failed'))).toBe(
      'BREP_BOOLEAN_FAILED'
    );
  });

  it('keeps the message-based codes for ordinary failures', () => {
    expect(classifyExportError(new Error('tessellation failed'))).toBe('MESH_TESSELLATION_FAILED');
    expect(classifyExportError(new Error('Invalid param: width'))).toBe('INVALID_PARAMS');
    expect(classifyExportError(new Error('empty solid'))).toBe('EMPTY_GEOMETRY');
    expect(classifyExportError(new Error('export timed out'))).toBe('TIMEOUT');
    expect(classifyExportError(new Error('something else'))).toBe('UNKNOWN');
  });
});

describe('runGeneration companion meshes', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('posts a slanted bin end support with its buffers transferred', () => {
    const posted: { response: Record<string, unknown>; transfer: Transferable[] }[] = [];
    vi.stubGlobal('self', {
      postMessage: (response: Record<string, unknown>, options?: { transfer?: Transferable[] }) => {
        posted.push({ response, transfer: options?.transfer ?? [] });
      },
    });
    setKernelInitialized('occt-wasm', false, 1);
    const part = () => ({
      vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
      indices: new Uint32Array([0, 1, 2]),
      edgeVertices: new Float32Array([0, 0, 0, 1, 0, 0]),
      triangleCount: 1,
    });
    runGeneration(() => ({ ...part(), slantSupportMesh: part() }), 'slant-support', 'test', false);

    const result = posted.find((p) => p.response.type === 'MESH_RESULT');
    expect(result).toBeDefined();
    if (!result) return;
    expect(result.response.slantSupportTriangleCount).toBe(1);
    const vertices = result.response.slantSupportVertices as Float32Array;
    expect(Array.from(vertices)).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    expect(result.transfer).toContain(vertices.buffer);
  });

  it('posts the finest type stem with the mesh, for the Type panel', () => {
    const posted: Record<string, unknown>[] = [];
    vi.stubGlobal('self', {
      postMessage: (response: Record<string, unknown>) => {
        posted.push(response);
      },
    });
    setKernelInitialized('occt-wasm', false, 1);
    runGeneration(
      () => ({
        vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
        indices: new Uint32Array([0, 1, 2]),
        edgeVertices: new Float32Array([0, 0, 0, 1, 0, 0]),
        triangleCount: 1,
        typeStem: { minStemMm: 0.5, fontSizeMm: 3 },
      }),
      'type-stem',
      'test',
      false
    );

    const result = posted.find((r) => r.type === 'MESH_RESULT');
    expect(result?.typeStem).toEqual({ minStemMm: 0.5, fontSizeMm: 3 });
  });
});

describe('runExport on a kernel that ran out of memory', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    heapBytesMock.mockReturnValue(128 * 1024 * 1024);
  });

  it('answers OUT_OF_MEMORY with the out-of-memory wording', async () => {
    // A fresh module: the trap latches the kernel as crashed for the rest of
    // the module's life.
    vi.resetModules();
    const ctx = await import('./workerContext');
    const posted: Record<string, unknown>[] = [];
    vi.stubGlobal('self', {
      postMessage: (response: Record<string, unknown>) => {
        posted.push(response);
      },
    });
    ctx.setKernelInitialized('occt-wasm', false, 1);
    heapBytesMock.mockReturnValue(occtHeapMaxBytes());

    await ctx.runExport(
      'oom-export',
      'COMBINED_EXPORT_RESULT',
      () => Promise.reject(new WebAssembly.RuntimeError('memory access out of bounds')),
      'Combined export failed',
      () => [],
      ctx.classifyExportError
    );

    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({
      type: 'ERROR',
      errorCode: 'OUT_OF_MEMORY',
      heapBytes: occtHeapMaxBytes(),
    });
    expect(posted[0].error).toMatch(/^Combined export failed: Geometry kernel ran out of memory/);
  });
});

describe('heap readings', () => {
  const triangle = () => ({
    vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
    edgeVertices: new Float32Array([0, 0, 0, 1, 0, 0]),
    triangleCount: 1,
  });
  let posted: Record<string, unknown>[] = [];

  beforeEach(() => {
    posted = [];
    vi.stubGlobal('self', {
      postMessage: (response: Record<string, unknown>) => {
        posted.push(response);
      },
    });
    setKernelInitialized('occt-wasm', false, 1);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    heapBytesMock.mockReturnValue(128 * 1024 * 1024);
  });

  it('sends the heap with a mesh result', () => {
    runGeneration(triangle, 'heap-mesh', 'test', false);

    expect(posted.find((r) => r.type === 'MESH_RESULT')?.heapBytes).toBe(128 * 1024 * 1024);
  });

  it('sends the heap with an export result', async () => {
    await runExport(
      'heap-export',
      'EXPORT_RESULT',
      () => Promise.resolve({ data: new ArrayBuffer(4) }),
      'Export failed',
      () => []
    );

    expect(posted[0]).toMatchObject({ type: 'EXPORT_RESULT', heapBytes: 128 * 1024 * 1024 });
  });

  it('leaves the field out on a kernel that has no heap to read', async () => {
    heapBytesMock.mockReturnValue(null);
    await runExport(
      'no-heap-export',
      'EXPORT_RESULT',
      () => Promise.resolve({ data: new ArrayBuffer(4) }),
      'Export failed',
      () => []
    );

    expect(posted[0]).not.toHaveProperty('heapBytes');
  });
});

describe('a kernel trap that a builder caught', () => {
  const HEAP_BYTES = 128 * 1024 * 1024;
  const triangle = () => ({
    vertices: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    normals: new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]),
    indices: new Uint32Array([0, 1, 2]),
    edgeVertices: new Float32Array([0, 0, 0, 1, 0, 0]),
    triangleCount: 1,
  });
  const trap = () => new WebAssembly.RuntimeError('memory access out of bounds');
  let posted: Record<string, unknown>[] = [];
  let ctx: typeof WorkerContext;
  /** One kernel call that fails, inside a builder that falls back. */
  let fallBackOn: (failure: Error) => void;

  beforeEach(async () => {
    posted = [];
    vi.stubGlobal('self', {
      postMessage: (response: Record<string, unknown>) => {
        posted.push(response);
      },
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    // A trap latches for the rest of the module's life.
    vi.resetModules();
    ctx = await import('./workerContext');
    const { latchTraps } = await import('../kernelTrapLatch');
    const kernel = latchTraps({
      fuse(failure: Error): void {
        throw failure;
      },
    });
    fallBackOn = (failure) => {
      try {
        kernel.fuse(failure);
      } catch {
        // The builder leaves the part out.
      }
    };
    ctx.setKernelInitialized('occt-wasm', false, 1);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    heapBytesMock.mockReturnValue(HEAP_BYTES);
  });

  function generate(requestId: string, build: () => void): void {
    ctx.runGeneration(
      () => {
        build();
        return triangle();
      },
      requestId,
      'test',
      false
    );
  }

  function aborted(): never {
    throw new DOMException('Aborted', 'AbortError');
  }

  function exportBin(build: () => void, bytes: Promise<void> = Promise.resolve()): Promise<void> {
    return ctx.runExport(
      'export',
      'EXPORT_RESULT',
      async () => {
        build();
        await bytes;
        return { data: new ArrayBuffer(4) };
      },
      'Export failed',
      (p) => [p.data],
      ctx.classifyExportError
    );
  }

  it('answers a preview with the crash, not with the mesh', () => {
    generate('preview', () => fallBackOn(trap()));

    expect(posted).toEqual([
      expect.objectContaining({
        type: 'ERROR',
        requestId: 'preview',
        errorCode: 'KERNEL_CRASHED',
        error: 'Geometry kernel crashed (memory access out of bounds)',
      }),
    ]);
  });

  it('refuses the next request', () => {
    generate('preview', () => fallBackOn(trap()));
    const build = vi.fn();
    generate('next', build);

    expect(build).not.toHaveBeenCalled();
    expect(posted[1]).toMatchObject({ requestId: 'next', error: KERNEL_CRASHED_REFUSAL });
  });

  it('says that the memory ran out when the heap is at its limit', () => {
    heapBytesMock.mockReturnValue(occtHeapMaxBytes());
    generate('preview', () => fallBackOn(trap()));

    expect(posted).toEqual([
      expect.objectContaining({ type: 'ERROR', errorCode: 'OUT_OF_MEMORY' }),
    ]);
  });

  it('still sends the mesh when a builder falls back on an ordinary failure', () => {
    generate('preview', () => fallBackOn(new Error('BRep boolean operation failed')));
    generate('next', () => undefined);

    expect(posted.map((r) => r.type)).toEqual(['MESH_RESULT', 'MESH_RESULT']);
  });

  it('names the trap when a later step fails for another reason', () => {
    generate('preview', () => {
      fallBackOn(trap());
      throw new Error('no wire');
    });

    expect(posted).toEqual([
      expect.objectContaining({
        errorCode: 'KERNEL_CRASHED',
        error: 'Geometry kernel crashed (memory access out of bounds)',
      }),
    ]);
  });

  it.each([
    ['returns', () => undefined],
    ['aborts', aborted],
  ])('reports the crash of a cancelled preview that %s', (_, end) => {
    generate('preview', () => {
      fallBackOn(trap());
      ctx.cancelRequest('preview');
      end();
    });

    expect(posted).toEqual([
      expect.objectContaining({ requestId: 'preview', errorCode: 'KERNEL_CRASHED' }),
    ]);
  });

  it('answers an export with the crash, not with the file', async () => {
    await exportBin(() => fallBackOn(trap()));

    expect(posted).toEqual([
      expect.objectContaining({
        type: 'ERROR',
        errorCode: 'KERNEL_CRASHED',
        error: 'Export failed: Geometry kernel crashed (memory access out of bounds)',
      }),
    ]);
  });

  it('reports the crash of an export that a later step stopped', async () => {
    await exportBin(() => {
      fallBackOn(trap());
      throw new Error('empty solid', { cause: new Error('no faces') });
    });

    expect(posted).toEqual([
      expect.objectContaining({
        errorCode: 'KERNEL_CRASHED',
        error: 'Export failed: Geometry kernel crashed (memory access out of bounds)',
      }),
    ]);
    expect(posted[0]).not.toHaveProperty('causes');
  });

  it('still exports when a builder falls back on an ordinary failure', async () => {
    await exportBin(() => fallBackOn(new Error('BRep boolean operation failed')));

    expect(posted).toEqual([expect.objectContaining({ type: 'EXPORT_RESULT' })]);
  });

  it('sends no file from an export that was still running when another one crashed', async () => {
    heapBytesMock.mockReturnValue(occtHeapMaxBytes());
    let finish: () => void = () => undefined;
    const running = exportBin(
      () => undefined,
      new Promise<void>((resolve) => {
        finish = resolve;
      })
    );
    fallBackOn(trap());
    expect(ctx.latchOutOfMemory(new Error('empty solid'))).toBe(true);
    finish();
    await running;

    expect(posted).toEqual([
      expect.objectContaining({ type: 'ERROR', errorCode: 'OUT_OF_MEMORY' }),
    ]);
  });

  it.each([
    ['returns', () => undefined],
    ['aborts', aborted],
  ])('reports the crash of an export warm that %s', (_, end) => {
    ctx.runWarm('warm', () => {
      fallBackOn(trap());
      end();
    });

    expect(posted).toEqual([
      expect.objectContaining({ type: 'ERROR', requestId: 'warm', errorCode: 'KERNEL_CRASHED' }),
      { type: 'WARM_DONE', requestId: 'warm' },
    ]);
  });

  it('refuses a request after a trap between requests', () => {
    fallBackOn(trap());
    const build = vi.fn();
    generate('preview', build);

    expect(build).not.toHaveBeenCalled();
    expect(posted).toEqual([
      expect.objectContaining({ errorCode: 'KERNEL_CRASHED', error: KERNEL_CRASHED_REFUSAL }),
    ]);
  });
});

describe('the line of previews and exports', () => {
  let order: string[] = [];

  beforeEach(() => {
    order = [];
    vi.stubGlobal('self', {
      postMessage: (response: { type: string; requestId: string }) => {
        order.push(`${response.requestId}: ${response.type}`);
      },
    });
    setKernelInitialized('occt-wasm', false, 1);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    expect(__queuedPreviewIdsForTests()).toEqual([]);
  });

  const preview = (id: string, prepare?: () => Promise<void>): Promise<void> =>
    runPreview(id, () => void order.push(`${id}: build`), prepare);

  /** An export that answers when the returned function runs. */
  function startExport(id: string): { answered: Promise<void>; finish: () => void } {
    let finish = (): void => undefined;
    const bytes = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const answered = runExport(
      id,
      'EXPORT_RESULT',
      async () => {
        order.push(`${id}: start`);
        await bytes;
        return { data: new ArrayBuffer(4) };
      },
      'Export failed',
      () => []
    );
    return { answered, finish };
  }

  const tasks = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20));

  it('knows a request from the moment its message arrives', async () => {
    const waiting = preview('a');
    expect(__queuedPreviewIdsForTests()).toEqual(['a']);
    await waiting;
  });

  it('never builds a preview that is cancelled before its turn', async () => {
    const waiting = preview('a');
    cancelRequest('a');
    await waiting;

    expect(order).toEqual([]);
  });

  it('never builds a preview that is cancelled while it prepares', async () => {
    let ready = (): void => undefined;
    const waiting = preview('a', () => new Promise((resolve) => (ready = resolve)));
    cancelRequest('a');
    ready();
    await waiting;

    expect(order).toEqual([]);
  });

  it('reads a cancel that came during the build ahead', async () => {
    const first = preview('a');
    const second = preview('b');
    // Its task comes after the turn of `a` and before the turn of `b`.
    setTimeout(() => cancelRequest('b'));
    await Promise.all([first, second]);

    expect(order).toEqual(['a: build']);
  });

  it('skips only the request that the cancel names', async () => {
    const all = [preview('a'), preview('b'), preview('c')];
    cancelRequest('b');
    await Promise.all(all);

    expect(order).toEqual(['a: build', 'c: build']);
  });

  it('ignores a cancel for a request that has finished', async () => {
    await preview('a');
    cancelRequest('a');
    await preview('a');

    expect(order).toEqual(['a: build', 'a: build']);
  });

  it('forgets a request whose preparation or build throws, and goes on', async () => {
    const failed = new Error('no');
    await expect(preview('a', () => Promise.reject(failed))).rejects.toBe(failed);
    await expect(
      preview('a', () => {
        throw failed;
      })
    ).rejects.toBe(failed);
    await expect(
      runPreview('b', () => {
        throw failed;
      })
    ).rejects.toBe(failed);
    await preview('c');

    expect(order).toEqual(['c: build']);
  });

  it('keeps a preview out of an export until the export has answered', async () => {
    const { answered, finish } = startExport('export');
    const waiting = preview('a');
    await tasks();
    expect(order).toEqual(['export: start']);

    finish();
    await Promise.all([answered, waiting]);
    expect(order).toEqual(['export: start', 'export: EXPORT_RESULT', 'a: build']);
  });

  it('starts an export after the previews that came before it', async () => {
    const before = [preview('a'), preview('b')];
    const { answered, finish } = startExport('export');
    const after = preview('c');
    finish();
    await Promise.all([...before, answered, after]);

    expect(order).toEqual([
      'a: build',
      'b: build',
      'export: start',
      'export: EXPORT_RESULT',
      'c: build',
    ]);
  });

  it('starts an export after a preview that still prepares', async () => {
    let ready = (): void => undefined;
    const waiting = preview('a', () => new Promise((resolve) => (ready = resolve)));
    const { answered, finish } = startExport('export');
    finish();
    await tasks();
    expect(order).toEqual([]);

    ready();
    await Promise.all([waiting, answered]);
    expect(order).toEqual(['a: build', 'export: start', 'export: EXPORT_RESULT']);
  });

  it.each(['waits for its turn', 'prepares'])(
    'lets an export pass a preview that is cancelled while it %s',
    async (state) => {
      const first = startExport('first');
      let ready = (): void => undefined;
      const prepare = (): Promise<void> => new Promise((resolve) => (ready = resolve));
      const waiting = preview('a', state === 'prepares' ? prepare : undefined);
      cancelRequest('a');
      const second = startExport('second');
      await tasks();
      expect(order).toEqual(['first: start', 'second: start']);

      ready();
      first.finish();
      second.finish();
      await Promise.all([first.answered, second.answered, waiting]);
    }
  );

  it('keeps a cancelled preview in progress until its preparation has ended', async () => {
    let ready = (): void => undefined;
    const waiting = preview('a', () => new Promise((resolve) => (ready = resolve)));
    cancelRequest('a');
    await tasks();
    expect(__queuedPreviewIdsForTests()).toEqual(['a']);

    ready();
    await waiting;
  });

  it('does not make one export wait for another', async () => {
    const first = startExport('first');
    const second = startExport('second');
    second.finish();
    await second.answered;
    first.finish();
    await first.answered;

    expect(order).toEqual([
      'first: start',
      'second: start',
      'second: EXPORT_RESULT',
      'first: EXPORT_RESULT',
    ]);
  });

  it('lets a preview start after an export that failed', async () => {
    const failing = runExport(
      'export',
      'EXPORT_RESULT',
      () => Promise.reject(new Error('no solid')),
      'Export failed',
      () => []
    );
    await Promise.all([failing, preview('a')]);

    expect(order).toEqual(['export: ERROR', 'a: build']);
  });
});
