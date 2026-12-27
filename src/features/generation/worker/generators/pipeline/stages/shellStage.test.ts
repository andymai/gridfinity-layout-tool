// @vitest-environment node
import { afterEach, beforeAll, beforeEach, describe, it, expect, vi } from 'vitest';
import type * as Brepjs from 'brepjs';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { getGenerateBin, initBrepjs } from '../../__kernel-tests__/wasmInit';
import { buildParams } from '../../__kernel-tests__/scenarioTypes';
import { LIP_OVERLAP, LIP_SMALL_TAPER } from '../../generatorConstants';
import { clearAllCaches } from '../../shapeCache';

describe('shellStage lip overlap', () => {
  it('LIP_OVERLAP is positive', () => {
    expect(LIP_OVERLAP).toBeGreaterThan(0);
  });

  it('LIP_OVERLAP is less than LIP_SMALL_TAPER so the skirt stays inside the wall', () => {
    // The skirt hangs LIP_OVERLAP below the lip's base plane, which is the
    // wall top; interiorHeight stops LIP_SMALL_TAPER below the same plane. A
    // skirt at or past that depth would reach into the interior instead of
    // staying buried in the wall it is there to fuse with.
    expect(LIP_OVERLAP).toBeLessThan(LIP_SMALL_TAPER);
  });

  it('LIP_OVERLAP is below FDM minimum layer height (0.12mm)', () => {
    expect(LIP_OVERLAP).toBeLessThanOrEqual(0.12);
  });
});

describe('shellStage when the lip fails', () => {
  let brepjs: typeof Brepjs;

  beforeAll(async () => {
    await initBrepjs();
    brepjs = await import('brepjs');
  }, 120_000);

  beforeEach(() => clearAllCaches());
  afterEach(() => vi.restoreAllMocks());

  const triangles = (params: BinParams): number => getGenerateBin()(params).triangleCount;

  function errorOf(build: () => unknown): unknown {
    try {
      build();
    } catch (e: unknown) {
      return e;
    }
    return undefined;
  }

  /** Fails one fuse: the first whose tool rises above its body, as only the lip does. */
  function failLipFuseOnce(error: Error): void {
    const kernel = brepjs.getKernel();
    const fuse = kernel.fuseWithHistory.bind(kernel);
    const top = (shape: Parameters<typeof fuse>[0]): number => kernel.boundingBox(shape).max[2];
    let failed = false;
    vi.spyOn(kernel, 'fuseWithHistory').mockImplementation((body, tool, ...rest) => {
      if (!failed && top(tool) > top(body)) {
        failed = true;
        throw error;
      }
      return fuse(body, tool, ...rest);
    });
  }

  const SMALL = { width: 1, depth: 1, height: 3 };
  const BINS: ReadonlyArray<readonly [string, Partial<BinParams>]> = [
    ['a plain bin', SMALL],
    ['a solid bin', { ...SMALL, style: 'solid' }],
    ['a custom shape', { ...SMALL, cellMask: { cols: 2, rows: 2, cells: [1, 1, 1, 0] } }],
  ];

  it.each(BINS)('reports the kernel error for %s, and the next build is whole', (_name, over) => {
    const params = buildParams(over);
    const healthy = triangles(params);
    clearAllCaches();

    const kernelError = new Error('lip fuse failed');
    failLipFuseOnce(kernelError);

    expect(errorOf(() => triangles(params))).toBe(kernelError);
    expect(triangles(params)).toBe(healthy);
  });

  it('reports the kernel error when the lip itself cannot be built', () => {
    // A flat base has no feet, so the lip is the only loft in the bin.
    const params = buildParams({
      ...SMALL,
      base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat', stackingLip: true },
    });
    const kernel = brepjs.getKernel();
    for (const method of ['loft', 'loftAdvanced', 'sweepPipeShell'] as const) {
      vi.spyOn(kernel, method).mockImplementation(() => {
        throw new Error('lip profile failed');
      });
    }

    expect(() => triangles(params)).toThrow('lip profile failed');
  });
});
