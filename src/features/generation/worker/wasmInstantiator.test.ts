import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';

import { DRAFT_MIN_CIRCULAR_ANGLE_DEG } from '@/shared/constants/tessellation';

// Spy for the manifold kernel's raw-module circular-angle override.
const mockSetMinCircularAngle = vi.fn();

// Spies for brepkit's panic-hook surface. Named `mock*` so vitest permits the
// hoisted `vi.mock('brepkit-wasm')` factory to reference them.
const mockLastPanicMessage = vi.fn<() => string | undefined>(() => undefined);
const mockClearLastPanicMessage = vi.fn<() => void>();

// Mock all heavy dependencies before importing the module under test
vi.mock('brepjs', () => ({
  registerKernel: vi.fn(),
  BrepkitAdapter: vi.fn(),
  OcctWasmAdapter: Object.assign(vi.fn(), { fromKernel: vi.fn(() => ({})) }),
  loadFont: vi.fn(),
  initFromManifold: vi.fn(),
  // Return an object that satisfies both the setQuality call (all kernels) and
  // the .oc.setMinCircularAngle override (manifold only). Non-manifold paths
  // never access .oc, so including it here is safe.
  getKernel: vi.fn(() => ({
    setQuality: vi.fn(),
    oc: { setMinCircularAngle: mockSetMinCircularAngle },
  })),
}));

// Mock occt-wasm kernel factory
class EmbindVector {
  delete(): void {}
}
const rawModule = {
  VectorDouble: EmbindVector,
  VectorInt: EmbindVector,
  VectorUint32: EmbindVector,
};
const mockGetRawModule = vi.fn((): object => rawModule);
const mockGetRawKernel = vi.fn(() => ({}));
const mockOcctInit = vi.fn();
mockOcctInit.mockResolvedValue({
  getRawModule: mockGetRawModule,
  getRawKernel: mockGetRawKernel,
});
vi.mock('occt-wasm', () => ({
  OcctKernel: { init: (...args: unknown[]) => mockOcctInit(...args) },
}));
vi.mock('occt-wasm/dist/occt-wasm.wasm?url', () => ({
  default: '/mocked/occt-wasm.wasm',
}));

// Mock manifold-3d factory + its WASM url
const mockManifoldSetup = vi.fn();
const mockManifoldModule = vi.fn();
mockManifoldModule.mockResolvedValue({ setup: mockManifoldSetup });
vi.mock('manifold-3d', () => ({ default: (...args: unknown[]) => mockManifoldModule(...args) }));
vi.mock('manifold-3d/manifold.wasm?url', () => ({ default: '/mocked/manifold.wasm' }));

vi.mock('brepkit-wasm', () => ({
  // oxlint-disable-next-line @typescript-eslint/no-extraneous-class -- Mock class for BrepKernel constructor
  BrepKernel: class MockBrepKernel {},
  // Panic-hook surface used by loadBrepkit / recoverBrepkitKernel. Vitest throws
  // on access of any named export the factory omits, so these must be present
  // even though the module accesses them via optional chaining.
  lastPanicMessage: mockLastPanicMessage,
  clearLastPanicMessage: mockClearLastPanicMessage,
}));

/** A minimal valid WASM binary: the 4-byte magic `\0asm` + version word. */
function wasmResponse(): Response {
  const bytes = new Uint8Array([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]);
  return {
    ok: true,
    status: 200,
    headers: { get: () => 'application/wasm' },
    arrayBuffer: async () => bytes.buffer,
  } as unknown as Response;
}

/** An HTML document — what a stale/missing-asset SPA fallback returns for a .wasm URL. */
function htmlResponse(): Response {
  const bytes = new TextEncoder().encode('<!doctype html><html></html>');
  return {
    ok: true,
    status: 200,
    headers: { get: () => 'text/html' },
    arrayBuffer: async () => bytes.buffer,
  } as unknown as Response;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => wasmResponse())
  );
});

describe('wasmInstantiator', () => {
  describe('loadOcctWasm', () => {
    it('initializes occt-wasm and registers it as the kernel', async () => {
      const { registerKernel, OcctWasmAdapter } = await import('brepjs');
      const { loadOcctWasm } = await import('./wasmInstantiator');

      const result = await loadOcctWasm();

      // The loader fetches+validates the binary itself, then hands the bytes
      // (not the URL) to the kernel.
      expect(fetch).toHaveBeenCalledWith('/mocked/occt-wasm.wasm');
      expect(mockOcctInit).toHaveBeenCalledWith({ wasm: expect.any(ArrayBuffer) });
      expect(OcctWasmAdapter.fromKernel).toHaveBeenCalledTimes(1);
      expect(registerKernel).toHaveBeenCalledWith(
        'occt-wasm',
        expect.objectContaining({
          capabilities: expect.objectContaining({ placementSharesGeometry: false }),
        })
      );
      expect(result.isThreaded).toBe(false);
      expect(result.hardwareConcurrency).toBeGreaterThan(0);
    });

    it.each(['fuse', 'distance', 'surfaceCenterOfMass'] as const)(
      'keeps a trap that ends the adapter call %s, or that the adapter catches',
      async (call) => {
        const { OcctWasmAdapter } = await import('brepjs');
        const { loadOcctWasm } = await import('./wasmInstantiator');
        const { latchedTrap } = await import('./kernelTrapLatch');
        const fail = (failure: Error): void => {
          throw failure;
        };
        const caught = (run: () => void): void => {
          try {
            run();
          } catch {
            // The real adapter goes on without the value.
          }
        };
        const raw = { tessellate: fail };
        mockGetRawKernel.mockReturnValueOnce(raw);
        class VectorDouble extends EmbindVector {
          get(failure: Error): void {
            fail(failure);
          }
        }
        mockGetRawModule.mockReturnValueOnce({ ...rawModule, VectorDouble });
        const adapter = {
          fuse: fail,
          distance: (failure: Error) => caught(() => raw.tessellate(failure)),
          surfaceCenterOfMass: (failure: Error) => caught(() => new VectorDouble().get(failure)),
        };
        vi.mocked(OcctWasmAdapter.fromKernel).mockReturnValueOnce(adapter as never);
        await loadOcctWasm();

        caught(() => adapter[call](new Error('no wire')));
        expect(latchedTrap()).toBeNull();

        const trap = new WebAssembly.RuntimeError('memory access out of bounds');
        caught(() => adapter[call](trap));
        expect(latchedTrap()).toEqual({ trap });
      }
    );

    it('hands the kernel the streamed body byte for byte and reports download progress', async () => {
      const chunks = [
        new Uint8Array([0x00, 0x61]),
        new Uint8Array([0x73, 0x6d, 0x01, 0x00]),
        new Uint8Array([0x00, 0x00, 0x2a, 0x07, 0xff]),
      ];
      const expected = new Uint8Array(chunks.flatMap((chunk) => [...chunk]));
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          for (const chunk of chunks) controller.enqueue(chunk);
          controller.close();
        },
      });
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            ({
              ok: true,
              status: 200,
              headers: { get: () => 'application/wasm' },
              body,
              arrayBuffer: async () => {
                throw new Error('body already read through its stream');
              },
            }) as unknown as Response
        )
      );
      const onProgress = vi.fn();
      const { loadOcctWasm } = await import('@/features/generation/worker/wasmInstantiator');

      await loadOcctWasm(onProgress);

      const { wasm } = mockOcctInit.mock.calls[0][0] as { wasm: ArrayBuffer };
      expect(new Uint8Array(wasm)).toEqual(expected);
      expect(onProgress).toHaveBeenCalledTimes(1);
    });

    it('keeps reporting progress once a second while a slow download goes on', async () => {
      const arrivals = [0, 400, 900, 1_100, 1_500, 2_050, 2_300, 3_400];
      const chunks = arrivals.map((_, index) =>
        index === 0 ? new Uint8Array([0x00, 0x61, 0x73, 0x6d]) : new Uint8Array([index])
      );
      const start = new Date('2026-01-01T00:00:00Z').getTime();
      let next = 0;
      const body = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            if (next === chunks.length) {
              controller.close();
              return;
            }
            vi.setSystemTime(start + arrivals[next]);
            controller.enqueue(chunks[next]);
            next += 1;
          },
        },
        { highWaterMark: 0 }
      );
      vi.stubGlobal(
        'fetch',
        vi.fn(
          async () =>
            ({
              ok: true,
              status: 200,
              headers: { get: () => 'application/wasm' },
              body,
            }) as unknown as Response
        )
      );
      vi.useFakeTimers({ toFake: ['Date'] });
      try {
        const onProgress = vi.fn();
        const { loadOcctWasm } = await import('@/features/generation/worker/wasmInstantiator');

        await loadOcctWasm(onProgress);

        expect(onProgress).toHaveBeenCalledTimes(4);
      } finally {
        vi.useRealTimers();
      }
    });

    it('fails with an actionable error when the WASM asset returns HTML', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => htmlResponse())
      );
      const { loadOcctWasm } = await import('./wasmInstantiator');

      await expect(loadOcctWasm()).rejects.toThrow(/not a WebAssembly binary/i);
      // The kernel is never handed the HTML bytes.
      expect(mockOcctInit).not.toHaveBeenCalled();
    });

    it('fails when the WASM asset 404s', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => new Response(null, { status: 404, statusText: 'Not Found' }))
      );
      const { loadOcctWasm } = await import('./wasmInstantiator');

      await expect(loadOcctWasm()).rejects.toThrow(/fetch failed: 404/i);
    });

    it('asks for the engine file past the browser cache when told to', async () => {
      const { loadOcctWasm } = await import('@/features/generation/worker/wasmInstantiator');

      await loadOcctWasm(undefined, { reload: true });

      expect(fetch).toHaveBeenCalledWith('/mocked/occt-wasm.wasm', { cache: 'reload' });
    });

    it('reports each step before the work of that step starts', async () => {
      const events: string[] = [];
      vi.mocked(fetch).mockImplementation(async (url) => {
        events.push(url === '/mocked/occt-wasm.wasm' ? 'fetch engine' : 'fetch font');
        return wasmResponse();
      });
      mockOcctInit.mockImplementationOnce(async () => {
        events.push('init');
        return { getRawModule: mockGetRawModule, getRawKernel: mockGetRawKernel };
      });
      const { loadOcctWasm } = await import('@/features/generation/worker/wasmInstantiator');

      await loadOcctWasm(undefined, { onStep: (step) => events.push(step) });

      expect(events.filter((event, i) => event !== events[i - 1])).toEqual([
        'download',
        'fetch engine',
        'compile',
        'init',
        'fonts',
        'fetch font',
      ]);
    });
  });

  describe('setLateFontHandler', () => {
    const fontResponse = (): Response => new Response(new Uint8Array([1, 2, 3]));

    async function fonts() {
      const { loadFont } = await import('brepjs');
      const { ensureFontsLoaded, setLateFontHandler } = await import('./wasmInstantiator');
      vi.mocked(loadFont)
        .mockReset()
        .mockResolvedValue({ ok: true, value: undefined } as never);
      vi.mocked(fetch).mockImplementation(async () => fontResponse());
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const onLateFont = vi.fn();
      setLateFontHandler(onLateFont);
      return { loadFont: vi.mocked(loadFont), ensureFontsLoaded, onLateFont };
    }

    it('does not run when a family loads the first time it is asked for', async () => {
      const { ensureFontsLoaded, onLateFont } = await fonts();

      await ensureFontsLoaded(['poppins', 'atkinson-bold']);
      await ensureFontsLoaded(['poppins']);

      expect(fetch).toHaveBeenCalledTimes(2);
      expect(onLateFont).not.toHaveBeenCalled();
    });

    it.each([
      [
        'the network fails',
        () => vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Failed to fetch')),
      ],
      [
        'the server refuses the file',
        () => vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 503 })),
      ],
      [
        'brepjs refuses the file',
        async () =>
          vi
            .mocked((await import('brepjs')).loadFont)
            .mockResolvedValueOnce({ ok: false, error: new Error('not a font') } as never),
      ],
    ])('runs once, before the builds that waited, after %s', async (_name, failOnce) => {
      const { ensureFontsLoaded, onLateFont } = await fonts();
      await failOnce();
      await ensureFontsLoaded(['poppins']);
      expect(onLateFont).not.toHaveBeenCalled();

      // A family that never failed says nothing about the shapes without 'poppins'.
      await ensureFontsLoaded(['atkinson-bold']);
      expect(onLateFont).not.toHaveBeenCalled();

      await ensureFontsLoaded(['poppins']);
      expect(onLateFont).toHaveBeenCalledTimes(1);

      await ensureFontsLoaded(['poppins', 'atkinson-bold']);
      expect(onLateFont).toHaveBeenCalledTimes(1);
    });

    it('keeps a family that arrived when the handler fails', async () => {
      const { ensureFontsLoaded, onLateFont } = await fonts();
      vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 503 }));
      await ensureFontsLoaded(['poppins']);
      onLateFont.mockImplementation(() => {
        throw new Error('a shape that cannot be freed');
      });

      await ensureFontsLoaded(['poppins']);
      await ensureFontsLoaded(['poppins']);

      expect(fetch).toHaveBeenCalledTimes(2);
      expect(onLateFont).toHaveBeenCalledTimes(1);
    });
  });

  describe('loadManifold', () => {
    it('validates the WASM, inits the factory with the binary, and pins draft quality', async () => {
      const { initFromManifold, getKernel } = await import('brepjs');
      const { loadManifold } = await import('./wasmInstantiator');

      const result = await loadManifold();

      expect(fetch).toHaveBeenCalledWith('/mocked/manifold.wasm');
      expect(mockManifoldModule).toHaveBeenCalledWith({ wasmBinary: expect.any(ArrayBuffer) });
      expect(mockManifoldSetup).toHaveBeenCalledTimes(1);
      expect(initFromManifold).toHaveBeenCalledTimes(1);
      expect(getKernel).toHaveBeenCalledWith('manifold');
      expect(mockSetMinCircularAngle).toHaveBeenCalledWith(DRAFT_MIN_CIRCULAR_ANGLE_DEG);
      expect(result.isThreaded).toBe(false);
      expect(result.hardwareConcurrency).toBeGreaterThan(0);
    });

    it('fails with an actionable error when the WASM asset returns HTML', async () => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => htmlResponse())
      );
      const { loadManifold } = await import('./wasmInstantiator');

      await expect(loadManifold()).rejects.toThrow(/not a WebAssembly binary/i);
      expect(mockManifoldModule).not.toHaveBeenCalled();
    });
  });

  describe('loadBrepkit', () => {
    it('creates BrepKernel, wraps with BrepkitAdapter, and registers kernel', async () => {
      const { registerKernel, BrepkitAdapter } = await import('brepjs');
      const { loadBrepkit } = await import('./wasmInstantiator');

      const result = await loadBrepkit();

      expect(BrepkitAdapter).toHaveBeenCalledTimes(1);
      expect(registerKernel).toHaveBeenCalledWith('brepkit', expect.anything());
      expect(result.isThreaded).toBe(false);
      expect(result.hardwareConcurrency).toBeGreaterThan(0);
    });

    it('clears any stale panic message on load', async () => {
      const { loadBrepkit } = await import('./wasmInstantiator');
      await loadBrepkit();
      expect(mockClearLastPanicMessage).toHaveBeenCalled();
    });
  });

  describe('recoverBrepkitKernel', () => {
    it('returns false and does nothing when brepkit was never loaded', async () => {
      const { registerKernel } = await import('brepjs');
      const { recoverBrepkitKernel } = await import('./wasmInstantiator');

      expect(recoverBrepkitKernel()).toBe(false);
      expect(registerKernel).not.toHaveBeenCalled();
    });

    it('recreates and re-registers the kernel after load', async () => {
      const { registerKernel, BrepkitAdapter } = await import('brepjs');
      const { loadBrepkit, recoverBrepkitKernel } = await import('./wasmInstantiator');

      await loadBrepkit();
      vi.mocked(registerKernel).mockClear();
      vi.mocked(BrepkitAdapter).mockClear();
      mockClearLastPanicMessage.mockClear();

      expect(recoverBrepkitKernel()).toBe(true);
      expect(BrepkitAdapter).toHaveBeenCalledTimes(1);
      expect(registerKernel).toHaveBeenCalledWith('brepkit', expect.anything());
      expect(mockClearLastPanicMessage).toHaveBeenCalled();
    });
  });

  describe('getLastBrepkitPanic', () => {
    it('returns undefined before brepkit is loaded', async () => {
      const { getLastBrepkitPanic } = await import('./wasmInstantiator');
      expect(getLastBrepkitPanic()).toBeUndefined();
    });

    it('surfaces the panic hook value after load', async () => {
      const { loadBrepkit, getLastBrepkitPanic } = await import('./wasmInstantiator');
      await loadBrepkit();
      mockLastPanicMessage.mockReturnValue('capacity overflow');
      expect(getLastBrepkitPanic()).toBe('capacity overflow');
    });
  });
});

const DYNAMIC_BREPJS_IMPORT = /import\(\s*['"]brepjs['"]\s*\)/;

function shippedSourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      return name === '__kernel-tests__' || path === join('src', 'test')
        ? []
        : shippedSourceFiles(path);
    }
    return /\.tsx?$/.test(name) && !/\.(test|testUtils|visual)\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('brepjs import shape', () => {
  it('has no dynamic brepjs import in shipped code', () => {
    const offenders = shippedSourceFiles('src').filter((path) =>
      DYNAMIC_BREPJS_IMPORT.test(readFileSync(path, 'utf8'))
    );
    expect(offenders).toEqual([]);
  });

  it('recognises a dynamic brepjs import', () => {
    expect(DYNAMIC_BREPJS_IMPORT.test("await import('brepjs')")).toBe(true);
    expect(DYNAMIC_BREPJS_IMPORT.test('import("brepjs")')).toBe(true);
    expect(DYNAMIC_BREPJS_IMPORT.test("import('brepjs-extra')")).toBe(false);
    expect(DYNAMIC_BREPJS_IMPORT.test("import { box } from 'brepjs';")).toBe(false);
  });
});
