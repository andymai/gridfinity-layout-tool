import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { MetricSample } from '@/shared/analytics/posthog/recordMetric';
import type * as PosthogInit from '@/shared/analytics/posthog/init';
import type { WorkerMessage, WorkerResponse } from './types';
import type { KernelName } from './types';

const mocks = vi.hoisted(() => ({
  recordMetric: vi.fn<(sample: MetricSample) => void>(),
  analyticsActive: true,
}));
vi.mock('@/shared/analytics/posthog/recordMetric', () => ({ recordMetric: mocks.recordMetric }));
vi.mock('@/shared/analytics/posthog/init', async (importOriginal) => ({
  ...(await importOriginal<typeof PosthogInit>()),
  isAnalyticsActive: () => mocks.analyticsActive,
}));

import { GenerationBridge } from './GenerationBridge';
import { RequestMetrics } from './requestMetrics';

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
  return mocks.recordMetric.mock.calls.map(([sample]) => sample).filter((s) => s.name === name);
}

/** Waits for the lazily loaded sink to record what the bridge reported. */
async function flushed(): Promise<void> {
  await vi.dynamicImportSettled();
  for (let i = 0; i < 5; i++) await Promise.resolve();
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
    mocks.recordMetric.mockReset();
    mocks.analyticsActive = true;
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
    await flushed();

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
    await flushed();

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
    await flushed();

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
    await flushed();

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
    await flushed();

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
    await flushed();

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
    await flushed();

    expect(samples('generation.failures')).toHaveLength(0);
    expect(samples('generation.duration').map((s) => s.attributes.outcome)).toEqual([
      'cancelled',
      'ok',
    ]);
  });

  it('times no build while analytics is off', async () => {
    mocks.analyticsActive = false;
    bridge = await readyBridge();
    const generated = bridge.generateImmediate(DEFAULT_BIN_PARAMS);
    await vi.advanceTimersByTimeAsync(0);
    currentWorker().respond(meshResult(requestIdOf('GENERATE'), 300 * 1024 * 1024));
    await generated;
    await flushed();

    expect(samples('generation.duration')).toEqual([]);
    expect(samples('generation.queue.wait')).toEqual([]);
    expect(samples('generation.heap.peak')).toEqual([]);
  });

  it('times no build while muted, and times the next one once unmuted', async () => {
    bridge = await readyBridge();
    const unmute = bridge.requestMetrics.mute();
    const muted = bridge.generateImmediate(DEFAULT_BIN_PARAMS);
    await vi.advanceTimersByTimeAsync(0);
    currentWorker().respond(meshResult(requestIdOf('GENERATE')));
    await muted;
    await flushed();
    expect(samples('generation.duration')).toEqual([]);

    unmute();
    unmute();
    const timed = bridge.generateImmediate({ ...DEFAULT_BIN_PARAMS, width: 3 });
    await vi.advanceTimersByTimeAsync(0);
    const second = currentWorker()
      .messages.filter((m) => m.type === 'GENERATE')
      .at(-1);
    if (second?.type !== 'GENERATE') throw new Error('No second GENERATE message');
    currentWorker().respond(meshResult(second.payload.requestId));
    await timed;
    await flushed();
    expect(samples('generation.duration')).toHaveLength(1);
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
    await flushed();

    expect(samples('generation.failures')[0]?.attributes).toMatchObject({
      kind: 'bin',
      stage: 'export',
      error_class: 'kernel',
    });
    expect(samples('generation.worker.resets')[0]?.attributes).toEqual({
      reason: 'kernel_crash',
    });
  });

  it('counts a deliberate reset for a fresh kernel apart from timeouts', async () => {
    bridge = await readyBridge();
    bridge.resetWorker('Worker was reset to export the next part on a new kernel');
    await flushed();

    expect(samples('generation.worker.resets').map((s) => s.attributes)).toEqual([
      { reason: 'fresh_kernel' },
    ]);
  });
});

describe('combined export metrics', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.recordMetric.mockReset();
    mocks.analyticsActive = true;
    worker = null;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function answerCombined(unfinished?: ('lid' | 'feet')[]): void {
    const message = currentWorker().messages.find((m) => m.type === 'EXPORT_COMBINED');
    if (message?.type !== 'EXPORT_COMBINED') throw new Error('No EXPORT_COMBINED message');
    currentWorker().respond({
      type: 'COMBINED_EXPORT_RESULT',
      requestId: message.payload.requestId,
      pieces: [{ data: new ArrayBuffer(84), label: 'part' }],
      format: 'stl',
      ...(unfinished ? { unfinished } : {}),
    });
  }

  it('times no send of an untracked export, its part sends included, and still counts the resets', async () => {
    const combinedBridge = await readyBridge();
    try {
      const done = combinedBridge.exportCombined(DEFAULT_BIN_PARAMS, 'stl', { untracked: true });
      await vi.advanceTimersByTimeAsync(0);
      answerCombined(['lid', 'feet']);
      await vi.advanceTimersByTimeAsync(10);
      answerCombined();
      await vi.advanceTimersByTimeAsync(10);
      answerCombined();
      await done;
      await flushed();

      expect(samples('generation.duration')).toEqual([]);
      expect(samples('generation.failures')).toEqual([]);
      expect(samples('generation.worker.resets')).toHaveLength(2);
    } finally {
      combinedBridge.destroy();
    }
  });

  it('times no send of an untracked split export', async () => {
    const splitBridge = await readyBridge();
    try {
      const done = splitBridge.exportSplitBin(DEFAULT_BIN_PARAMS, [21], [], { untracked: true });
      await vi.advanceTimersByTimeAsync(0);
      currentWorker().respond({
        type: 'SPLIT_EXPORT_RESULT',
        requestId: requestIdOf('EXPORT_SPLIT'),
        pieces: [{ data: new ArrayBuffer(84), label: 'piece-1x1', col: 1, row: 1 }],
      });
      await done;
      await flushed();

      expect(samples('generation.duration')).toEqual([]);
    } finally {
      splitBridge.destroy();
    }
  });

  it('counts an attempt that ran out of memory on a part, and its first reset, as oom', async () => {
    const combinedBridge = await readyBridge();
    try {
      const done = combinedBridge.exportCombined(DEFAULT_BIN_PARAMS, 'stl');
      await vi.advanceTimersByTimeAsync(0);
      answerCombined(['lid', 'feet']);
      await vi.advanceTimersByTimeAsync(10);
      answerCombined();
      await vi.advanceTimersByTimeAsync(10);
      answerCombined();
      await done;
      await flushed();

      expect(samples('generation.duration').map((s) => s.attributes.outcome)).toEqual([
        'oom',
        'ok',
        'ok',
      ]);
      expect(samples('generation.failures').map((s) => s.attributes.error_class)).toEqual(['oom']);
      expect(samples('generation.worker.resets').map((s) => s.attributes.reason)).toEqual([
        'oom',
        'fresh_kernel',
      ]);
    } finally {
      combinedBridge.destroy();
    }
  });
});

describe('RequestRun', () => {
  beforeEach(() => {
    mocks.recordMetric.mockReset();
    mocks.analyticsActive = true;
  });

  it('times a held request from its last post, under its last request id', async () => {
    let clock = 0;
    const metrics = new RequestMetrics('occt-wasm', () => clock);
    const message: WorkerMessage = {
      type: 'GENERATE',
      payload: { params: DEFAULT_BIN_PARAMS, requestId: '', withLabelPlates: false },
    };
    const run = metrics.begin(message);
    let resolve: (value: string) => void = () => {};
    const tracked = run?.track(new Promise<string>((r) => (resolve = r)));

    run?.sent();
    run?.bind('first');
    clock = 10;
    run?.posted();
    run?.bind('second');
    clock = 50;
    run?.posted();
    metrics.noteHeap('first', 64 * 1024 * 1024);
    metrics.noteHeap('second', 128 * 1024 * 1024);
    clock = 80;
    resolve('done');
    await tracked;
    await flushed();

    expect(samples('generation.queue.wait').map((s) => s.value)).toEqual([50]);
    expect(samples('generation.duration').map((s) => s.value)).toEqual([30]);
    expect(samples('generation.heap.peak').map((s) => s.value)).toEqual([128 * 1024 * 1024]);
  });
});
