import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { MockInstance } from 'vitest';
import { GenerationBridge } from './GenerationBridge';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { unwrap } from '@/core/result';
import { isStaleAssetError, isUnsupportedWasmError } from '@/shared/generation/wasmLoadError';
import { WorkerStartError } from '@/shared/generation/workerStartError';
import type { InitStep } from '@/shared/generation/workerStartError';
import { encodeMeshData } from '@/shared/generation/meshAsset';
import type { MeshAsset, MeshAssetRef } from '@/shared/generation/meshAsset';
import { meshAssetFile } from '@/shared/generation/meshRefs';
import { __resetMeshStoreForTests, putMeshFile } from '@/shared/generation/meshStore';
import type { BinParams, Cutout } from '@/shared/types/bin';
import { MeshUnavailableError } from './meshDelivery';
import { FeatureTag } from '@/shared/types/generation';
import { KERNEL_CRASHED_REFUSAL } from './types';
import type { ExportErrorCode, WorkerResponse, MeshResultResponse } from './types';
import { WorkerCrashedError } from './bridgeTypes';
import type { CombinedExportResult } from './bridgeTypes';
import { runAgainIfCrashed } from './crashRetry';

/**
 * Mock Worker that simulates the generation worker's message protocol.
 */
class MockWorker {
  onmessage: ((event: MessageEvent) => void) | null = null;
  private listeners: Map<string, Array<(event: unknown) => void>> = new Map();
  public terminated = false;
  public messages: unknown[] = [];

  /** Control: respond with a message as if from the worker */
  simulateResponse(data: WorkerResponse): void {
    // A browser delivers nothing from a terminated worker.
    if (this.terminated) return;
    const event = { data } as MessageEvent;
    const handlers = this.listeners.get('message') ?? [];
    for (const handler of handlers) {
      handler(event);
    }
  }

  /** Control: simulate a worker error event (e.g., WASM crash) */
  simulateError(message = 'Worker crashed'): void {
    const event = { message, preventDefault: vi.fn() } as unknown as ErrorEvent;
    const handlers = this.listeners.get('error') ?? [];
    for (const handler of handlers) {
      handler(event);
    }
  }

  postMessage(data: unknown): void {
    this.messages.push(data);

    const msgType = (data as { type: string }).type;
    // Auto-respond to INIT
    if (msgType === 'INIT') {
      // Simulates a worker that loads but hangs inside WASM init: no INIT_READY,
      // no error event, nothing.
      if (stallInit) return;
      const error = initErrors.shift() ?? initErrorMessage;
      if (error !== null) {
        setTimeout(() => {
          this.simulateResponse({ type: 'ERROR', requestId: 'init', error });
        }, 0);
        return;
      }
      const kernel = (data as { kernel?: string }).kernel ?? 'occt-wasm';
      setTimeout(() => {
        this.simulateResponse({
          type: 'INIT_READY',
          isThreaded: false,
          hardwareConcurrency: 4,
          kernel: kernel as 'occt-wasm' | 'brepkit',
        });
      }, initDelayMs);
    }
  }

  addEventListener(type: string, handler: (event: unknown) => void): void {
    const existing = this.listeners.get(type);
    if (existing) {
      existing.push(handler);
    } else {
      this.listeners.set(type, [handler]);
    }
  }

  removeEventListener(type: string, handler: (event: unknown) => void): void {
    const handlers = this.listeners.get(type);
    if (handlers) {
      const idx = handlers.indexOf(handler);
      if (idx >= 0) handlers.splice(idx, 1);
    }
  }

  terminate(): void {
    this.terminated = true;
  }
}

let mockWorkerInstance: MockWorker | null = null;
/** When true, MockWorker swallows INIT instead of replying. */
let stallInit = false;
/** Delay before MockWorker answers INIT with INIT_READY, in ms. */
let initDelayMs = 0;
/** When set, MockWorker answers INIT with an ERROR carrying this message. */
let initErrorMessage: string | null = null;
/** One error for each of the next starts, ahead of {@link initErrorMessage}. */
let initErrors: string[] = [];
/** Workers the bridge has constructed — the retry count, observed from outside. */
let workersCreated = 0;
let allWorkers: MockWorker[] = [];

// Mock the Worker constructor globally
function createMockWorkerClass() {
  return function MockWorkerConstructor() {
    workersCreated++;
    mockWorkerInstance = new MockWorker();
    allWorkers.push(mockWorkerInstance);
    return mockWorkerInstance as unknown as Worker;
  };
}
vi.stubGlobal('Worker', createMockWorkerClass());

/** Get the current mock worker instance, failing the test if it hasn't been created yet. */
function getWorker(): MockWorker {
  if (mockWorkerInstance === null) {
    throw new Error('MockWorker not yet created — call bridge.init() first');
  }
  return mockWorkerInstance;
}

describe('GenerationBridge', () => {
  let bridge: GenerationBridge;
  let fetchSpy: MockInstance<typeof fetch>;

  beforeEach(() => {
    fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    mockWorkerInstance = null;
    stallInit = false;
    initDelayMs = 0;
    initErrorMessage = null;
    initErrors = [];
    workersCreated = 0;
    allWorkers = [];
    bridge = new GenerationBridge();
    vi.useFakeTimers();
  });

  afterEach(() => {
    bridge.destroy();
    vi.useRealTimers();
    fetchSpy.mockRestore();
  });

  describe('the cause of a failed start', () => {
    const failure = async (start: Promise<void>): Promise<WorkerStartError> => {
      const error: unknown = await start.catch((e: unknown) => e);
      if (error instanceof WorkerStartError) return error;
      throw new Error(`not a failed start: ${String(error)}`);
    };
    const steps: InitStep[] = ['loaded', 'download', 'compile', 'fonts'];
    const report = (step: InitStep): void =>
      getWorker().simulateResponse({ type: 'INIT_PROGRESS', step });

    beforeEach(() => {
      stallInit = true;
    });

    it('asks for a script that did not load past the browser cache, then starts again', async () => {
      let answer = (_response: Response): void => undefined;
      fetchSpy.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      const failed = failure(bridge.init());

      getWorker().simulateError('');
      await vi.advanceTimersByTimeAsync(0);
      expect(fetchSpy).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining('generation.worker'),
        expect.objectContaining({ cache: 'reload' })
      );
      expect(workersCreated).toBe(1);

      const headers = { server: 'Vercel', 'x-vercel-mitigated': 'challenge' };
      answer(new Response('denied', { status: 403, headers }));
      await vi.advanceTimersByTimeAsync(0);
      expect(workersCreated).toBe(2);

      getWorker().simulateError('');
      const error = await failed;
      expect(error.script).toEqual({ status: 403, server: 'Vercel', mitigated: 'challenge' });
      expect(error.lastStep).toBe('none');
      expect(error.message).not.toMatch(/403|Vercel/);
      expect(isStaleAssetError(error)).toBe(true);
    });

    it('starts again when the request for the script fails', async () => {
      const failed = failure(bridge.init());
      getWorker().simulateError('');
      await vi.advanceTimersByTimeAsync(0);
      expect(workersCreated).toBe(2);

      getWorker().simulateError('');
      expect((await failed).script).toEqual({ status: 0, server: 'unknown', mitigated: null });
    });

    it('keeps the step of the first try when only the second one did not load the script', async () => {
      fetchSpy.mockResolvedValue(new Response(null, { status: 404 }));
      const failed = failure(bridge.init());
      report('loaded');
      await vi.advanceTimersByTimeAsync(60_000);
      expect(fetchSpy).not.toHaveBeenCalled();

      getWorker().simulateError('');
      const error = await failed;
      expect(error.script?.status).toBe(404);
      expect([error.firstTryStep, error.lastStep]).toEqual(['loaded', 'none']);
    });

    it('waits at most 5 seconds for the script', async () => {
      fetchSpy.mockImplementation(
        (_url, options) =>
          new Promise((_resolve, reject) => {
            options?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
          })
      );
      void bridge.init().catch(() => undefined);
      getWorker().simulateError('');

      await vi.advanceTimersByTimeAsync(4_999);
      expect(workersCreated).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(workersCreated).toBe(2);
    });

    it('stops at once when the bridge is destroyed while it asks for the script', async () => {
      fetchSpy.mockReturnValue(new Promise(() => undefined));
      const assertion = expect(bridge.init()).rejects.toThrow('Bridge destroyed');
      getWorker().simulateError('');
      await vi.advanceTimersByTimeAsync(0);

      bridge.destroy();
      await assertion;
      expect(workersCreated).toBe(1);
    });

    it.each(['destroy', 'hardResetWorker'] as const)(
      'cancels the request for the script on %s',
      async (stop) => {
        fetchSpy.mockReturnValue(new Promise(() => undefined));
        void bridge.init().catch(() => undefined);
        getWorker().simulateError('');
        await vi.advanceTimersByTimeAsync(0);
        const signal = fetchSpy.mock.calls[0]?.[1]?.signal;
        expect(signal?.aborted).toBe(false);

        bridge[stop]();
        expect(signal?.aborted).toBe(true);
      }
    );

    it('keeps the start of a reset when the older request for the script ends', async () => {
      let answer = (_response: Response): void => undefined;
      fetchSpy.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      const assertion = expect(bridge.init()).rejects.toThrow('Bridge destroyed');
      getWorker().simulateError('');
      await vi.advanceTimersByTimeAsync(0);

      bridge.hardResetWorker();
      answer(new Response('script'));
      await vi.advanceTimersByTimeAsync(0);
      expect(workersCreated).toBe(2);

      bridge.destroy();
      await assertion;
    });

    it.each(['none', ...steps])('reads %s as the last step of a stopped worker', async (step) => {
      const reached = ['none', ...steps].indexOf(step);
      const failed = failure(bridge.init());
      for (let attempt = 0; attempt < 2; attempt++) {
        steps.slice(0, reached).forEach(report);
        await vi.advanceTimersByTimeAsync(60_000);
      }

      const error = await failed;
      expect(error.lastStep).toBe(step);
      expect(error.message).toMatch(/did not report ready within 60s/);
      expect(error.script).toBeUndefined();
      expect(isStaleAssetError(error)).toBe(false);
      expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('gives a new step no more time, but gives a download that goes on more', async () => {
      void bridge.init().catch(() => undefined);
      report('loaded');
      await vi.advanceTimersByTimeAsync(20_000);
      report('download');
      await vi.advanceTimersByTimeAsync(20_000);
      report('download');
      await vi.advanceTimersByTimeAsync(30_000);
      report('compile');
      report('fonts');
      await vi.advanceTimersByTimeAsync(29_999);
      expect(workersCreated).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(workersCreated).toBe(2);
    });

    it.each([
      ['download', { reloadEngine: true }],
      ['compile', { reloadEngine: true }],
      ['fonts', {}],
    ] as const)('after a failure at %s, starts again with %o', async (step, options) => {
      void bridge.init().catch(() => undefined);
      report(step);
      getWorker().simulateResponse({
        type: 'ERROR',
        requestId: '__init__',
        error: 'Kernel init failed: OCCT WASM fetch failed: 404',
      });
      await vi.advanceTimersByTimeAsync(0);

      expect(allWorkers.map((worker) => worker.messages[0])).toEqual([
        { type: 'INIT', kernel: 'occt-wasm' },
        { type: 'INIT', kernel: 'occt-wasm', ...options },
      ]);
    });
  });

  describe('init', () => {
    it('creates a worker and resolves on INIT_READY', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      expect(mockWorkerInstance).not.toBeNull();
      expect(getWorker().messages[0]).toEqual({ type: 'INIT', kernel: 'occt-wasm' });
    });

    it('passes kernel name from constructor in INIT message', async () => {
      const brepkitBridge = new GenerationBridge('brepkit');
      const initPromise = brepkitBridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      expect(getWorker().messages[0]).toEqual({ type: 'INIT', kernel: 'brepkit' });
      brepkitBridge.destroy();
    });

    it('rejects instead of hanging when the worker never reports ready', async () => {
      stallInit = true;
      const initPromise = bridge.init();
      const assertion = expect(initPromise).rejects.toThrow(/did not report ready within 60s/);

      // Two attempts: init() retries once, and the retry stalls the same way.
      await vi.advanceTimersByTimeAsync(60_000);
      await vi.advanceTimersByTimeAsync(60_000);

      await assertion;
    });

    it('keeps waiting while the kernel download reports progress', async () => {
      stallInit = true;
      const initPromise = bridge.init();

      for (let i = 0; i < 4; i++) {
        await vi.advanceTimersByTimeAsync(30_000);
        getWorker().simulateResponse({ type: 'INIT_PROGRESS', step: 'loaded' });
      }
      await vi.advanceTimersByTimeAsync(30_000);
      getWorker().simulateResponse({
        type: 'INIT_READY',
        isThreaded: false,
        hardwareConcurrency: 4,
        kernel: 'occt-wasm',
      });

      await expect(initPromise).resolves.toBeUndefined();
      expect(workersCreated).toBe(1);
    });

    it('fails an attempt 60 seconds after its last progress report', async () => {
      stallInit = true;
      const initPromise = bridge.init();
      const assertion = expect(initPromise).rejects.toThrow(/did not report ready within 60s/);

      await vi.advanceTimersByTimeAsync(30_000);
      getWorker().simulateResponse({ type: 'INIT_PROGRESS', step: 'loaded' });

      await vi.advanceTimersByTimeAsync(59_999);
      expect(workersCreated).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(workersCreated).toBe(2);

      await vi.advanceTimersByTimeAsync(60_000);
      await assertion;
    });

    it('settles a pending init when the bridge is destroyed instead of timing out later', async () => {
      stallInit = true;
      const initPromise = bridge.init();
      const assertion = expect(initPromise).rejects.toThrow('Bridge destroyed');

      bridge.destroy();
      await assertion;

      // The attempt's timeout is disarmed with it: no retry worker, no late rejection.
      await vi.advanceTimersByTimeAsync(120_000);
      expect(workersCreated).toBe(1);
    });

    it('does not fire the init timeout once the worker reports ready', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await expect(initPromise).resolves.toBeUndefined();

      // Past the timeout the resolved promise must stay resolved, and the timer
      // must not leave a dangling rejection behind.
      await vi.advanceTimersByTimeAsync(120_000);
      await expect(bridge.init()).resolves.toBeUndefined();
    });

    it('returns cached promise on multiple init calls', async () => {
      const p1 = bridge.init();
      const p2 = bridge.init();
      expect(p1).toBe(p2);

      await vi.advanceTimersByTimeAsync(10);
      await p1;
    });

    it('rejects if bridge is destroyed', async () => {
      bridge.destroy();
      await expect(bridge.init()).rejects.toThrow('destroyed');
    });

    it('retries a transient init failure on a second worker', async () => {
      initErrorMessage = 'Kernel init failed: Failed to fetch';
      const assertion = expect(bridge.init()).rejects.toThrow(/first attempt/);
      await vi.advanceTimersByTimeAsync(10);
      await assertion;

      expect(workersCreated).toBe(2);
    });

    it('does not retry when the browser cannot compile the kernel', async () => {
      // Safari below 16.4 has no SIMD, so opcode 0xfd (253) is unparseable. The
      // retry would re-download megabytes to fail identically.
      initErrorMessage =
        "Kernel init failed: Aborted(CompileError: WebAssembly.Module doesn't parse at byte 51: " +
        'invalid opcode 253, in function at index 18).';
      const assertion = expect(bridge.init()).rejects.toThrow(/invalid opcode 253/);
      await vi.advanceTimersByTimeAsync(10);
      await assertion;

      expect(workersCreated).toBe(1);
      // No retry means no wrapping, so the original message reaches telemetry intact.
      await expect(bridge.init()).rejects.not.toThrow(/first attempt/);
      expect(workersCreated).toBe(1);
    });
  });

  describe('init of two bridges at once', () => {
    let second: GenerationBridge;

    function controlPage(controller: object | null): void {
      Object.defineProperty(navigator, 'serviceWorker', {
        configurable: true,
        value: { controller },
      });
    }

    function startBoth(): { first: Promise<string>; second: Promise<string> } {
      const outcome = (start: Promise<void>): Promise<string> =>
        start.then(
          () => 'ready',
          (error: unknown) => String(error)
        );
      return { first: outcome(bridge.init()), second: outcome(second.init()) };
    }

    beforeEach(() => {
      stallInit = true;
      second = new GenerationBridge('manifold');
      controlPage({});
    });

    afterEach(() => {
      second.destroy();
      Reflect.deleteProperty(navigator, 'serviceWorker');
    });

    it('loads the second worker after the first one reports, under a service worker', async () => {
      void startBoth();
      expect(workersCreated).toBe(1);

      allWorkers[0].simulateResponse({ type: 'INIT_PROGRESS', step: 'loaded' });
      await vi.advanceTimersByTimeAsync(0);

      expect(workersCreated).toBe(2);
      expect(allWorkers[1].messages).toEqual([{ type: 'INIT', kernel: 'manifold' }]);
    });

    it('loads both workers at once without a service worker', () => {
      controlPage(null);
      void startBoth();
      expect(workersCreated).toBe(2);
    });

    it('puts the retry of a failed load behind the worker that waits', async () => {
      void startBoth();

      allWorkers[0].simulateError('');
      await vi.advanceTimersByTimeAsync(10);
      expect(allWorkers.map((worker) => worker.messages[0])).toEqual([
        { type: 'INIT', kernel: 'occt-wasm' },
        { type: 'INIT', kernel: 'manifold' },
      ]);

      allWorkers[1].simulateResponse({ type: 'INIT_PROGRESS', step: 'loaded' });
      await vi.advanceTimersByTimeAsync(0);
      expect(workersCreated).toBe(3);
      expect(allWorkers[2].messages).toEqual([{ type: 'INIT', kernel: 'occt-wasm' }]);
    });

    it('waits at most 5 seconds for a worker that does not report', async () => {
      void startBoth();
      await vi.advanceTimersByTimeAsync(4_999);
      expect(workersCreated).toBe(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(workersCreated).toBe(2);
    });

    it('creates no worker for a bridge that is destroyed while it waits', async () => {
      const starts = startBoth();
      second.destroy();
      await expect(starts.second).resolves.toMatch('Bridge destroyed');

      allWorkers[0].simulateResponse({ type: 'INIT_PROGRESS', step: 'loaded' });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(workersCreated).toBe(1);
    });

    it('creates one worker for a bridge that is reset while it waits', async () => {
      void startBoth();
      second.hardResetWorker();
      expect(workersCreated).toBe(1);

      allWorkers[0].simulateResponse({ type: 'INIT_PROGRESS', step: 'loaded' });
      await vi.advanceTimersByTimeAsync(10_000);
      expect(workersCreated).toBe(2);
    });

    it.each([
      ['destroyed', () => bridge.destroy()],
      ['reset', () => bridge.hardResetWorker()],
    ])('stops a loading worker that is %s before the next one loads', async (_cause, stop) => {
      void startBoth();
      stop();
      expect(allWorkers.map((worker) => worker.terminated)).toEqual([true]);

      await vi.advanceTimersByTimeAsync(0);
      expect(allWorkers.map((worker) => worker.messages[0])).toEqual([
        { type: 'INIT', kernel: 'occt-wasm' },
        { type: 'INIT', kernel: 'manifold' },
      ]);
    });

    it('creates no worker for the bridges that wait when all are destroyed', async () => {
      void startBoth();
      bridge.destroy();
      second.destroy();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(workersCreated).toBe(1);
    });
  });

  describe('generate', () => {
    it('sends GENERATE message after debounce', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      // Start generation (will debounce)
      const genPromise = bridge.generate(DEFAULT_BIN_PARAMS);

      // Before debounce: no GENERATE message yet
      const generateMessages = getWorker().messages.filter(
        (m) => (m as { type: string }).type === 'GENERATE'
      );
      expect(generateMessages.length).toBe(0);

      // Advance past debounce (200ms)
      await vi.advanceTimersByTimeAsync(200);

      const afterDebounce = getWorker().messages.filter(
        (m) => (m as { type: string }).type === 'GENERATE'
      );
      expect(afterDebounce.length).toBe(1);

      // Simulate result
      const msg = afterDebounce[0] as { payload: { requestId: string } };
      getWorker().simulateResponse({
        type: 'MESH_RESULT',
        requestId: msg.payload.requestId,
        vertices: new Float32Array([1, 2, 3]),
        normals: new Float32Array([0, 0, 1]),
        indices: new Uint32Array([0]),
        edgeVertices: new Float32Array([]),
        triangleCount: 1,
        timingMs: 42,
      });

      const result = await genPromise;
      expect(result.mesh.triangleCount).toBe(1);
      expect(result.timingMs).toBe(42);
    });

    it('cancels previous request when new one arrives', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      // First request
      const p1 = bridge.generate(DEFAULT_BIN_PARAMS);

      // Second request before debounce expires (cancels first)
      await vi.advanceTimersByTimeAsync(100);
      const p2 = bridge.generate({ ...DEFAULT_BIN_PARAMS, width: 3 });

      // First should reject with 'cancelled'
      await expect(p1).rejects.toThrow('cancelled');

      // Advance past debounce for second request
      await vi.advanceTimersByTimeAsync(200);

      const generateMessages = getWorker().messages.filter(
        (m) => (m as { type: string }).type === 'GENERATE'
      );
      expect(generateMessages.length).toBe(1); // Only second request sent

      // Complete second request
      const msg = generateMessages[0] as { payload: { requestId: string } };
      getWorker().simulateResponse({
        type: 'MESH_RESULT',
        requestId: msg.payload.requestId,
        vertices: new Float32Array([1, 2, 3]),
        normals: new Float32Array([0, 0, 1]),
        indices: new Uint32Array([0]),
        edgeVertices: new Float32Array([]),
        triangleCount: 1,
        timingMs: 10,
      });

      const result = await p2;
      expect(result.mesh.triangleCount).toBe(1);
    });

    it('rejects on ERROR response', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      const genPromise = bridge.generate(DEFAULT_BIN_PARAMS);
      await vi.advanceTimersByTimeAsync(200);

      const generateMessages = getWorker().messages.filter(
        (m) => (m as { type: string }).type === 'GENERATE'
      );
      const msg = generateMessages[0] as { payload: { requestId: string } };

      getWorker().simulateResponse({
        type: 'ERROR',
        requestId: msg.payload.requestId,
        error: 'Out of memory',
      });

      await expect(genPromise).rejects.toThrow('Out of memory');
    });

    it('calls progress callback', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      const progressCalls: Array<{ stage: string; progress: number }> = [];
      const genPromise = bridge.generate(DEFAULT_BIN_PARAMS, (stage, progress) => {
        progressCalls.push({ stage, progress });
      });
      await vi.advanceTimersByTimeAsync(200);

      const generateMessages = getWorker().messages.filter(
        (m) => (m as { type: string }).type === 'GENERATE'
      );
      const msg = generateMessages[0] as { payload: { requestId: string } };

      // Simulate progress updates
      getWorker().simulateResponse({
        type: 'PROGRESS',
        requestId: msg.payload.requestId,
        stage: 'shell',
        progress: 0.5,
      });

      expect(progressCalls).toEqual([{ stage: 'shell', progress: 0.5 }]);

      // Complete
      getWorker().simulateResponse({
        type: 'MESH_RESULT',
        requestId: msg.payload.requestId,
        vertices: new Float32Array(9),
        normals: new Float32Array(9),
        indices: new Uint32Array([0, 1, 2]),
        edgeVertices: new Float32Array([]),
        triangleCount: 1,
        timingMs: 5,
      });

      await genPromise;
    });

    it('rejects if bridge is destroyed', async () => {
      bridge.destroy();
      await expect(bridge.generate(DEFAULT_BIN_PARAMS)).rejects.toThrow('destroyed');
    });
  });

  // Label plates are opt-in per request, but the dedup cache is keyed on params.
  // Without the flag in the key, a no-plates result (layout planner, thumbnail
  // regeneration) would satisfy a later designer request and the plates would
  // vanish purely on call order.
  describe('label plate opt-in', () => {
    async function generateAndRespond(withPlates: boolean) {
      const promise = withPlates
        ? bridge.generateImmediate(DEFAULT_BIN_PARAMS, undefined, true)
        : bridge.generateImmediate(DEFAULT_BIN_PARAMS);
      await vi.advanceTimersByTimeAsync(10);
      const messages = getWorker().messages.filter(
        (m) => (m as { type: string }).type === 'GENERATE'
      );
      const last = messages[messages.length - 1] as {
        payload: { requestId: string; withLabelPlates?: boolean };
      };
      getWorker().simulateResponse({
        type: 'MESH_RESULT',
        requestId: last.payload.requestId,
        vertices: new Float32Array([1, 2, 3]),
        normals: new Float32Array([0, 0, 1]),
        indices: new Uint32Array([0]),
        edgeVertices: new Float32Array([]),
        triangleCount: 1,
        timingMs: 1,
      });
      await promise;
      return { sent: last.payload, count: messages.length };
    }

    it('defaults to off and forwards the flag when opted in', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      const off = await generateAndRespond(false);
      expect(off.sent.withLabelPlates).toBe(false);

      const on = await generateAndRespond(true);
      expect(on.sent.withLabelPlates).toBe(true);
    });

    it('does not serve a plate request from a no-plate cache entry', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      const first = await generateAndRespond(false);
      // Same params, now wanting plates — must reach the worker, not the cache.
      const second = await generateAndRespond(true);

      expect(second.count).toBeGreaterThan(first.count);
      expect(second.sent.withLabelPlates).toBe(true);
    });
  });

  describe('generation timeout recovery', () => {
    /** Drive a generation that never responds until its timeout fires. */
    async function timeOutAGeneration(): Promise<MockWorker> {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;
      const wedged = getWorker();

      const genPromise = bridge.generate(DEFAULT_BIN_PARAMS);
      // Attach the rejection handler before advancing time so the timeout
      // rejection (which fires mid-advance) is never momentarily unhandled.
      const rejection = expect(genPromise).rejects.toThrow('timed out');
      await vi.advanceTimersByTimeAsync(200); // past debounce -> GENERATE posted
      // Worker never answers — advance past the generation timeout budget.
      await vi.advanceTimersByTimeAsync(31_000);
      await rejection;
      return wedged;
    }

    it('terminates the wedged worker and starts a fresh one on timeout', async () => {
      const wedged = await timeOutAGeneration();

      expect(wedged.terminated).toBe(true);
      // A replacement worker was created eagerly (different instance).
      expect(mockWorkerInstance).not.toBe(wedged);
    });

    it('lets the next generation succeed on the fresh worker after a timeout', async () => {
      const wedged = await timeOutAGeneration();

      // Let the replacement worker finish its INIT handshake.
      await vi.advanceTimersByTimeAsync(10);
      const fresh = getWorker();
      expect(fresh).not.toBe(wedged);

      const genPromise = bridge.generate({ ...DEFAULT_BIN_PARAMS, width: 3 });
      await vi.advanceTimersByTimeAsync(200);

      const generateMessages = fresh.messages.filter(
        (m) => (m as { type: string }).type === 'GENERATE'
      );
      expect(generateMessages.length).toBe(1); // routed to the fresh worker

      const msg = generateMessages[0] as { payload: { requestId: string } };
      fresh.simulateResponse({
        type: 'MESH_RESULT',
        requestId: msg.payload.requestId,
        vertices: new Float32Array([1, 2, 3]),
        normals: new Float32Array([0, 0, 1]),
        indices: new Uint32Array([0]),
        edgeVertices: new Float32Array([]),
        triangleCount: 1,
        timingMs: 7,
      });

      const result = await genPromise;
      expect(result.mesh.triangleCount).toBe(1);
    });
  });

  describe('generateImmediate', () => {
    it('sends GENERATE message without debounce', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      const genPromise = bridge.generateImmediate(DEFAULT_BIN_PARAMS);

      // Dispatched after the worker-ready microtask, but with no debounce wait.
      await vi.advanceTimersByTimeAsync(0);
      const generateMessages = getWorker().messages.filter(
        (m) => (m as { type: string }).type === 'GENERATE'
      );
      expect(generateMessages.length).toBe(1);

      // Complete the generation to avoid unhandled rejection in afterEach
      const msg = generateMessages[0] as { payload: { requestId: string } };
      getWorker().simulateResponse({
        type: 'MESH_RESULT',
        requestId: msg.payload.requestId,
        vertices: new Float32Array(9),
        normals: new Float32Array(9),
        indices: new Uint32Array([0, 1, 2]),
        edgeVertices: new Float32Array([]),
        triangleCount: 1,
        timingMs: 1,
      });
      await genPromise;
    });
  });

  describe('cancel', () => {
    it('sends CANCEL message and rejects pending promise', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      const genPromise = bridge.generate(DEFAULT_BIN_PARAMS);
      await vi.advanceTimersByTimeAsync(200); // Past debounce

      // Attach rejection handler BEFORE cancel to prevent unhandled rejection
      const rejection = expect(genPromise).rejects.toThrow('cancelled');
      bridge.cancel();
      await rejection;

      const cancelMessages = getWorker().messages.filter(
        (m) => (m as { type: string }).type === 'CANCEL'
      );
      expect(cancelMessages.length).toBe(1);
    });

    it('clears pending debounce timer', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      const genPromise = bridge.generate(DEFAULT_BIN_PARAMS);
      // Attach handler before cancel to prevent unhandled rejection
      const rejection = expect(genPromise).rejects.toThrow('cancelled');
      // Cancel before debounce fires
      bridge.cancel();
      await rejection;

      // Advance time - no GENERATE should have been sent
      await vi.advanceTimersByTimeAsync(500);
      const generateMessages = getWorker().messages.filter(
        (m) => (m as { type: string }).type === 'GENERATE'
      );
      expect(generateMessages.length).toBe(0);
    });
  });

  describe('exportSplitBin', () => {
    it('sends EXPORT_SPLIT message and resolves with pieces', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      // Start the async export (it awaits init internally, which is already done)
      const splitPromise = bridge.exportSplitBin(DEFAULT_BIN_PARAMS, [21], []);

      // Let the microtask queue flush so the message is posted
      await vi.advanceTimersByTimeAsync(0);

      // Find the EXPORT_SPLIT message
      const splitMsg = getWorker().messages.find(
        (m) => (m as { type: string }).type === 'EXPORT_SPLIT'
      ) as {
        type: string;
        payload: { requestId: string; cutPlanesX: number[]; cutPlanesY: number[] };
      };
      expect(splitMsg).toBeDefined();
      expect(splitMsg.payload.cutPlanesX).toEqual([21]);
      expect(splitMsg.payload.cutPlanesY).toEqual([]);

      getWorker().simulateResponse({
        type: 'SPLIT_EXPORT_RESULT',
        requestId: splitMsg.payload.requestId,
        pieces: [
          { data: new ArrayBuffer(100), label: 'piece-1x1', col: 1, row: 1 },
          { data: new ArrayBuffer(100), label: 'piece-2x1', col: 2, row: 1 },
        ],
      });

      const result = await splitPromise;
      expect(result.pieces).toHaveLength(2);
      expect(result.pieces[0].label).toBe('piece-1x1');
    });

    it('resolves with the labels that do not fit', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      const splitPromise = bridge.exportSplitBin(DEFAULT_BIN_PARAMS, [21], []);
      await vi.advanceTimersByTimeAsync(0);
      const msg = getWorker().messages.find(
        (m) => (m as { type: string }).type === 'EXPORT_SPLIT'
      ) as { type: string; payload: { requestId: string } };

      const labelTextOverflow = [{ scope: 'compartment' as const, index: 1 }];
      getWorker().simulateResponse({
        type: 'SPLIT_EXPORT_RESULT',
        requestId: msg.payload.requestId,
        pieces: [{ data: new ArrayBuffer(84), label: 'piece-1x1', col: 1, row: 1 }],
        labelTextOverflow,
      });

      expect((await splitPromise).labelTextOverflow).toEqual(labelTextOverflow);
    });

    it('rejects on error', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      const splitPromise = bridge.exportSplitBin(DEFAULT_BIN_PARAMS, [21], []);

      await vi.advanceTimersByTimeAsync(0);

      const splitMsg = getWorker().messages.find(
        (m) => (m as { type: string }).type === 'EXPORT_SPLIT'
      ) as { type: string; payload: { requestId: string } };

      getWorker().simulateResponse({
        type: 'ERROR',
        requestId: splitMsg.payload.requestId,
        error: 'Split failed',
      });

      await expect(splitPromise).rejects.toThrow('Split failed');
    });

    it('rejects when bridge is destroyed', async () => {
      bridge.destroy();
      await expect(bridge.exportSplitBin(DEFAULT_BIN_PARAMS, [], [])).rejects.toThrow(
        'Bridge has been destroyed'
      );
    });
  });

  describe('exportCombined', () => {
    // The lid is its own 3MF object, painted per triangle from these groups;
    // without them its text prints in the lid colour.
    it('resolves with the lid face groups alongside the bin ones', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      const combinedPromise = bridge.exportCombined(DEFAULT_BIN_PARAMS, 'stl');
      await vi.advanceTimersByTimeAsync(0);

      const msg = getWorker().messages.find(
        (m) => (m as { type: string }).type === 'EXPORT_COMBINED'
      ) as { type: string; payload: { requestId: string } };
      expect(msg).toBeDefined();

      const faceGroups = [{ start: 0, count: 3, tag: FeatureTag.BASE }];
      const lidFaceGroups = [{ start: 0, count: 3, tag: FeatureTag.TEXT }];
      getWorker().simulateResponse({
        type: 'COMBINED_EXPORT_RESULT',
        requestId: msg.payload.requestId,
        pieces: [
          { data: new ArrayBuffer(84), label: 'bin' },
          { data: new ArrayBuffer(84), label: 'lid' },
        ],
        format: 'stl',
        faceGroups,
        lidFaceGroups,
      });

      const result = await combinedPromise;
      expect(result.faceGroups).toEqual(faceGroups);
      expect(result.lidFaceGroups).toEqual(lidFaceGroups);
    });

    it('resolves with the labels that do not fit', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      const combinedPromise = bridge.exportCombined(DEFAULT_BIN_PARAMS, 'stl');
      await vi.advanceTimersByTimeAsync(0);
      const msg = getWorker().messages.find(
        (m) => (m as { type: string }).type === 'EXPORT_COMBINED'
      ) as { type: string; payload: { requestId: string } };

      const labelTextOverflow = [{ scope: 'compartment' as const, index: 1 }];
      getWorker().simulateResponse({
        type: 'COMBINED_EXPORT_RESULT',
        requestId: msg.payload.requestId,
        pieces: [{ data: new ArrayBuffer(84), label: 'bin' }],
        format: 'stl',
        labelTextOverflow,
      });

      expect((await combinedPromise).labelTextOverflow).toEqual(labelTextOverflow);
    });

    it('resolves a plate export with the count of texts that do not fit', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      const platesPromise = bridge.exportLabelPlates(
        [{ widthU: 1, text: 'M3' }],
        {
          textMode: 'flat',
          textDepthMm: 0.4,
          textDefaults: DEFAULT_BIN_PARAMS.textDefaults,
          v1Channels: true,
        },
        'stl'
      );
      await vi.advanceTimersByTimeAsync(0);
      const msg = getWorker().messages.find(
        (m) => (m as { type: string }).type === 'EXPORT_LABEL_PLATES'
      ) as { type: string; payload: { requestId: string } };

      getWorker().simulateResponse({
        type: 'BASEPLATE_EXPORT_RESULT',
        requestId: msg.payload.requestId,
        data: new ArrayBuffer(84),
        format: 'stl',
        fileName: 'plates.stl',
        textOverflowCount: 1,
      });

      expect((await platesPromise).textOverflowCount).toBe(1);
    });

    type CombinedRequest = { type: string; payload: { requestId: string; only?: string } };

    function combinedRequests(worker: MockWorker): CombinedRequest[] {
      return worker.messages.filter(
        (m) => (m as { type: string }).type === 'EXPORT_COMBINED'
      ) as CombinedRequest[];
    }

    function onlyCombinedRequest(worker: MockWorker): CombinedRequest {
      const requests = combinedRequests(worker);
      expect(requests).toHaveLength(1);
      return requests[0];
    }

    /** Wrapped, so awaiting the start does not await the export. */
    async function startCombined(
      onProgress?: (progress: number) => void,
      rerunAfterCrash?: boolean
    ): Promise<{ readonly done: Promise<unknown> }> {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;
      const done = bridge
        .exportCombined(DEFAULT_BIN_PARAMS, 'stl', { onProgress, rerunAfterCrash })
        .catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(0);
      return { done };
    }

    const piece = (label: string) => ({ data: new ArrayBuffer(84), label });

    it('exports the parts left after the kernel ran out of memory, each on a new worker', async () => {
      const onProgress = vi.fn();
      const { done } = await startCombined(onProgress);
      const first = getWorker();
      const firstRequest = onlyCombinedRequest(first);
      expect(firstRequest.payload.only).toBeUndefined();

      const faceGroups = [{ start: 0, count: 3, tag: FeatureTag.BASE }];
      first.simulateResponse({
        type: 'COMBINED_EXPORT_RESULT',
        requestId: firstRequest.payload.requestId,
        pieces: [piece('bin')],
        format: 'stl',
        faceGroups,
        unfinished: ['lid', 'feet'],
      });
      await vi.advanceTimersByTimeAsync(10);

      const lidWorker = getWorker();
      expect(lidWorker).not.toBe(first);
      expect(first.terminated).toBe(true);
      const lidRequest = onlyCombinedRequest(lidWorker);
      expect(lidRequest.payload.only).toBe('lid');
      const lidFaceGroups = [{ start: 0, count: 3, tag: FeatureTag.TEXT }];
      lidWorker.simulateResponse({
        type: 'COMBINED_EXPORT_RESULT',
        requestId: lidRequest.payload.requestId,
        pieces: [piece('lid'), piece('lid-baseplate')],
        format: 'stl',
        lidFaceGroups,
      });
      await vi.advanceTimersByTimeAsync(10);

      const feetWorker = getWorker();
      expect(feetWorker).not.toBe(lidWorker);
      expect(lidWorker.terminated).toBe(true);
      const feetRequest = onlyCombinedRequest(feetWorker);
      expect(feetRequest.payload.only).toBe('feet');
      feetWorker.simulateResponse({
        type: 'COMBINED_EXPORT_RESULT',
        requestId: feetRequest.payload.requestId,
        pieces: [piece('feet')],
        format: 'stl',
      });

      const result = (await done) as CombinedExportResult;
      expect(result.pieces.map((p) => p.label)).toEqual(['bin', 'lid', 'lid-baseplate', 'feet']);
      expect(result.faceGroups).toEqual(faceGroups);
      expect(result.lidFaceGroups).toEqual(lidFaceGroups);
      expect(result).not.toHaveProperty('unfinished');
      expect(onProgress).toHaveBeenLastCalledWith(1);
      expect(feetWorker.terminated).toBe(false);
    });

    const outOfMemory = (worker: MockWorker): void =>
      worker.simulateResponse({
        type: 'ERROR',
        requestId: onlyCombinedRequest(worker).payload.requestId,
        error: 'Combined export failed: Geometry kernel ran out of memory',
        errorCode: 'OUT_OF_MEMORY',
      });

    // The worker that ran out may hold the heap of earlier previews.
    it('runs the whole export once more on a new worker when the bin runs out', async () => {
      const { done } = await startCombined();
      const first = getWorker();
      const generation = bridge.generate(DEFAULT_BIN_PARAMS).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(300);

      outOfMemory(first);
      await vi.advanceTimersByTimeAsync(10);

      // The crash reply already replaced the worker; a second reset would
      // orphan that worker's start.
      expect(workersCreated).toBe(2);
      const second = getWorker();
      expect(second).not.toBe(first);
      // The generation that ran on the old worker waits, and runs again on the
      // new worker once the export is done.
      expect(generateRequests(second)).toHaveLength(0);
      expect(await stateOf(generation)).toBe('pending');
      const request = onlyCombinedRequest(second);
      expect(request.payload.only).toBeUndefined();
      second.simulateResponse({
        type: 'COMBINED_EXPORT_RESULT',
        requestId: request.payload.requestId,
        pieces: [piece('bin'), piece('lid')],
        format: 'stl',
      });

      const result = (await done) as CombinedExportResult;
      expect(result.pieces.map((p) => p.label)).toEqual(['bin', 'lid']);
      expect(workersCreated).toBe(2);
      await vi.advanceTimersByTimeAsync(0);
      expect(generateRequests(second)).toHaveLength(1);
    });

    const generateRequests = (worker: MockWorker): unknown[] =>
      worker.messages.filter((m) => (m as { type: string }).type === 'GENERATE');

    /** Settles to 'pending' while `promise` has not settled. */
    const stateOf = (promise: Promise<unknown>): Promise<unknown> =>
      Promise.race([promise, Promise.resolve('pending')]);

    // The preview hook ignores a cancelled generation, so a cancel would leave
    // the preview on its loading state until the next edit.
    it('holds a preview in its debounce while the bin runs again, then runs it', async () => {
      const { done } = await startCombined();
      const first = getWorker();
      const generation = bridge.generate(DEFAULT_BIN_PARAMS).catch((e: unknown) => e);

      outOfMemory(first);
      await vi.advanceTimersByTimeAsync(2_000);

      const second = getWorker();
      expect(generateRequests(second)).toHaveLength(0);
      expect(await stateOf(generation)).toBe('pending');

      second.simulateResponse({
        type: 'COMBINED_EXPORT_RESULT',
        requestId: onlyCombinedRequest(second).payload.requestId,
        pieces: [piece('bin')],
        format: 'stl',
      });
      await done;
      await vi.advanceTimersByTimeAsync(0);

      expect(generateRequests(second)).toHaveLength(1);
      expect(await stateOf(generation)).toBe('pending');
    });

    it('holds a preview in its debounce while a part runs, then runs it', async () => {
      const { done } = await startCombined();
      const first = getWorker();
      const generation = bridge.generate(DEFAULT_BIN_PARAMS).catch((e: unknown) => e);
      first.simulateResponse({
        type: 'COMBINED_EXPORT_RESULT',
        requestId: onlyCombinedRequest(first).payload.requestId,
        pieces: [piece('bin')],
        format: 'stl',
        unfinished: ['lid'],
      });
      await vi.advanceTimersByTimeAsync(2_000);

      const lidWorker = getWorker();
      expect(generateRequests(lidWorker)).toHaveLength(0);
      expect(await stateOf(generation)).toBe('pending');

      lidWorker.simulateResponse({
        type: 'COMBINED_EXPORT_RESULT',
        requestId: onlyCombinedRequest(lidWorker).payload.requestId,
        pieces: [piece('lid')],
        format: 'stl',
      });
      await done;
      await vi.advanceTimersByTimeAsync(0);

      expect(generateRequests(lidWorker)).toHaveLength(1);
    });

    /** Start an export whose bin answers with a part left, and wait for that part's request. */
    async function startPartRecovery() {
      const { done } = await startCombined();
      const first = getWorker();
      first.simulateResponse({
        type: 'COMBINED_EXPORT_RESULT',
        requestId: onlyCombinedRequest(first).payload.requestId,
        pieces: [piece('bin')],
        format: 'stl',
        unfinished: ['lid'],
      });
      await vi.advanceTimersByTimeAsync(10);
      return { done, lidWorker: getWorker() };
    }

    it('holds a preview that an edit requests while a part runs, then runs it', async () => {
      const { done, lidWorker } = await startPartRecovery();

      const generation = bridge.generate(DEFAULT_BIN_PARAMS).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(2_000);

      expect(generateRequests(lidWorker)).toHaveLength(0);
      expect(await stateOf(generation)).toBe('pending');

      lidWorker.simulateResponse({
        type: 'COMBINED_EXPORT_RESULT',
        requestId: onlyCombinedRequest(lidWorker).payload.requestId,
        pieces: [piece('lid')],
        format: 'stl',
      });
      await done;
      await vi.advanceTimersByTimeAsync(0);

      expect(generateRequests(lidWorker)).toHaveLength(1);
    });

    it('leaves a held preview to the newer export that supersedes the one that held it', async () => {
      const { done: older, lidWorker } = await startPartRecovery();
      const generation = bridge.generate(DEFAULT_BIN_PARAMS).catch((e: unknown) => e);

      const newer = bridge.exportCombined(DEFAULT_BIN_PARAMS, 'stl').catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(10);
      expect(await older).toMatchObject({ message: 'Export superseded' });
      expect(generateRequests(lidWorker)).toHaveLength(0);

      const newerRequest = combinedRequests(lidWorker).find((r) => r.payload.only === undefined);
      if (!newerRequest) throw new Error('the newer export sent no request');
      lidWorker.simulateResponse({
        type: 'COMBINED_EXPORT_RESULT',
        requestId: newerRequest.payload.requestId,
        pieces: [piece('bin')],
        format: 'stl',
      });
      await newer;
      await vi.advanceTimersByTimeAsync(0);

      expect(generateRequests(lidWorker)).toHaveLength(1);
      expect(await stateOf(generation)).toBe('pending');
    });

    // A newer export sent before the older one's answer lands on a worker
    // that the older one's parts left crashed, and the worker refuses it.
    it('runs a newer export again when the crashed worker refuses it', async () => {
      const { done: older } = await startCombined();
      const worker = getWorker();
      const newer = bridge.exportCombined(DEFAULT_BIN_PARAMS, 'stl').catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(0);
      const [olderRequest, newerRequest] = combinedRequests(worker);

      worker.simulateResponse({
        type: 'COMBINED_EXPORT_RESULT',
        requestId: olderRequest.payload.requestId,
        pieces: [piece('bin')],
        format: 'stl',
        unfinished: ['lid'],
      });
      worker.simulateResponse({
        type: 'ERROR',
        requestId: newerRequest.payload.requestId,
        error: KERNEL_CRASHED_REFUSAL,
        errorCode: 'KERNEL_CRASHED',
      });
      await vi.advanceTimersByTimeAsync(10);

      const replacement = getWorker();
      expect(replacement).not.toBe(worker);
      const retry = onlyCombinedRequest(replacement);
      expect(retry.payload.only).toBeUndefined();
      replacement.simulateResponse({
        type: 'COMBINED_EXPORT_RESULT',
        requestId: retry.payload.requestId,
        pieces: [piece('bin'), piece('lid')],
        format: 'stl',
      });

      expect(((await newer) as CombinedExportResult).pieces.map((p) => p.label)).toEqual([
        'bin',
        'lid',
      ]);
      expect(await older).toMatchObject({ message: 'Export superseded' });
    });

    // The older request's crash reply resets the worker under the newer one,
    // which waited in the worker's queue and did no work.
    it('runs a newer export again when an older one runs out of memory under it', async () => {
      const { done: older } = await startCombined();
      const worker = getWorker();
      const newer = bridge.exportCombined(DEFAULT_BIN_PARAMS, 'stl').catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(0);
      const [olderRequest] = combinedRequests(worker);

      worker.simulateResponse({
        type: 'ERROR',
        requestId: olderRequest.payload.requestId,
        error: 'Combined export failed: Geometry kernel ran out of memory',
        errorCode: 'OUT_OF_MEMORY',
      });
      await vi.advanceTimersByTimeAsync(10);

      const replacement = getWorker();
      expect(replacement).not.toBe(worker);
      const retry = onlyCombinedRequest(replacement);
      replacement.simulateResponse({
        type: 'COMBINED_EXPORT_RESULT',
        requestId: retry.payload.requestId,
        pieces: [piece('bin')],
        format: 'stl',
      });

      expect(((await newer) as CombinedExportResult).pieces.map((p) => p.label)).toEqual(['bin']);
      expect(await older).toMatchObject({ message: 'Export superseded' });
    });

    it('keeps the out-of-memory error when the bin runs out on a new worker too', async () => {
      const { done } = await startCombined();
      const first = getWorker();

      outOfMemory(first);
      await vi.advanceTimersByTimeAsync(10);
      const second = getWorker();
      expect(second).not.toBe(first);
      outOfMemory(second);

      expect(await done).toMatchObject({ code: 'OUT_OF_MEMORY' });
      await vi.advanceTimersByTimeAsync(10);
      expect(combinedRequests(getWorker())).toHaveLength(0);
    });

    it('rejects when a part runs out of memory on its own worker', async () => {
      const { done } = await startCombined();
      const first = getWorker();
      first.simulateResponse({
        type: 'COMBINED_EXPORT_RESULT',
        requestId: onlyCombinedRequest(first).payload.requestId,
        pieces: [piece('bin')],
        format: 'stl',
        unfinished: ['lid', 'feet'],
      });
      await vi.advanceTimersByTimeAsync(10);

      const lidWorker = getWorker();
      lidWorker.simulateResponse({
        type: 'ERROR',
        requestId: onlyCombinedRequest(lidWorker).payload.requestId,
        error: 'Combined export failed: Geometry kernel ran out of memory',
        errorCode: 'OUT_OF_MEMORY',
      });

      expect(await done).toMatchObject({ code: 'OUT_OF_MEMORY' });
      await vi.advanceTimersByTimeAsync(10);
      expect(combinedRequests(getWorker())).toHaveLength(0);
    });

    describe('with a second try after a crash', () => {
      const fail = (errorCode: ExportErrorCode): void =>
        getWorker().simulateResponse({
          type: 'ERROR',
          requestId: onlyCombinedRequest(getWorker()).payload.requestId,
          error: 'Combined export failed: Geometry kernel failed',
          errorCode,
        });
      const answerWith = (label: string, unfinished?: 'lid'[]): void =>
        getWorker().simulateResponse({
          type: 'COMBINED_EXPORT_RESULT',
          requestId: onlyCombinedRequest(getWorker()).payload.requestId,
          pieces: [piece(label)],
          format: 'stl',
          unfinished,
        });
      const settle = () => vi.advanceTimersByTimeAsync(10);
      const sent = (): number =>
        allWorkers.reduce((sum, worker) => sum + combinedRequests(worker).length, 0);

      it('runs a bin that crashed the kernel once more, only when it is asked to', async () => {
        const { done } = await startCombined(undefined, true);
        fail('KERNEL_CRASHED');
        await settle();
        answerWith('bin');
        expect(((await done) as CombinedExportResult).pieces.map((p) => p.label)).toEqual(['bin']);
        expect(sent()).toBe(2);

        const alone = bridge.exportCombined(DEFAULT_BIN_PARAMS, 'stl').catch((e: unknown) => e);
        await settle();
        const requests = combinedRequests(getWorker());
        getWorker().simulateResponse({
          type: 'ERROR',
          requestId: requests[requests.length - 1].payload.requestId,
          error: 'Combined export failed: Geometry kernel crashed',
          errorCode: 'KERNEL_CRASHED',
        });
        expect(await alone).toMatchObject({ code: 'KERNEL_CRASHED' });
        await settle();
        expect(sent()).toBe(3);
      });

      it('stops after two tries, whatever stopped each of them', async () => {
        const { done } = await startCombined(undefined, true);
        fail('OUT_OF_MEMORY');
        await settle();
        fail('KERNEL_CRASHED');

        expect(await done).toMatchObject({ code: 'KERNEL_CRASHED' });
        await settle();
        expect(sent()).toBe(2);
      });

      it('has one second try for the bin and its parts together', async () => {
        const { done } = await startCombined(undefined, true);
        fail('KERNEL_CRASHED');
        await settle();
        answerWith('bin', ['lid']);
        await settle();
        fail('KERNEL_CRASHED');

        expect(await done).toMatchObject({ code: 'KERNEL_CRASHED' });
        await settle();
        expect(sent()).toBe(3);
      });

      it.each([
        { why: 'fails without a crash', code: 'BREP_BOOLEAN_FAILED', again: true },
        {
          why: 'crashes when no second try was asked for',
          code: 'KERNEL_CRASHED',
          again: undefined,
        },
      ] as const)('builds a part once when it $why', async ({ code, again }) => {
        const { done } = await startCombined(undefined, again);
        answerWith('bin', ['lid']);
        await settle();
        fail(code);

        expect(await done).toMatchObject({ code });
        await settle();
        expect(sent()).toBe(2);
      });

      it('runs again after the worker itself died, only when it is asked to', async () => {
        const { done } = await startCombined(undefined, true);
        getWorker().simulateError('memory access out of bounds');
        await settle();
        answerWith('bin');
        expect(((await done) as CombinedExportResult).pieces.map((p) => p.label)).toEqual(['bin']);
        expect(sent()).toBe(2);

        const alone = bridge.exportCombined(DEFAULT_BIN_PARAMS, 'stl').catch((e: unknown) => e);
        await settle();
        getWorker().simulateError('memory access out of bounds');
        expect(await alone).toMatchObject({ message: 'memory access out of bounds' });
        await settle();
        expect(sent()).toBe(3);
      });

      it('builds a part that crashed once more, and keeps the bin', async () => {
        const { done } = await startCombined(undefined, true);
        answerWith('bin', ['lid']);
        await settle();
        fail('KERNEL_CRASHED');
        await settle();
        answerWith('lid');

        expect(((await done) as CombinedExportResult).pieces.map((p) => p.label)).toEqual([
          'bin',
          'lid',
        ]);
        expect(sent()).toBe(3);
      });

      it('does not build a part again that has no memory on a new worker', async () => {
        const { done } = await startCombined(undefined, true);
        answerWith('bin', ['lid']);
        await settle();
        fail('OUT_OF_MEMORY');

        expect(await done).toMatchObject({ code: 'OUT_OF_MEMORY' });
        await settle();
        expect(sent()).toBe(2);
      });
    });

    it('stops, and leaves the worker alone, when a newer combined export starts', async () => {
      const { done } = await startCombined();
      const first = getWorker();
      first.simulateResponse({
        type: 'COMBINED_EXPORT_RESULT',
        requestId: onlyCombinedRequest(first).payload.requestId,
        pieces: [piece('bin')],
        format: 'stl',
        unfinished: ['lid', 'feet'],
      });
      await vi.advanceTimersByTimeAsync(10);
      const lidWorker = getWorker();
      onlyCombinedRequest(lidWorker);

      const newer = bridge.exportCombined(DEFAULT_BIN_PARAMS, 'stl');
      void newer.catch(() => undefined);
      await vi.advanceTimersByTimeAsync(10);

      expect(await done).toMatchObject({ message: 'Export superseded' });
      expect(getWorker()).toBe(lidWorker);
      expect(lidWorker.terminated).toBe(false);
      const requests = combinedRequests(lidWorker);
      expect(requests).toHaveLength(2);
      expect(requests[1].payload.only).toBeUndefined();
    });
  });

  describe('export timeouts', () => {
    it('rejects exportBin when the worker never responds', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      // Fire the export and let the message reach the worker, but never respond.
      const exportPromise = bridge.exportBin(DEFAULT_BIN_PARAMS, 'stl');
      // Attach a no-op catch so the rejection is observed before assertions.
      const settled = exportPromise.catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(0);

      const exportMsg = getWorker().messages.find(
        (m) => (m as { type: string }).type === 'EXPORT'
      ) as { payload: { requestId: string } };
      expect(exportMsg).toBeDefined();
      const wedged = getWorker();

      // Export timeout is the complexity budget (BASE 30s for a default bin)
      // scaled by EXPORT_TIMEOUT_MULTIPLIER (×4 = 120s); advance well past it.
      await vi.advanceTimersByTimeAsync(180_000);

      const result = await settled;
      expect(result).toBeInstanceOf(Error);
      expect((result as Error).message).toMatch(/timed out/i);

      // A worker wedged in a synchronous export can't process a CANCEL, so the
      // bridge terminates it instead of posting one.
      expect(wedged.terminated).toBe(true);
      const cancelMessages = wedged.messages.filter(
        (m) => (m as { type: string }).type === 'CANCEL'
      );
      expect(cancelMessages.length).toBe(0);
    });

    it('recovers the worker so generation works after an export timeout', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;
      const wedged = getWorker();

      const settled = bridge.exportBin(DEFAULT_BIN_PARAMS, 'stl').catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(0);
      await vi.advanceTimersByTimeAsync(180_000); // never answered -> timeout
      expect(await settled).toBeInstanceOf(Error);
      expect(wedged.terminated).toBe(true);

      // Replacement worker finishes its INIT handshake, then a generation runs.
      await vi.advanceTimersByTimeAsync(10);
      const fresh = getWorker();
      expect(fresh).not.toBe(wedged);

      const genPromise = bridge.generate(DEFAULT_BIN_PARAMS);
      await vi.advanceTimersByTimeAsync(200);
      const genMsg = fresh.messages.find((m) => (m as { type: string }).type === 'GENERATE') as {
        payload: { requestId: string };
      };
      expect(genMsg).toBeDefined();
      fresh.simulateResponse({
        type: 'MESH_RESULT',
        requestId: genMsg.payload.requestId,
        vertices: new Float32Array([1, 2, 3]),
        normals: new Float32Array([0, 0, 1]),
        indices: new Uint32Array([0]),
        edgeVertices: new Float32Array([]),
        triangleCount: 1,
        timingMs: 4,
      });
      expect((await genPromise).mesh.triangleCount).toBe(1);
    });

    it('clears the timeout when the export resolves', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      const exportPromise = bridge.exportBin(DEFAULT_BIN_PARAMS, 'stl');
      await vi.advanceTimersByTimeAsync(0);

      const exportMsg = getWorker().messages.find(
        (m) => (m as { type: string }).type === 'EXPORT'
      ) as { payload: { requestId: string } };

      getWorker().simulateResponse({
        type: 'EXPORT_RESULT',
        requestId: exportMsg.payload.requestId,
        data: new ArrayBuffer(8),
        format: 'stl',
        fileName: 'bin.stl',
      });

      const result = await exportPromise;
      expect(result.format).toBe('stl');

      // Past the timeout — should NOT spuriously reject after the fact.
      await vi.advanceTimersByTimeAsync(120_000);
      // No assertion needed — if a stale timer fires, the test would crash on
      // a now-removed pending entry. The fact that we got here is the proof.
    });
  });

  describe('deduplication', () => {
    /** Helper: init bridge, generate with DEFAULT_BIN_PARAMS, and complete successfully. */
    async function initAndGenerate(): Promise<void> {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      const genPromise = bridge.generate(DEFAULT_BIN_PARAMS);
      await vi.advanceTimersByTimeAsync(200);

      const generateMessages = getWorker().messages.filter(
        (m) => (m as { type: string }).type === 'GENERATE'
      );
      const msg = generateMessages[0] as { payload: { requestId: string } };
      getWorker().simulateResponse({
        type: 'MESH_RESULT',
        requestId: msg.payload.requestId,
        vertices: new Float32Array([1, 2, 3]),
        normals: new Float32Array([0, 0, 1]),
        indices: new Uint32Array([0]),
        edgeVertices: new Float32Array([]),
        triangleCount: 1,
        timingMs: 42,
      });

      await genPromise;
    }

    it('returns cached result for identical params', async () => {
      await initAndGenerate();

      // Second call with identical params should resolve immediately
      const result = await bridge.generate(DEFAULT_BIN_PARAMS);
      expect(result.mesh.triangleCount).toBe(1);
      expect(result.timingMs).toBe(42);

      // No new GENERATE messages should have been sent
      const generateMessages = getWorker().messages.filter(
        (m) => (m as { type: string }).type === 'GENERATE'
      );
      expect(generateMessages.length).toBe(1); // Only the first one
    });

    it('does not cache when params differ', async () => {
      await initAndGenerate();

      // Different params should send a new request
      const genPromise = bridge.generate({ ...DEFAULT_BIN_PARAMS, width: 3 });
      await vi.advanceTimersByTimeAsync(200);

      const generateMessages = getWorker().messages.filter(
        (m) => (m as { type: string }).type === 'GENERATE'
      );
      expect(generateMessages.length).toBe(2); // First + new one

      // Complete the second request
      const msg = generateMessages[1] as { payload: { requestId: string } };
      getWorker().simulateResponse({
        type: 'MESH_RESULT',
        requestId: msg.payload.requestId,
        vertices: new Float32Array([4, 5, 6]),
        normals: new Float32Array([0, 1, 0]),
        indices: new Uint32Array([0]),
        edgeVertices: new Float32Array([]),
        triangleCount: 2,
        timingMs: 50,
      });

      const result = await genPromise;
      expect(result.mesh.triangleCount).toBe(2);
    });

    // Returning to a shape this bridge already built is the commonest edit in
    // a parametric designer — toggle a feature on and back off, drag a slider
    // home, step a value up then down. A single-slot cache had already
    // evicted it, so every round trip re-ran the kernel for geometry the tab
    // computed seconds earlier.
    it('serves the earlier params again after an intervening edit', async () => {
      await initAndGenerate();

      const away = bridge.generate({ ...DEFAULT_BIN_PARAMS, width: 3 });
      await vi.advanceTimersByTimeAsync(200);
      const sent = getWorker().messages.filter((m) => (m as { type: string }).type === 'GENERATE');
      const msg = sent[1] as { payload: { requestId: string } };
      getWorker().simulateResponse({
        type: 'MESH_RESULT',
        requestId: msg.payload.requestId,
        vertices: new Float32Array([4, 5, 6]),
        normals: new Float32Array([0, 1, 0]),
        indices: new Uint32Array([0]),
        edgeVertices: new Float32Array([]),
        triangleCount: 2,
        timingMs: 50,
      });
      await away;

      const back = await bridge.generate(DEFAULT_BIN_PARAMS);
      expect(back.mesh.triangleCount).toBe(1);
      expect(
        getWorker().messages.filter((m) => (m as { type: string }).type === 'GENERATE').length
      ).toBe(2);
    });

    it('generateImmediate also uses cache', async () => {
      await initAndGenerate();

      const result = await bridge.generateImmediate(DEFAULT_BIN_PARAMS);
      expect(result.mesh.triangleCount).toBe(1);

      const generateMessages = getWorker().messages.filter(
        (m) => (m as { type: string }).type === 'GENERATE'
      );
      expect(generateMessages.length).toBe(1);
    });

    it('cache is cleared on destroy', async () => {
      await initAndGenerate();

      bridge.destroy();
      await expect(bridge.generate(DEFAULT_BIN_PARAMS)).rejects.toThrow('destroyed');
    });

    it('does not serve stale cache after cancel', async () => {
      await initAndGenerate();

      // Start a new generation with different params, then cancel
      const genPromise = bridge.generate({ ...DEFAULT_BIN_PARAMS, width: 5 });
      await vi.advanceTimersByTimeAsync(200);

      const rejection = expect(genPromise).rejects.toThrow('cancelled');
      bridge.cancel();
      await rejection;

      // Retry with the original params — should still re-dispatch because
      // the last *successful* result was for DEFAULT_BIN_PARAMS, which
      // should still be cached
      const result = await bridge.generate(DEFAULT_BIN_PARAMS);
      expect(result.mesh.triangleCount).toBe(1);

      // Only 2 GENERATE messages total (initial + the cancelled one)
      const generateMessages = getWorker().messages.filter(
        (m) => (m as { type: string }).type === 'GENERATE'
      );
      expect(generateMessages.length).toBe(2);
    });

    it('does not cache failed generation', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      // First generation fails
      const failPromise = bridge.generate(DEFAULT_BIN_PARAMS);
      await vi.advanceTimersByTimeAsync(200);

      const msgs1 = getWorker().messages.filter((m) => (m as { type: string }).type === 'GENERATE');
      const msg1 = msgs1[0] as { payload: { requestId: string } };
      getWorker().simulateResponse({
        type: 'ERROR',
        requestId: msg1.payload.requestId,
        error: 'OCCT failure',
      });
      await expect(failPromise).rejects.toThrow('OCCT failure');

      // Retry with same params — should re-dispatch (not serve cached error)
      const retryPromise = bridge.generate(DEFAULT_BIN_PARAMS);
      await vi.advanceTimersByTimeAsync(200);

      const msgs2 = getWorker().messages.filter((m) => (m as { type: string }).type === 'GENERATE');
      expect(msgs2.length).toBe(2); // Both dispatched

      // Complete the retry
      const msg2 = msgs2[1] as { payload: { requestId: string } };
      getWorker().simulateResponse({
        type: 'MESH_RESULT',
        requestId: msg2.payload.requestId,
        vertices: new Float32Array([1, 2, 3]),
        normals: new Float32Array([0, 0, 1]),
        indices: new Uint32Array([0]),
        edgeVertices: new Float32Array([]),
        triangleCount: 1,
        timingMs: 10,
      });

      const result = await retryPromise;
      expect(result.mesh.triangleCount).toBe(1);
    });

    it('does not cross-contaminate bin and baseplate caches when interleaved', async () => {
      await initAndGenerate(); // bin cache is warm (triangleCount=1)

      // Start a bin generation with different params (will be cancelled by baseplate)
      const binPromise = bridge.generate({ ...DEFAULT_BIN_PARAMS, width: 4 });
      await vi.advanceTimersByTimeAsync(200);

      // Supersede with a baseplate request — this cancels the in-flight bin request
      const rejection = expect(binPromise).rejects.toThrow('cancelled');
      const bpPromise = bridge.generateBaseplate(
        {
          width: 2,
          depth: 2,
          gridUnitMm: 42,
          magnetHoles: false,
          magnetDiameter: 6.5,
          magnetDepth: 2.4,
          paddingLeft: 0,
          paddingRight: 0,
          paddingFront: 0,
          paddingBack: 0,
          fractionalEdgeX: 'end',
          fractionalEdgeY: 'end',
        },
        () => {}
      );
      await rejection;
      await vi.advanceTimersByTimeAsync(200);

      // Complete the baseplate request
      const bpMsgs = getWorker().messages.filter(
        (m) => (m as { type: string }).type === 'GENERATE_BASEPLATE'
      );
      const bpMsg = bpMsgs[0] as { payload: { requestId: string } };
      getWorker().simulateResponse({
        type: 'MESH_RESULT',
        requestId: bpMsg.payload.requestId,
        vertices: new Float32Array([7, 8, 9]),
        normals: new Float32Array([0, 0, 1]),
        indices: new Uint32Array([0]),
        edgeVertices: new Float32Array([]),
        triangleCount: 99,
        timingMs: 20,
      });

      const bpResult = await bpPromise;
      expect(bpResult.mesh.triangleCount).toBe(99);

      // Now verify bin cache still returns the original result (not baseplate data)
      const binResult = await bridge.generate(DEFAULT_BIN_PARAMS);
      expect(binResult.mesh.triangleCount).toBe(1); // Original cached bin result
    });
  });

  describe('types', () => {
    it('MeshResultResponse supports optional faceGroups', () => {
      const response: MeshResultResponse = {
        type: 'MESH_RESULT',
        requestId: 'test',
        vertices: new Float32Array(0),
        normals: new Float32Array(0),
        indices: new Uint32Array(0),
        edgeVertices: new Float32Array(0),
        triangleCount: 0,
        timingMs: 10,
        faceGroups: [{ start: 0, count: 3, tag: 0 }],
      };
      expect(response.faceGroups).toHaveLength(1);
      expect(response.faceGroups?.[0].tag).toBe(0);
    });
  });

  describe('destroy', () => {
    it('terminates the worker', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      bridge.destroy();
      expect(getWorker().terminated).toBe(true);
    });

    it('sets isDestroyed flag', () => {
      expect(bridge.isDestroyed).toBe(false);
      bridge.destroy();
      expect(bridge.isDestroyed).toBe(true);
    });

    it('is idempotent', () => {
      bridge.destroy();
      bridge.destroy(); // Should not throw
      expect(bridge.isDestroyed).toBe(true);
    });
  });

  describe('mesh delivery', () => {
    type Posted = {
      type: string;
      hash?: string;
      payload?: { requestId: string; params: BinParams };
    };

    const missing: MeshAssetRef = {
      name: 'gone',
      hash: '5'.repeat(64),
      triangleCount: 4,
      sizeMm: { x: 30, y: 30, z: 30 },
      bytes: 1,
    };
    const cutout: Cutout = {
      id: 'c1',
      shape: 'mesh',
      meshId: 'm1',
      x: 5,
      y: 5,
      width: 30,
      depth: 30,
      cutDepth: 10,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
    };

    async function makeAsset(): Promise<MeshAsset> {
      const positions = new Float32Array([0, 0, 0, 30, 0, 0, 0, 30, 0, 0, 0, 30]);
      const indices = new Uint32Array([0, 2, 1, 0, 1, 3, 0, 3, 2, 1, 2, 3]);
      return {
        name: 'tool',
        data: unwrap(await encodeMeshData(positions, indices)),
        triangleCount: 4,
        sizeMm: { x: 30, y: 30, z: 30 },
        outlines: [
          [
            { x: 0, y: 0 },
            { x: 30, y: 0 },
            { x: 0, y: 30 },
          ],
        ],
      };
    }

    const posted = (): Posted[] => getWorker().messages as Posted[];
    const ofType = (type: string): Posted[] => posted().filter((m) => m.type === type);

    function answer(message: Posted): void {
      getWorker().simulateResponse({
        type: 'MESH_RESULT',
        requestId: message.payload?.requestId ?? '',
        vertices: new Float32Array(0),
        normals: new Float32Array(0),
        indices: new Uint32Array(0),
        edgeVertices: new Float32Array(0),
        triangleCount: 0,
        timingMs: 1,
      });
    }

    beforeEach(async () => {
      vi.useRealTimers();
      __resetMeshStoreForTests();
      await bridge.init();
    });

    it('sends a mesh file once, ahead of the request, which carries only its ref', async () => {
      const params = {
        ...DEFAULT_BIN_PARAMS,
        cutouts: [cutout],
        meshAssets: { m1: await makeAsset() },
      };

      const first = bridge.generateImmediate(params);
      await vi.waitFor(() => expect(ofType('GENERATE')).toHaveLength(1));
      expect(posted().map((m) => m.type)).toEqual(['INIT', 'PUT_MESH', 'GENERATE']);
      const sentEntry = ofType('GENERATE')[0].payload?.params.meshAssets?.m1;
      expect(sentEntry).not.toHaveProperty('data');
      expect(sentEntry).toHaveProperty('hash', ofType('PUT_MESH')[0].hash);
      answer(ofType('GENERATE')[0]);
      await first;

      const second = bridge.generateImmediate({ ...params, height: params.height + 1 });
      await vi.waitFor(() => expect(ofType('GENERATE')).toHaveLength(2));
      expect(ofType('PUT_MESH')).toHaveLength(1);
      answer(ofType('GENERATE')[1]);
      await second;
    });

    it('builds a design whose mesh file is missing without its pocket, and caches nothing', async () => {
      const params = { ...DEFAULT_BIN_PARAMS, cutouts: [cutout], meshAssets: { m1: missing } };

      const first = bridge.generateImmediate(params);
      await vi.waitFor(() => expect(ofType('GENERATE')).toHaveLength(1));
      expect(ofType('GENERATE')[0].payload?.params.cutouts).toEqual([]);
      answer(ofType('GENERATE')[0]);
      expect((await first).meshesPending).toBe(true);

      const again = bridge.generateImmediate(params);
      await vi.waitFor(() => expect(ofType('GENERATE')).toHaveLength(2));
      answer(ofType('GENERATE')[1]);
      await again;
    });

    it('counts a mesh file that arrives before a reset sends the preview again', async () => {
      const file = await meshAssetFile(await makeAsset());
      if (!file) throw new Error('the asset did not encode');
      const params = { ...DEFAULT_BIN_PARAMS, cutouts: [cutout], meshAssets: { m1: file.ref } };

      const preview = bridge.generateImmediate(params);
      await vi.waitFor(() => expect(ofType('GENERATE')).toHaveLength(1));
      expect(ofType('GENERATE')[0].payload?.params.cutouts).toEqual([]);

      await putMeshFile(file.bytes);
      bridge.hardResetWorker();
      await vi.waitFor(() => expect(ofType('GENERATE')).toHaveLength(1));
      expect(ofType('GENERATE')[0].payload?.params.cutouts).toEqual([cutout]);
      answer(ofType('GENERATE')[0]);

      const result = await preview;
      expect(result.meshesPending).toBeUndefined();
      expect(result.pendingCutouts).toBeUndefined();
    });

    it('refuses to export a design whose mesh file is missing', async () => {
      const params = { ...DEFAULT_BIN_PARAMS, cutouts: [cutout], meshAssets: { m1: missing } };
      await expect(bridge.exportBin(params, 'stl')).rejects.toBeInstanceOf(MeshUnavailableError);
      expect(ofType('EXPORT')).toEqual([]);
    });

    it("sends the divider fit sample without the design's mesh files, even a missing one", async () => {
      const params = { ...DEFAULT_BIN_PARAMS, cutouts: [cutout], meshAssets: { m1: missing } };
      const sample = bridge.exportDividerFitSample('stl', params);
      sample.catch(() => {});
      await vi.waitFor(() => expect(ofType('EXPORT_DIVIDER_FIT_SAMPLE')).toHaveLength(1));
      const sent = ofType('EXPORT_DIVIDER_FIT_SAMPLE')[0].payload?.params;
      expect(sent?.meshAssets).toBeUndefined();
      expect(sent?.cutouts).toEqual([]);
      expect(ofType('PUT_MESH')).toEqual([]);
    });

    it('keeps the latest export when an older one finishes gathering its meshes last', async () => {
      const prepare = bridge.prepareMeshes.bind(bridge);
      let releaseOlder: () => void = () => {};
      const olderGathered = new Promise<void>((resolve) => {
        releaseOlder = resolve;
      });
      vi.spyOn(bridge, 'prepareMeshes')
        .mockImplementationOnce(async (message) => {
          await olderGathered;
          return prepare(message);
        })
        .mockImplementation(prepare);

      const older = bridge.exportBin({ ...DEFAULT_BIN_PARAMS, height: 3 }, 'stl');
      const newer = bridge.exportBin({ ...DEFAULT_BIN_PARAMS, height: 4 }, 'stl');
      await vi.waitFor(() => expect(ofType('EXPORT')).toHaveLength(1));
      releaseOlder();

      await expect(older).rejects.toThrow('Export superseded');
      expect(ofType('EXPORT')).toHaveLength(1);
      const posted = ofType('EXPORT')[0];
      expect(posted.payload?.params.height).toBe(4);

      getWorker().simulateResponse({
        type: 'EXPORT_RESULT',
        requestId: posted.payload?.requestId ?? '',
        data: new ArrayBuffer(8),
        format: 'stl',
        fileName: 'bin.stl',
      });
      await expect(newer).resolves.toMatchObject({ fileName: 'bin.stl' });
    });
  });

  // A caller that runs a lost export again would otherwise take the slot back
  // from the newer export, which is still on its way.
  it.each([
    ['a crash', 'Export superseded'],
    ['a reset', 'Export superseded'],
    ['an ordinary failure', 'Export failed: no solid'],
  ])('after a newer export has its slot, %s gives an older one: %s', async (cause, message) => {
    const initPromise = bridge.init();
    await vi.advanceTimersByTimeAsync(10);
    await initPromise;
    const older = bridge.exportBin(DEFAULT_BIN_PARAMS, 'stl').catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(0);
    const { payload } = getWorker().messages.find(
      (m) => (m as { type: string }).type === 'EXPORT'
    ) as { payload: { requestId: string } };

    const gathering = new Promise<never>(() => {});
    vi.spyOn(bridge, 'prepareMeshes').mockReturnValueOnce(gathering);
    void bridge.exportBin(DEFAULT_BIN_PARAMS, 'stl');
    if (cause === 'a reset') bridge.hardResetWorker();
    else
      getWorker().simulateResponse({
        type: 'ERROR',
        requestId: payload.requestId,
        error: 'Export failed: no solid',
        errorCode: cause === 'a crash' ? 'KERNEL_CRASHED' : 'BREP_BOOLEAN_FAILED',
      });

    expect(await older).toMatchObject({ message });
  });

  describe('worker crash recovery', () => {
    it('rejects pending generation when worker fires error event', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      const genPromise = bridge.generate(DEFAULT_BIN_PARAMS);
      // Advance past debounce
      await vi.advanceTimersByTimeAsync(300);

      // Simulate worker crash (WASM OOM)
      getWorker().simulateError('Out of memory');

      await expect(genPromise).rejects.toThrow('Out of memory');
    });

    it('rejects pending generation with default message when error event has no message', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      const genPromise = bridge.generate(DEFAULT_BIN_PARAMS);
      await vi.advanceTimersByTimeAsync(300);

      getWorker().simulateError('');

      await expect(genPromise).rejects.toThrow('out-of-memory');
    });

    it.each(['KERNEL_CRASHED', 'OUT_OF_MEMORY'] as const)(
      'replaces the worker when it reports %s',
      async (errorCode) => {
        const initPromise = bridge.init();
        await vi.advanceTimersByTimeAsync(10);
        await initPromise;
        const crashed = getWorker();

        const genPromise = bridge.generate(DEFAULT_BIN_PARAMS);
        await vi.advanceTimersByTimeAsync(300);
        const msg = crashed.messages.find((m) => (m as { type: string }).type === 'GENERATE') as {
          payload: { requestId: string };
        };

        const rejection = genPromise.catch((e: unknown) => e);
        crashed.simulateResponse({
          type: 'ERROR',
          requestId: msg.payload.requestId,
          error: 'table index is out of bounds',
          errorCode,
        });
        const error = (await rejection) as Error & { code?: string };

        expect(error.message).toBe('table index is out of bounds');
        expect(error.code).toBe(errorCode);
        // The trapped instance is unusable: it is torn down and a replacement
        // is started without waiting for the next request to fail on it.
        expect(crashed.terminated).toBe(true);
        expect(workersCreated).toBe(2);
      }
    );

    it('leaves the worker alone when an error carries no crash code', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;
      const worker = getWorker();

      const genPromise = bridge.generate(DEFAULT_BIN_PARAMS);
      await vi.advanceTimersByTimeAsync(300);
      const msg = worker.messages.find((m) => (m as { type: string }).type === 'GENERATE') as {
        payload: { requestId: string };
      };

      worker.simulateResponse({
        type: 'ERROR',
        requestId: msg.payload.requestId,
        error: 'BRep boolean operation failed',
        errorCode: 'BREP_BOOLEAN_FAILED',
      });
      await expect(genPromise).rejects.toThrow('boolean');

      expect(worker.terminated).toBe(false);
      expect(workersCreated).toBe(1);
    });
  });

  describe('worker replaced under other work', () => {
    type Request = { type: string; payload: { requestId: string; params: BinParams } };
    const EDITED = { ...DEFAULT_BIN_PARAMS, width: 3 };

    const requests = (worker: MockWorker, type: string): Request[] =>
      (worker.messages as Request[]).filter((m) => m.type === type);

    function onlyRequest(worker: MockWorker, type: string): Request {
      const found = requests(worker, type);
      expect(found).toHaveLength(1);
      return found[0];
    }

    async function start(): Promise<MockWorker> {
      const ready = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await ready;
      return getWorker();
    }

    function fail(worker: MockWorker, request: Request, errorCode?: ExportErrorCode): void {
      worker.simulateResponse({
        type: 'ERROR',
        requestId: request.payload.requestId,
        error: errorCode ? 'Geometry kernel crashed' : 'Geometry kernel not initialized',
        errorCode,
      });
    }

    function answer(worker: MockWorker, request: Request): void {
      worker.simulateResponse({
        type: 'MESH_RESULT',
        requestId: request.payload.requestId,
        vertices: new Float32Array(0),
        normals: new Float32Array(0),
        indices: new Uint32Array(0),
        edgeVertices: new Float32Array(0),
        triangleCount: 7,
        timingMs: 1,
      });
    }

    const liveWorkers = (): MockWorker[] => allWorkers.filter((w) => !w.terminated);

    it.each([
      ['WARM', () => bridge.warmExport(DEFAULT_BIN_PARAMS)],
      ['EXPORT', () => void bridge.exportBin(DEFAULT_BIN_PARAMS, 'stl').catch(() => {})],
    ])(
      'sends a waiting preview to the new worker when a %s crashes the old one',
      async (type, run) => {
        const first = await start();
        run();
        await vi.advanceTimersByTimeAsync(0);
        const preview = bridge.generateImmediate(EDITED).catch((e: unknown) => e);
        await vi.advanceTimersByTimeAsync(0);
        expect(requests(first, 'GENERATE')).toHaveLength(1);

        fail(first, onlyRequest(first, type), 'OUT_OF_MEMORY');
        await vi.advanceTimersByTimeAsync(10);

        const second = getWorker();
        expect(second).not.toBe(first);
        const again = onlyRequest(second, 'GENERATE');
        expect(again.payload.params.width).toBe(3);
        answer(second, again);
        expect(await preview).toMatchObject({ mesh: { triangleCount: 7 } });

        await vi.advanceTimersByTimeAsync(200_000);
        expect(workersCreated).toBe(2);
        expect(second.terminated).toBe(false);
      }
    );

    it('sends a preview that is still in its debounce only once', async () => {
      const first = await start();
      bridge.warmExport(DEFAULT_BIN_PARAMS);
      await vi.advanceTimersByTimeAsync(0);
      void bridge.generate(EDITED).catch(() => {});

      fail(first, onlyRequest(first, 'WARM'), 'KERNEL_CRASHED');
      await vi.advanceTimersByTimeAsync(2_000);

      expect(requests(getWorker(), 'GENERATE')).toHaveLength(1);
    });

    it('keeps a preview that an export holds until the export resumes it', async () => {
      await start();
      void bridge.generateImmediate(EDITED).catch(() => {});
      await vi.advanceTimersByTimeAsync(0);

      bridge.resetWorker('next part');
      bridge.hardResetWorker();
      await vi.advanceTimersByTimeAsync(2_000);
      expect(requests(getWorker(), 'GENERATE')).toHaveLength(0);

      bridge.resumePreview();
      await vi.advanceTimersByTimeAsync(0);
      expect(requests(getWorker(), 'GENERATE')).toHaveLength(1);
    });

    it('keeps a preview until each of two second tries is over', async () => {
      await start();
      const finish: (() => void)[] = [];
      const secondTry = (): Promise<void> => {
        const run = vi
          .fn(() => new Promise<void>((resolve) => finish.push(resolve)))
          .mockRejectedValueOnce(new WorkerCrashedError());
        return runAgainIfCrashed(run, bridge);
      };
      const tries = [secondTry(), secondTry()];
      await vi.advanceTimersByTimeAsync(0);
      void bridge.generateImmediate(EDITED).catch(() => {});

      finish[0]();
      await tries[0];
      await vi.advanceTimersByTimeAsync(2_000);
      expect(requests(getWorker(), 'GENERATE')).toHaveLength(0);

      finish[1]();
      await tries[1];
      await vi.advanceTimersByTimeAsync(0);
      expect(requests(getWorker(), 'GENERATE')).toHaveLength(1);
    });

    it('never repeats a preview that crashed the worker itself', async () => {
      const first = await start();
      bridge.warmExport(DEFAULT_BIN_PARAMS);
      await vi.advanceTimersByTimeAsync(0);
      const preview = bridge.generateImmediate(EDITED).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(0);
      fail(first, onlyRequest(first, 'WARM'), 'KERNEL_CRASHED');
      await vi.advanceTimersByTimeAsync(10);

      const second = getWorker();
      fail(second, onlyRequest(second, 'GENERATE'), 'KERNEL_CRASHED');
      expect(await preview).toMatchObject({ code: 'KERNEL_CRASHED' });
      await vi.advanceTimersByTimeAsync(200_000);

      expect(workersCreated).toBe(3);
      expect(requests(getWorker(), 'GENERATE')).toHaveLength(0);
    });

    it('never repeats a preview that ran out of time', async () => {
      await start();
      const preview = bridge.generateImmediate(EDITED).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(200_000);

      expect(await preview).toMatchObject({
        code: 'TIMEOUT',
        message: expect.stringContaining('timed out'),
      });
      expect(workersCreated).toBe(2);
      expect(requests(getWorker(), 'GENERATE')).toHaveLength(0);
    });

    it('starts again for the next preview when both starts of a new worker failed', async () => {
      const first = await start();
      bridge.warmExport(DEFAULT_BIN_PARAMS);
      await vi.advanceTimersByTimeAsync(0);
      const preview = bridge.generateImmediate(EDITED).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(0);

      initErrorMessage = 'Kernel init failed: Failed to fetch';
      fail(first, onlyRequest(first, 'WARM'), 'KERNEL_CRASHED');
      await vi.advanceTimersByTimeAsync(10);
      expect(await preview).toMatchObject({ message: expect.stringContaining('Failed to fetch') });
      await vi.advanceTimersByTimeAsync(200_000);
      expect(workersCreated).toBe(3);
      expect(liveWorkers()).toEqual([]);

      initErrorMessage = null;
      const retry = bridge.generateImmediate(EDITED);
      await vi.advanceTimersByTimeAsync(10);
      const last = getWorker();
      answer(last, onlyRequest(last, 'GENERATE'));
      await expect(retry).resolves.toMatchObject({ mesh: { triangleCount: 7 } });
      expect(workersCreated).toBe(4);
      expect(liveWorkers()).toEqual([last]);
    });

    it('imports a mesh on a new worker when both starts of the last one failed', async () => {
      await start();
      initErrors = ['Failed to fetch', 'Failed to fetch'];
      bridge.hardResetWorker();
      await vi.advanceTimersByTimeAsync(10);
      expect(liveWorkers()).toEqual([]);

      const outcome = bridge.importMesh(new ArrayBuffer(4), 'part.stl');
      await vi.advanceTimersByTimeAsync(10);
      const worker = getWorker();
      expect(worker.terminated).toBe(false);
      const { payload } = onlyRequest(worker, 'IMPORT_MESH');
      worker.simulateResponse({
        type: 'IMPORT_MESH_ERROR',
        requestId: payload.requestId,
        reason: 'parse_failed',
        error: 'broken',
      });
      await expect(outcome).resolves.toMatchObject({ ok: false });
    });

    it('sends an import only to a worker that is ready, also when a reset replaces it', async () => {
      await start();
      initDelayMs = 3_000;
      bridge.hardResetWorker();
      const second = getWorker();
      const outcome = bridge.importMesh(new ArrayBuffer(4), 'part.stl');
      await vi.advanceTimersByTimeAsync(1_000);
      expect(requests(second, 'IMPORT_MESH')).toEqual([]);

      bridge.hardResetWorker();
      await vi.advanceTimersByTimeAsync(2_999);
      const last = getWorker();
      expect(requests(last, 'IMPORT_MESH')).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      const { payload } = onlyRequest(last, 'IMPORT_MESH');
      last.simulateResponse({
        type: 'IMPORT_MESH_ERROR',
        requestId: payload.requestId,
        reason: 'parse_failed',
        error: 'broken',
      });
      await expect(outcome).resolves.toMatchObject({ ok: false });
    });

    it('starts no more workers in a browser that only the second start finds unsupported', async () => {
      initErrors = ['Failed to fetch', 'wasm validation error: invalid opcode 253'];
      const ready = bridge.init().catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(10);
      expect(isUnsupportedWasmError(await ready)).toBe(true);
      expect(workersCreated).toBe(2);

      await expect(bridge.init()).rejects.toThrow('invalid opcode 253');
      expect(workersCreated).toBe(2);
    });

    it('ends two resets 1 s apart with one live worker, ready after one start', async () => {
      await start();
      initDelayMs = 3_000;
      bridge.hardResetWorker();
      const waiting = vi.fn();
      void bridge.init().then(waiting);
      void bridge.generateImmediate(EDITED).catch(() => {});
      await vi.advanceTimersByTimeAsync(1_000);
      bridge.hardResetWorker();

      await vi.advanceTimersByTimeAsync(2_999);
      expect(waiting).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      // A caller that waited on the first start gets the worker that replaced it.
      expect(waiting).toHaveBeenCalledTimes(1);
      const last = getWorker();
      answer(last, onlyRequest(last, 'GENERATE'));

      await vi.advanceTimersByTimeAsync(200_000);
      expect(workersCreated).toBe(3);
      expect(liveWorkers()).toEqual([last]);
      await expect(bridge.init()).resolves.toBeUndefined();
    });

    it('drops the second try of a start that a reset replaced', async () => {
      stallInit = true;
      const waiting = vi.fn();
      void bridge.init().then(waiting);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(workersCreated).toBe(2);

      stallInit = false;
      bridge.hardResetWorker();
      await vi.advanceTimersByTimeAsync(10);
      expect(waiting).toHaveBeenCalledTimes(1);

      await vi.advanceTimersByTimeAsync(200_000);
      expect(workersCreated).toBe(3);
      expect(liveWorkers()).toEqual([getWorker()]);
    });

    it.each(['before', 'after'] as const)(
      'warms again after a worker refused a warm %s it was ready',
      async (when) => {
        initDelayMs = 3_000;
        const ready = bridge.init();
        const worker = getWorker();
        bridge.warmExport(DEFAULT_BIN_PARAMS);
        await vi.advanceTimersByTimeAsync(when === 'before' ? 0 : 3_000);
        fail(worker, onlyRequest(worker, 'WARM'));
        await vi.advanceTimersByTimeAsync(3_000);
        await ready;
        expect(workersCreated).toBe(1);

        bridge.warmExport(DEFAULT_BIN_PARAMS);
        await vi.advanceTimersByTimeAsync(0);
        expect(requests(worker, 'WARM')).toHaveLength(2);
      }
    );

    it('warms again after a worker gave up a warm before it was ready', async () => {
      initDelayMs = 3_000;
      const ready = bridge.init();
      const worker = getWorker();
      bridge.warmExport(DEFAULT_BIN_PARAMS);
      await vi.advanceTimersByTimeAsync(0);
      worker.simulateResponse({
        type: 'WARM_DONE',
        requestId: onlyRequest(worker, 'WARM').payload.requestId,
      });
      await vi.advanceTimersByTimeAsync(3_000);
      await ready;
      expect(workersCreated).toBe(1);

      bridge.warmExport(DEFAULT_BIN_PARAMS);
      await vi.advanceTimersByTimeAsync(0);
      expect(requests(worker, 'WARM')).toHaveLength(2);
    });

    it('warms again on the worker that replaces one that died in a warm', async () => {
      const first = await start();
      bridge.warmExport(DEFAULT_BIN_PARAMS);
      await vi.advanceTimersByTimeAsync(0);
      first.simulateError('Out of memory');

      const second = await start();
      expect(second).not.toBe(first);
      bridge.warmExport(DEFAULT_BIN_PARAMS);
      await vi.advanceTimersByTimeAsync(0);
      expect(requests(second, 'WARM')).toHaveLength(1);
    });

    it('does not send a warm to a worker that replaced its own', async () => {
      await start();
      bridge.warmExport(DEFAULT_BIN_PARAMS);
      bridge.hardResetWorker();
      await vi.advanceTimersByTimeAsync(10);
      expect(requests(getWorker(), 'WARM')).toHaveLength(0);
    });
  });

  describe('generation timeout', () => {
    it('rejects with timeout error when worker does not respond within 30s', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      const genPromise = bridge.generate(DEFAULT_BIN_PARAMS);
      // Attach rejection handler before advancing timers so it doesn't become unhandled
      const rejection = genPromise.catch((e: unknown) => e as Error);
      // Advance past debounce + timeout
      await vi.advanceTimersByTimeAsync(31_000);

      const error = await rejection;
      if (!(error instanceof Error)) throw new Error('expected generate() to reject with an Error');
      expect(error.message).toContain('timed out');
    });

    describe('of a preview and an export on the same worker', () => {
      const requestIdOf = (type: string): string =>
        (
          getWorker().messages.findLast((m) => (m as { type: string }).type === type) as {
            payload: { requestId: string };
          }
        ).payload.requestId;

      async function sendExport(): Promise<{ answer: () => void; settled: Promise<unknown> }> {
        const settled = bridge.exportBin(DEFAULT_BIN_PARAMS, 'stl').catch((e: unknown) => e);
        await vi.advanceTimersByTimeAsync(10);
        const requestId = requestIdOf('EXPORT');
        const answer = (): void =>
          getWorker().simulateResponse({
            type: 'EXPORT_RESULT',
            requestId,
            data: new ArrayBuffer(8),
            format: 'stl',
            fileName: 'bin.stl',
          });
        return { answer, settled };
      }

      async function sendPreview(): Promise<Promise<unknown>> {
        const settled = bridge.generateImmediate(DEFAULT_BIN_PARAMS).catch((e: unknown) => e);
        await vi.advanceTimersByTimeAsync(10);
        return settled;
      }

      it('does not count the time that a preview waits behind an export', async () => {
        const sent = await sendExport();
        const worker = getWorker();
        const preview = sendPreview();
        await vi.advanceTimersByTimeAsync(100_000);
        expect(worker.terminated).toBe(false);

        sent.answer();
        expect(await sent.settled).toMatchObject({ format: 'stl' });
        await vi.advanceTimersByTimeAsync(29_000);
        expect(worker.terminated).toBe(false);

        // Nothing is ahead of it any more, so a preview that never answers is stuck.
        await vi.advanceTimersByTimeAsync(31_000);
        expect(worker.terminated).toBe(true);
        expect(await await preview).toMatchObject({
          message: expect.stringContaining('timed out'),
        });
      });

      it('resets a stuck preview on time when the export came after it', async () => {
        const preview = sendPreview();
        await vi.advanceTimersByTimeAsync(10);
        const worker = getWorker();
        const sent = await sendExport();
        await vi.advanceTimersByTimeAsync(31_000);

        expect(worker.terminated).toBe(true);
        expect(await await preview).toMatchObject({
          message: expect.stringContaining('timed out'),
        });
        expect(await sent.settled).toBeInstanceOf(Error);
      });
    });

    it('does not timeout when generation completes in time', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      const genPromise = bridge.generate(DEFAULT_BIN_PARAMS);
      await vi.advanceTimersByTimeAsync(300);

      // Find the requestId from the GENERATE message
      const worker = getWorker();
      const generateMsg = worker.messages.find(
        (m) => (m as { type: string }).type === 'GENERATE'
      ) as { type: string; payload: { requestId: string } };

      // Respond before timeout
      worker.simulateResponse({
        type: 'MESH_RESULT',
        requestId: generateMsg.payload.requestId,
        vertices: new Float32Array(0),
        normals: new Float32Array(0),
        indices: new Uint32Array(0),
        edgeVertices: new Float32Array(0),
        triangleCount: 0,
        timingMs: 100,
      });

      const result = await genPromise;
      expect(result.timingMs).toBe(100);

      // Advancing past timeout should not cause issues
      await vi.advanceTimersByTimeAsync(30_000);
    });

    it('terminates the worker on timeout (CANCEL is useless to a blocked worker)', async () => {
      const initPromise = bridge.init();
      await vi.advanceTimersByTimeAsync(10);
      await initPromise;

      const genPromise = bridge.generate(DEFAULT_BIN_PARAMS);
      const rejection = expect(genPromise).rejects.toThrow('timed out');
      await vi.advanceTimersByTimeAsync(300);

      const worker = getWorker();

      // Trigger timeout
      await vi.advanceTimersByTimeAsync(30_000);
      await rejection;

      // A single-threaded worker blocked in a synchronous op can't process a
      // CANCEL message, so the bridge terminates it instead of posting one.
      expect(worker.terminated).toBe(true);
      const cancelMsg = worker.messages.find((m) => (m as { type: string }).type === 'CANCEL');
      expect(cancelMsg).toBeUndefined();
    });

    it('does not hard-reset a trivial request while a slow-but-successful cold init is still in flight', async () => {
      // A cold occt-wasm boot on a slow connection can legitimately take longer
      // than a trivial design's 30s BASE_TIMEOUT_MS while still finishing well
      // inside init's own 60s allowance (GH #3941: "Worker was reset after a
      // generation timeout" on a bin_count 0 / default-size layout — nothing
      // was actually generating yet, the worker was still booting).
      initDelayMs = 35_000;

      const genPromise = bridge.generateImmediate(DEFAULT_BIN_PARAMS);
      const worker = getWorker();

      // Past the trivial-design generation budget, but init hasn't reported
      // ready yet: no GENERATE message should have been sent, and the worker
      // must not have been hard-reset.
      await vi.advanceTimersByTimeAsync(30_000);
      expect(worker.terminated).toBe(false);
      expect(
        worker.messages.find((m) => (m as { type: string }).type === 'GENERATE')
      ).toBeUndefined();

      // Init reports ready at 35s; the generation message goes out now, and
      // its own timeout starts fresh from this point.
      await vi.advanceTimersByTimeAsync(6_000);
      const generateMsg = worker.messages.find(
        (m) => (m as { type: string }).type === 'GENERATE'
      ) as { type: string; payload: { requestId: string } } | undefined;
      expect(generateMsg).toBeDefined();
      expect(worker.terminated).toBe(false);

      worker.simulateResponse({
        type: 'MESH_RESULT',
        requestId: generateMsg!.payload.requestId,
        vertices: new Float32Array(0),
        normals: new Float32Array(0),
        indices: new Uint32Array(0),
        edgeVertices: new Float32Array(0),
        triangleCount: 0,
        timingMs: 10,
      });

      const result = await genPromise;
      expect(result.timingMs).toBe(10);
      expect(worker.terminated).toBe(false);
    });
  });
});
