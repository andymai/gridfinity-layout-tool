import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { MetricSample } from '@/shared/analytics/posthog/init';
import type { WorkerMessage, WorkerResponse } from './types';
import type { KernelName } from './types';

const recordMetric = vi.hoisted(() => vi.fn<(sample: MetricSample) => void>());
vi.mock('@/shared/analytics/posthog/init', () => ({ recordMetric }));

import { GenerationBridge } from './GenerationBridge';
import { ExportTimeoutError, WorkerRequestError } from './bridgeTypes';
import { MeshUnavailableError } from './meshDelivery';
import { classifyFailure, describeRequest } from './requestMetrics';

class MockWorker {
  private readonly listeners = new Map<string, Array<(event: unknown) => void>>();
  readonly messages: WorkerMessage[] = [];

  postMessage(data: WorkerMessage): void {
    this.messages.push(data);
    if (data.type === 'INIT') {
      setTimeout(() => {
        this.respond({
          type: 'INIT_READY',
          isThreaded: false,
          hardwareConcurrency: 4,
          kernel: data.kernel ?? 'occt-wasm',
        });
      }, 0);
    }
  }

  respond(data: WorkerResponse): void {
    for (const handler of this.listeners.get('message') ?? []) handler({ data });
  }

  crash(message: string): void {
    for (const handler of this.listeners.get('error') ?? []) {
      handler({ message, preventDefault: () => {} });
    }
  }

  addEventListener(type: string, handler: (event: unknown) => void): void {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), handler]);
  }

  removeEventListener(type: string, handler: (event: unknown) => void): void {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((h) => h !== handler)
    );
  }

  terminate(): void {}
}

let worker: MockWorker | null = null;
vi.stubGlobal('Worker', function MockWorkerConstructor() {
  worker = new MockWorker();
  return worker;
});

function currentWorker(): MockWorker {
  if (worker === null) throw new Error('No worker yet');
  return worker;
}

function requestIdOf(type: WorkerMessage['type']): string {
  const message = currentWorker().messages.find((m) => m.type === type);
  if (!message || !('payload' in message) || !('requestId' in message.payload)) {
    throw new Error(`No ${type} message`);
  }
  return message.payload.requestId;
}

function meshResult(requestId: string, heapBytes?: number): WorkerResponse {
  return {
    type: 'MESH_RESULT',
    requestId,
    vertices: new Float32Array([1, 2, 3]),
    normals: new Float32Array([0, 0, 1]),
    indices: new Uint32Array([0]),
    edgeVertices: new Float32Array([]),
    triangleCount: 1,
    timingMs: 42,
    ...(heapBytes === undefined ? {} : { heapBytes }),
  };
}

function samples(name: string): MetricSample[] {
  return recordMetric.mock.calls.map(([sample]) => sample).filter((s) => s.name === name);
}

async function readyBridge(kernel?: KernelName): Promise<GenerationBridge> {
  const bridge = new GenerationBridge(kernel);
  const init = bridge.init();
  await vi.advanceTimersByTimeAsync(10);
  await init;
  return bridge;
}

describe('bridge generation metrics', () => {
  let bridge: GenerationBridge | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    recordMetric.mockReset();
    worker = null;
  });

  afterEach(() => {
    bridge?.destroy();
    bridge = null;
    vi.useRealTimers();
  });

  it('records one duration with the request attributes for one generation', async () => {
    bridge = await readyBridge();
    const generated = bridge.generateImmediate({ ...DEFAULT_BIN_PARAMS, width: 3, depth: 2 });
    await vi.advanceTimersByTimeAsync(0);
    currentWorker().respond(meshResult(requestIdOf('GENERATE')));
    await generated;

    const durations = samples('generation.duration');
    expect(durations).toHaveLength(1);
    expect(durations[0]).toMatchObject({
      type: 'histogram',
      unit: 'ms',
      attributes: {
        kind: 'bin',
        stage: 'exact',
        kernel: 'occt',
        outcome: 'ok',
        size: '5-16',
        complexity: expect.any(String),
        browser: expect.any(String),
        cores: expect.any(String),
      },
    });
    expect(samples('generation.queue.wait')).toHaveLength(1);
    expect(samples('generation.failures')).toHaveLength(0);
  });

  it('tags a Manifold build as a draft', async () => {
    bridge = await readyBridge('manifold');
    const generated = bridge.generateImmediate(DEFAULT_BIN_PARAMS);
    await vi.advanceTimersByTimeAsync(0);
    currentWorker().respond(meshResult(requestIdOf('GENERATE')));
    await generated;

    expect(samples('generation.duration')[0]?.attributes).toMatchObject({
      stage: 'draft',
      kernel: 'manifold',
    });
  });

  it('records the heap the worker reports with its answer', async () => {
    bridge = await readyBridge();
    const generated = bridge.generateImmediate(DEFAULT_BIN_PARAMS);
    await vi.advanceTimersByTimeAsync(0);
    currentWorker().respond(meshResult(requestIdOf('GENERATE'), 300 * 1024 * 1024));
    await generated;

    expect(samples('generation.heap.peak')).toEqual([
      expect.objectContaining({
        value: 300 * 1024 * 1024,
        attributes: { kind: 'bin', stage: 'exact' },
      }),
    ]);
  });

  it('counts a failure, its outcome and the worker reset when the kernel runs out of memory', async () => {
    bridge = await readyBridge();
    const generated = bridge.generateImmediate(DEFAULT_BIN_PARAMS);
    await vi.advanceTimersByTimeAsync(0);
    currentWorker().respond({
      type: 'ERROR',
      requestId: requestIdOf('GENERATE'),
      error: 'Geometry kernel ran out of memory',
      errorCode: 'OUT_OF_MEMORY',
    });
    await expect(generated).rejects.toThrow('out of memory');

    expect(samples('generation.failures')).toEqual([
      expect.objectContaining({
        attributes: expect.objectContaining({ kind: 'bin', stage: 'exact', error_class: 'oom' }),
      }),
    ]);
    expect(samples('generation.duration')[0]?.attributes).toMatchObject({ outcome: 'oom' });
    expect(samples('generation.worker.resets')).toEqual([
      expect.objectContaining({ attributes: { reason: 'oom' } }),
    ]);
  });

  it('counts a timeout and the reset it forces', async () => {
    bridge = await readyBridge();
    const generated = bridge.generateImmediate(DEFAULT_BIN_PARAMS);
    const rejected = expect(generated).rejects.toThrow('timed out');
    await vi.advanceTimersByTimeAsync(31_000);
    await rejected;

    expect(samples('generation.failures')[0]?.attributes).toMatchObject({
      error_class: 'timeout',
    });
    expect(samples('generation.duration')[0]?.attributes).toMatchObject({ outcome: 'timeout' });
    expect(samples('generation.worker.resets')[0]?.attributes).toEqual({ reason: 'timeout' });
  });

  it('counts a worker crash', async () => {
    bridge = await readyBridge();
    const generated = bridge.generateImmediate(DEFAULT_BIN_PARAMS);
    await vi.advanceTimersByTimeAsync(0);
    currentWorker().crash('Worker crashed');
    await expect(generated).rejects.toThrow('Worker crashed');

    expect(samples('generation.failures')[0]?.attributes).toMatchObject({
      error_class: 'worker_crash',
    });
    expect(samples('generation.worker.resets')[0]?.attributes).toEqual({
      reason: 'worker_error',
    });
  });

  it('counts no failure when a newer request cancels the build', async () => {
    bridge = await readyBridge();
    const first = bridge.generateImmediate(DEFAULT_BIN_PARAMS);
    await vi.advanceTimersByTimeAsync(0);
    const second = bridge.generateImmediate({ ...DEFAULT_BIN_PARAMS, width: 2 });
    await expect(first).rejects.toThrow('cancelled');
    await vi.advanceTimersByTimeAsync(0);
    const ids = currentWorker()
      .messages.filter((m) => m.type === 'GENERATE')
      .map((m) => (m.type === 'GENERATE' ? m.payload.requestId : ''));
    currentWorker().respond(meshResult(ids[1] ?? ''));
    await second;

    expect(samples('generation.failures')).toHaveLength(0);
    expect(samples('generation.duration').map((s) => s.attributes.outcome)).toEqual([
      'cancelled',
      'ok',
    ]);
  });

  it('counts a miss, then a hit, in the result cache', async () => {
    bridge = await readyBridge();
    const generated = bridge.generateImmediate(DEFAULT_BIN_PARAMS);
    await vi.advanceTimersByTimeAsync(0);
    currentWorker().respond(meshResult(requestIdOf('GENERATE')));
    await generated;
    await bridge.generateImmediate(DEFAULT_BIN_PARAMS);

    expect(samples('generation.cache').map((s) => s.attributes)).toEqual([
      { kind: 'bin', cache: 'memory', result: 'miss' },
      { kind: 'bin', cache: 'memory', result: 'hit' },
    ]);
  });

  it('tags an export and classifies a kernel crash', async () => {
    bridge = await readyBridge();
    const exported = bridge.exportBin(DEFAULT_BIN_PARAMS, 'stl');
    await vi.advanceTimersByTimeAsync(0);
    currentWorker().respond({
      type: 'ERROR',
      requestId: requestIdOf('EXPORT'),
      error: 'Geometry kernel crashed',
      errorCode: 'KERNEL_CRASHED',
    });
    await expect(exported).rejects.toThrow('crashed');

    expect(samples('generation.failures')[0]?.attributes).toMatchObject({
      kind: 'bin',
      stage: 'export',
      error_class: 'kernel',
    });
    expect(samples('generation.worker.resets')[0]?.attributes).toEqual({
      reason: 'kernel_crash',
    });
  });
});

describe('describeRequest', () => {
  it('returns null for a message that builds nothing', () => {
    expect(describeRequest({ type: 'CANCEL', requestId: 'x' }, 'occt-wasm')).toBeNull();
  });

  it('tags a split preview with the split stage', () => {
    const tags = describeRequest(
      {
        type: 'GENERATE_SPLIT_PREVIEW',
        payload: { params: DEFAULT_BIN_PARAMS, requestId: 'x', cutPlanesX: [], cutPlanesY: [] },
      },
      'occt-wasm'
    );
    expect(tags).toMatchObject({ kind: 'bin', stage: 'split', kernel: 'occt' });
  });

  it('tags a label plate export without a size', () => {
    const tags = describeRequest(
      {
        type: 'EXPORT_LABEL_PLATES',
        payload: { requestId: 'x', plates: [], options: {} as never, format: 'stl' },
      },
      'brepkit'
    );
    expect(tags).toEqual({
      kind: 'label_plate',
      stage: 'export',
      kernel: 'brepkit',
      size: 'none',
      complexity: 'none',
    });
  });
});

describe('classifyFailure', () => {
  const worker = (code?: ConstructorParameters<typeof WorkerRequestError>[1], causes?: string[]) =>
    new WorkerRequestError('failed', code, causes);

  it.each([
    [new Error('Generation cancelled'), true, 'cancelled', null],
    [new Error('Export superseded'), false, 'cancelled', null],
    [new ExportTimeoutError(), true, 'timeout', 'timeout'],
    [
      new Error('Generation timed out — this design may be too complex.'),
      true,
      'timeout',
      'timeout',
    ],
    [worker('OUT_OF_MEMORY'), true, 'oom', 'oom'],
    [new MeshUnavailableError(), false, 'error', 'mesh_unavailable'],
    [new Error('Worker failed to initialize: x'), false, 'error', 'init'],
    [worker('KERNEL_CRASHED'), true, 'error', 'kernel'],
    [worker('BREP_BOOLEAN_FAILED'), true, 'error', 'kernel'],
    [worker(), true, 'error', 'kernel'],
    [worker('INVALID_PARAMS'), true, 'error', 'invalid_params'],
    [worker('EMPTY_GEOMETRY'), true, 'error', 'invalid_params'],
    [
      worker('UNKNOWN', [
        'STL export failed',
        'degenerate geometry the STL writer cannot serialize',
      ]),
      true,
      'error',
      'unserializable',
    ],
    [new Error('Worker was reset after a geometry kernel crash'), true, 'error', 'worker_crash'],
  ] as const)('classifies %s', (error, posted, outcome, errorClass) => {
    expect(classifyFailure(error, posted)).toEqual({ outcome, errorClass });
  });
});
