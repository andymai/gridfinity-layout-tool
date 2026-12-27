// @vitest-environment node
/**
 * How makeBinFile shares one kernel and one set of shape caches between
 * requests on the same instance. The kernel and the pieces are injected: a
 * trap cannot be caused on demand, and the overlap needs a held export.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type * as Brepjs from 'brepjs';
import type { BinDesign } from './binFiles';

const mocks = vi.hoisted(() => ({
  init: vi.fn(async () => {
    const Vector = vi.fn();
    return {
      getRawKernel: () => ({}),
      getRawModule: () => ({ VectorDouble: Vector, VectorInt: Vector, VectorUint32: Vector }),
    };
  }),
  exportCombinedPieces: vi.fn(),
  clearAllCaches: vi.fn(),
  clearBaseplateCaches: vi.fn(),
}));

vi.mock('occt-wasm', () => ({ OcctKernel: { init: mocks.init } }));

vi.mock('brepjs', async (importOriginal) => ({
  ...(await importOriginal<typeof Brepjs>()),
  OcctWasmAdapter: { fromKernel: () => ({ capabilities: {} }) },
  registerKernel: vi.fn(),
}));

vi.mock('@/features/generation/worker/generators/combinedExport', () => ({
  exportCombinedPieces: mocks.exportCombinedPieces,
}));

vi.mock('@/features/generation/worker/generators/shapeCache', () => ({
  clearAllCaches: mocks.clearAllCaches,
}));

vi.mock('@/features/generation/worker/generators/baseplateCaches', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  clearBaseplateCaches: mocks.clearBaseplateCaches,
}));

const { makeBinFile } = await import('./binFiles');

const DESIGN: BinDesign = { name: 'Bin', params: DEFAULT_BIN_PARAMS };

describe('makeBinFile on a shared instance', () => {
  beforeEach(() => {
    mocks.exportCombinedPieces.mockReset();
    mocks.clearBaseplateCaches.mockReset();
    mocks.clearAllCaches.mockReset();
  });

  it('makes one file at a time', async () => {
    let active = 0;
    let most = 0;
    const releases: Array<() => void> = [];
    mocks.exportCombinedPieces.mockImplementation(async () => {
      active++;
      most = Math.max(most, active);
      await new Promise<void>((resolve) => releases.push(resolve));
      active--;
      throw new Error('stop');
    });

    const first = makeBinFile(DESIGN, 'step');
    const second = makeBinFile(DESIGN, 'step');
    await vi.waitFor(() => expect(releases).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(releases).toHaveLength(1);

    releases[0]();
    await expect(first).rejects.toThrow('stop');
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    releases[1]();
    await expect(second).rejects.toThrow('stop');
    expect(most).toBe(1);
  });

  it('makes the file once more after a WASM trap, on a fresh kernel and with no caches', async () => {
    mocks.exportCombinedPieces.mockRejectedValue(new Error('boolean failed'));
    await expect(makeBinFile(DESIGN, 'stl')).rejects.toThrow('boolean failed');
    const loads = mocks.init.mock.calls.length;

    await expect(makeBinFile(DESIGN, 'stl')).rejects.toThrow('boolean failed');
    expect(mocks.init).toHaveBeenCalledTimes(loads);
    expect(mocks.clearAllCaches).not.toHaveBeenCalled();

    mocks.exportCombinedPieces.mockRejectedValueOnce(
      new WebAssembly.RuntimeError('memory access out of bounds')
    );
    // The baseplate caches hold shapes too, and a throw from the first clear must not keep them.
    mocks.clearAllCaches.mockImplementationOnce(() => {
      throw new Error('damaged handle');
    });
    await expect(makeBinFile(DESIGN, 'stl')).rejects.toThrow('boolean failed');
    expect(mocks.init).toHaveBeenCalledTimes(loads + 1);
    expect(mocks.clearAllCaches).toHaveBeenCalledTimes(1);
    expect(mocks.clearBaseplateCaches).toHaveBeenCalledTimes(1);

    await expect(makeBinFile(DESIGN, 'stl')).rejects.toThrow('boolean failed');
    expect(mocks.init).toHaveBeenCalledTimes(loads + 1);
  });

  it('tells of the crash before a second try that failed for another reason', async () => {
    mocks.exportCombinedPieces.mockRejectedValue(new Error('boolean failed'));
    mocks.exportCombinedPieces.mockRejectedValueOnce(
      new WebAssembly.RuntimeError('memory access out of bounds')
    );
    await expect(makeBinFile(DESIGN, 'stl')).rejects.toThrow(
      /boolean failed[^]*memory access out of bounds/
    );
  });
});
