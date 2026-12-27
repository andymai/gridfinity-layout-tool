import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { KERNEL_CRASHED_REFUSAL } from '../../bridge/types';
import type { FaceGroupData, MeshData, WorkerResponse } from '../../bridge/types';
import { GenerationBridge } from '../../bridge/GenerationBridge';
import { installMessageHandler } from '../../bridge/bridgeMessageHandler';
import type { MessageHandlerContext } from '../../bridge/bridgeMessageHandler';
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

  /** Arrays that differ for each `n`, so a part that arrives under another name shows. */
  const solid = (n: number) => ({
    vertices: new Float32Array([n, 0, 0, n + 1, 0, 0, n, 1, 0]),
    normals: new Float32Array([0, 0, n, 0, 0, n, 0, 0, n]),
    indices: new Uint32Array([n, n + 1, n + 2]),
    edgeVertices: new Float32Array([n, 0, 0, n + 1, 0, 0]),
    triangleCount: n,
  });
  const keySolid = (n: number) => {
    const { vertices, normals, indices, triangleCount } = solid(n);
    return { vertices, normals, indices, triangleCount };
  };
  const faceGroups: readonly FaceGroupData[] = [{ start: 0, count: 3, tag: 5 }];

  const body = () => ({
    ...solid(1),
    faceGroups,
    coarseLOD: {
      vertices: new Float32Array([1, 2, 3]),
      indices: new Uint32Array([0]),
      triangleCount: 1,
    },
    labelPlates: {
      plates: [{ ...keySolid(2), seatX: 1, seatY: 2, seatZ: 3, slideY: 1 as const, widthMm: 40 }],
      omittedCount: 0,
    },
  });

  /** Each part as the preview must get it. */
  const received = () => ({
    lidMesh: { ...solid(3), faceGroups },
    stackPlateMesh: solid(4),
    slideTrayMesh: { ...solid(5), restX: 0, restY: -2, restZ: 7 },
    connectorKeyMesh: keySolid(6),
    detachableFeetMesh: solid(7),
    knifeRestMesh: solid(8),
    slantSupportMesh: solid(9),
  });
  type PartName = keyof ReturnType<typeof received>;
  const partNames = Object.keys(received()) as PartName[];

  /** The parts as the generators build them. These three carry face groups that stay in the worker. */
  const built = () => {
    const parts = received();
    return {
      ...parts,
      detachableFeetMesh: { ...parts.detachableFeetMesh, faceGroups },
      knifeRestMesh: { ...parts.knifeRestMesh, faceGroups },
      slantSupportMesh: { ...parts.slantSupportMesh, faceGroups },
    };
  };

  function buffersIn(value: unknown): ArrayBufferLike[] {
    if (ArrayBuffer.isView(value)) return [value.buffer];
    if (typeof value !== 'object' || value === null) return [];
    return Object.values(value).flatMap(buffersIn);
  }

  /** Sends a mesh the way a browser does: a buffer in the transfer list leaves the worker. */
  function sendToMainThread(
    mesh: MeshData,
    copyBuffers: boolean
  ): { arrived: MeshData; transfer: Transferable[] } {
    const worker = new EventTarget();
    const ctx: MessageHandlerContext = new GenerationBridge();
    const arrived: MeshData[] = [];
    ctx.worker = worker as Worker;
    ctx.currentRequestId = 'round-trip';
    ctx.pendingResolve = (result) => void arrived.push(result.mesh);
    installMessageHandler(ctx);

    let transfer: Transferable[] = [];
    vi.stubGlobal('self', {
      postMessage: (response: WorkerResponse, options: { transfer: Transferable[] }) => {
        transfer = options.transfer;
        const data = structuredClone(response, options);
        worker.dispatchEvent(new MessageEvent('message', { data }));
      },
    });
    setKernelInitialized('occt-wasm', false, 1);
    runGeneration(() => mesh, 'round-trip', 'test', copyBuffers);

    expect(arrived).toHaveLength(1);
    return { arrived: arrived[0], transfer };
  }

  it.each([
    ['moves the arrays', false],
    ['copies the arrays', true],
  ])('delivers all seven parts when it %s', (_, copyBuffers) => {
    const { arrived } = sendToMainThread({ ...body(), ...built() }, copyBuffers);

    expect(arrived).toEqual({ ...body(), ...received() });
  });

  it('keeps the face groups of the feet, the knife rest and the slant support in the worker', () => {
    const { arrived } = sendToMainThread({ ...body(), ...built() }, false);

    expect(arrived.detachableFeetMesh).not.toHaveProperty('faceGroups');
    expect(arrived.knifeRestMesh).not.toHaveProperty('faceGroups');
    expect(arrived.slantSupportMesh).not.toHaveProperty('faceGroups');
  });

  it('transfers each buffer once', () => {
    const mesh = { ...body(), ...built() };
    const buffers = buffersIn(mesh);
    const { transfer } = sendToMainThread(mesh, false);

    expect(transfer).toHaveLength(buffers.length);
    expect(buffers.filter((buffer) => !transfer.includes(buffer as ArrayBuffer))).toEqual([]);
  });

  it('transfers each copy once and leaves the arrays of a cached mesh alone', () => {
    const mesh = { ...body(), ...built() };
    const buffers = buffersIn(mesh);
    const { transfer } = sendToMainThread(mesh, true);

    expect(new Set(transfer).size).toBe(buffers.length);
    expect(transfer).toHaveLength(buffers.length);
    expect(buffers.filter((buffer) => transfer.includes(buffer as ArrayBuffer))).toEqual([]);
    expect(mesh).toEqual({ ...body(), ...built() });
  });

  it.each(partNames)('delivers %s without the other parts', (name) => {
    const { arrived } = sendToMainThread({ ...body(), [name]: built()[name] }, false);

    expect(arrived[name]).toEqual(received()[name]);
    expect(partNames.filter((other) => arrived[other] !== undefined)).toEqual([name]);
  });

  it('delivers a bin that has no extra parts', () => {
    const { arrived } = sendToMainThread(body(), false);

    expect(partNames.filter((name) => arrived[name] !== undefined)).toEqual([]);
  });

  it('delivers feet that have no edge lines', () => {
    const feet = { ...solid(7), edgeVertices: new Float32Array(0) };
    const { arrived, transfer } = sendToMainThread({ ...solid(1), detachableFeetMesh: feet }, true);

    expect(arrived.detachableFeetMesh?.edgeVertices).toEqual(new Float32Array(0));
    expect(transfer).toHaveLength(7);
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
