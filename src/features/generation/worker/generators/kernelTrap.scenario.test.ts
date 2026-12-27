import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import type * as OcctWasm from 'occt-wasm';
import { buildParams } from './__kernel-tests__/scenarioTypes';

const TRAP_MESSAGE = 'memory access out of bounds';

/** A call into the real kernel that fails, counted from the start of the bin. */
interface FailingCall {
  readonly method: string;
  readonly nth: number;
  readonly failure: Error;
}

const calls = vi.hoisted(() => ({
  made: new Map<string, number>(),
  failing: null as FailingCall | null,
  /** What each read of a vector that the kernel returns throws. */
  vectorFailure: null as Error | null,
}));

/** Puts the failure below everything the worker wraps around the kernel. */
vi.mock('occt-wasm', async (importOriginal) => {
  const actual = await importOriginal<typeof OcctWasm>();
  const init: typeof OcctWasm.OcctKernel.init = async (options) => {
    const kernel = await actual.OcctKernel.init(options);
    const raw: object = kernel.getRawKernel();
    for (const method of Object.keys(Reflect.getPrototypeOf(raw) ?? {})) {
      const run: unknown = Reflect.get(raw, method);
      if (typeof run !== 'function') continue;
      Reflect.set(raw, method, (...args: unknown[]): unknown => {
        const nth = (calls.made.get(method) ?? 0) + 1;
        calls.made.set(method, nth);
        const { failing } = calls;
        if (failing?.method === method && failing.nth === nth) throw failing.failure;
        return Reflect.apply(run, raw, args);
      });
    }
    const vector: { get(index: number): number } = kernel.getRawModule().VectorDouble.prototype;
    const read = vector.get;
    vector.get = function (index) {
      if (calls.vectorFailure) throw calls.vectorFailure;
      return Reflect.apply(read, this, [index]);
    };
    return kernel;
  };
  return { ...actual, OcctKernel: { init } };
});

describe('a bin preview on the real kernel', () => {
  type Reply = Record<string, unknown>;
  type Answer = Pick<Reply, 'type' | 'errorCode' | 'error' | 'triangleCount'>;
  let posted: Reply[] = [];
  let generate: (bin: BinParams) => Promise<Answer>;

  /** Every detail here has a fallback for a kernel error. */
  const detailed = buildParams({
    width: 2,
    depth: 1,
    compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells: [0, 1] },
    label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
    scoop: { ...DEFAULT_BIN_PARAMS.scoop, enabled: true },
  });

  beforeEach(() => {
    vi.stubGlobal('self', { postMessage: (reply: Reply) => posted.push(reply) });
    vi.stubGlobal('fetch', (url: string) =>
      Promise.resolve(new Response(readFileSync(join(process.cwd(), url))))
    );
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    calls.vectorFailure = null;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** A new worker, whose kernel fails on one call while it builds `params`. */
  async function preview(params: BinParams, failing: FailingCall | null): Promise<Answer> {
    vi.resetModules();
    calls.failing = null;
    const { loadOcctWasm } = await import('../wasmInstantiator');
    const { setKernelInitialized } = await import('../handlers/workerContext');
    const { handleGenerate } = await import('../handlers/generateHandler');
    await loadOcctWasm();
    setKernelInitialized('occt-wasm', false, 1);

    calls.made.clear();
    calls.failing = failing;
    generate = async (bin) => {
      posted = [];
      await handleGenerate({ type: 'GENERATE', payload: { params: bin, requestId: 'bin' } });
      const answers = posted.filter((reply) => reply.type !== 'PROGRESS');
      expect(answers).toHaveLength(1);
      const { type, errorCode, error, triangleCount } = answers[0];
      return { type, errorCode, error, triangleCount };
    };
    const answer = await generate(params);
    if (failing) {
      expect(calls.made.get(failing.method)).toBeGreaterThanOrEqual(failing.nth);
    }
    return answer;
  }

  /** Another bin on the same worker. */
  function nextPreview(): Promise<Answer> {
    calls.failing = null;
    return generate(buildParams({}));
  }

  const kernelTrap = (): Error => new WebAssembly.RuntimeError(TRAP_MESSAGE);

  // A builder catches the failure of each of these calls, then goes on or throws its own error.
  it.each([
    ['copy', 'first'],
    ['extrude', 'first'],
    ['extrude', 'last'],
    ['cutWithHistory', 'last'],
    ['fuseWithHistory', 'first'],
    ['hashCode', 'last'],
    ['loft', 'first'],
    ['release', 'first'],
  ] as const)(
    'reports a trap in the kernel call %s (%s), and refuses the next bin',
    async (method, which) => {
      let nth = 1;
      if (which === 'last') {
        await preview(detailed, null);
        nth = calls.made.get(method) ?? 0;
      }

      expect(await preview(detailed, { method, nth, failure: kernelTrap() })).toMatchObject({
        type: 'ERROR',
        errorCode: 'KERNEL_CRASHED',
        error: expect.stringContaining(TRAP_MESSAGE),
      });
      expect(await nextPreview()).toMatchObject({ errorCode: 'KERNEL_CRASHED' });
    }
  );

  it('sees a trap that the adapter itself catches', async () => {
    const plain = buildParams({});
    const failing = { method: 'tessellate', nth: 1, failure: kernelTrap() };

    expect(await preview(plain, failing)).toMatchObject({ errorCode: 'KERNEL_CRASHED' });
  });

  it('sees a trap in a vector that the adapter reads, and catches', async () => {
    vi.resetModules();
    const { loadOcctWasm } = await import('../wasmInstantiator');
    const latch = await import('../kernelTrapLatch');
    const { box, faceCenter, getFaces } = await import('brepjs');
    await loadOcctWasm();
    const [face] = getFaces(box(10, 10, 10));
    expect(faceCenter(face)).not.toEqual([0, 0, 0]);

    calls.vectorFailure = kernelTrap();
    expect(faceCenter(face)).toEqual([0, 0, 0]);
    expect(latch.latchedTrap()).toEqual({ trap: calls.vectorFailure });
  });

  it('still falls back when a kernel call fails without a trap', async () => {
    const whole = await preview(detailed, null);
    const nth = calls.made.get('extrude') ?? 0;
    const failure = new Error('BRep operation failed');

    const partial = await preview(detailed, { method: 'extrude', nth, failure });

    expect(partial).toMatchObject({ type: 'MESH_RESULT' });
    expect(partial.triangleCount).not.toBe(whole.triangleCount);
    expect(await nextPreview()).toMatchObject({ type: 'MESH_RESULT' });
  });
});
