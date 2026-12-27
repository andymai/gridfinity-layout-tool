/**
 * The server's print files on a kernel that traps. The builders and the layout export
 * fall back on any error, so the file could lack a part and still look good.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { unzipSync } from 'fflate';
import type * as OcctWasm from 'occt-wasm';
import type * as BaseplateGenerator from '@/features/generation/worker/generators/baseplateGenerator';
import { clearAllCaches } from '@/features/generation/worker/generators/shapeCache';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { isWasmTrap } from '@/shared/generation/wasmTrap';
import type { BinParams } from '@/shared/types/bin';
import { designId, gridUnits } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { layoutExportForFiles, makeBinFile, makeLayoutFile } from './binFiles';

const kernels = vi.hoisted(() => ({
  loaded: 0,
  /** How many kernels still trap. Each does so once, because nothing enters it after that. */
  traps: 0,
  inBaseplate: false,
  isNextBaseplateBroken: false,
}));

vi.mock('occt-wasm', async (importOriginal) => {
  const actual = await importOriginal<typeof OcctWasm>();
  const init = async (options?: OcctWasm.InitOptions): Promise<OcctWasm.OcctKernel> => {
    const kernel = await actual.OcctKernel.init(options);
    kernels.loaded++;
    const raw = kernel.getRawKernel();
    // Without its shell, a bin comes out as a full block and nothing throws.
    for (const name of ['shellWithHistory', 'booleanOp'] as const) {
      const method = raw[name] as (...args: unknown[]) => unknown;
      const value = function (this: unknown, ...args: unknown[]): unknown {
        if (kernels.traps > 0 && kernels.inBaseplate === (name === 'booleanOp')) {
          kernels.traps--;
          throw new WebAssembly.RuntimeError('unreachable');
        }
        return Reflect.apply(method, this, args);
      };
      Object.defineProperty(raw, name, { value, configurable: true, writable: true });
    }
    return kernel;
  };
  return { ...actual, OcctKernel: { init } };
});

vi.mock('@/features/generation/worker/generators/baseplateGenerator', async (importOriginal) => {
  const actual = await importOriginal<typeof BaseplateGenerator>();
  const exportBaseplate: typeof actual.exportBaseplate = (...args) => {
    if (kernels.isNextBaseplateBroken) {
      Object.assign(kernels, { traps: 1, inBaseplate: true, isNextBaseplateBroken: false });
    }
    return actual.exportBaseplate(...args);
  };
  return { ...actual, exportBaseplate };
});

const TIMEOUT = 120_000;

describe('print files on a kernel that traps', () => {
  const cup = (height: number): BinParams => ({
    ...DEFAULT_BIN_PARAMS,
    width: 1,
    depth: 1,
    height,
  });
  const sizeOf = async (params: BinParams): Promise<number> =>
    (await makeBinFile({ name: 'Cup', params }, 'stl')).data.length;

  // With an engine in use from the start, each test counts only the loads that it causes.
  beforeEach(async () => {
    Object.assign(kernels, { traps: 0, inBaseplate: false, isNextBaseplateBroken: false });
    await sizeOf(cup(2));
    kernels.loaded = 0;
  }, TIMEOUT);

  it(
    'makes the whole bin on a new kernel when a builder caught the trap',
    async () => {
      kernels.traps = 1;
      const size = await sizeOf(cup(3));
      expect(kernels.loaded).toBe(1);

      clearAllCaches();
      expect(await sizeOf(cup(3))).toBe(size);
      expect(kernels.loaded).toBe(1);
    },
    TIMEOUT
  );

  it(
    'says that a file needed a second try, and why',
    async () => {
      const make = (height: number) => makeBinFile({ name: 'Cup', params: cup(height) }, 'stl');
      expect((await make(6)).trap).toBeUndefined();

      kernels.traps = 1;
      expect((await make(7)).trap).toContain('unreachable');
    },
    TIMEOUT
  );

  it(
    'refuses the file when the new kernel traps too, and makes the next one',
    async () => {
      kernels.traps = 2;
      await expect(sizeOf(cup(4))).rejects.toSatisfy(isWasmTrap);
      expect(kernels.traps).toBe(0);

      expect(await sizeOf(cup(4))).toBeGreaterThan(0);
    },
    TIMEOUT
  );

  it(
    'makes the ZIP again after a trap in the baseplate, which the export would leave out',
    async () => {
      const layout = createTestLayout({
        bins: [createTestBin({ linkedDesignId: designId('d1') })],
      });
      const drawer = { ...layout.drawer, width: gridUnits(2), depth: gridUnits(1) };
      const linkedDesigns = [{ id: 'd1', name: 'Cup', params: cup(3) }];
      const source = layoutExportForFiles(JSON.stringify({ ...layout, drawer, linkedDesigns }));
      if (!source.ok) throw new Error(source.error.reason);

      kernels.isNextBaseplateBroken = true;
      const { data } = await makeLayoutFile(source.value, 'stl');

      expect(kernels.loaded).toBe(1);
      const names = Object.keys(unzipSync(data));
      expect(names.some((name) => name.startsWith('bins/'))).toBe(true);
      expect(names.some((name) => name.startsWith('baseplate/'))).toBe(true);
    },
    TIMEOUT
  );
});
