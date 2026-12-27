// @vitest-environment node
/**
 * How often an export builds the bin. The pipeline cuts a resolved copy of some
 * designs, and the finished solid must still count as the design it was asked
 * for, or every reader of the last solid builds it again.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { paramsFingerprint } from '@/shared/generation/paramsFingerprint';
import type { BinParams } from '@/shared/types/bin';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { buildParams, makeCutout } from './__kernel-tests__/scenarioTypes';
import { exportBin } from './binExporter';
import type * as BinOrchestrator from './binOrchestrator';
import { generateBin } from './binOrchestrator';
import { exportCombinedPieces } from './combinedExport';
import { createInitialContext } from './pipeline/context';
import { clearAllCaches } from './shapeCache';

vi.mock('./binOrchestrator', async (importOriginal) => {
  const real = await importOriginal<typeof BinOrchestrator>();
  return { ...real, generateBin: vi.fn(real.generateBin) };
});

beforeAll(async () => {
  await initBrepjs();
}, 30_000);

beforeEach(() => {
  clearAllCaches();
  vi.mocked(generateBin).mockClear();
});

const small = { width: 2, depth: 2, height: 3 };
const lid = { ...DEFAULT_BIN_PARAMS.lid, enabled: true };

describe('a design that the pipeline resolves before it builds', () => {
  it.each<[string, BinParams]>([
    [
      'a custom shape with an overhang',
      buildParams({
        ...small,
        lid,
        // The front-right cell is off.
        cellMask: { cols: 4, rows: 4, cells: [1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1] },
        overhang: { enabled: true, left: 4, right: 9, front: 2, back: 6, customShape: true },
      }),
    ],
    [
      'a pocket whose stored depth is out of date',
      buildParams({
        ...small,
        lid,
        base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
        cutouts: [makeCutout({ x: 10, y: 10, cutDepth: 2, depthMode: 'floor', floorMm: 3 })],
      }),
    ],
    [
      'a slanted bin that still has a stacking lip',
      buildParams({
        ...small,
        base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
        slant: { angleDeg: 15, side: 'right', endSupport: true },
      }),
    ],
  ])('builds %s once', async (_name, params) => {
    expect(paramsFingerprint(createInitialContext(params).params)).not.toBe(
      paramsFingerprint(params)
    );

    const { pieces } = await exportCombinedPieces({
      params,
      format: 'step',
      tolerance: 0.1,
      angularTolerance: 10,
    });
    expect(pieces.map((piece) => piece.label)).toEqual(['assembly']);
    expect(generateBin).toHaveBeenCalledTimes(1);

    const reused = await exportBin(params, 'stl');
    expect(generateBin).toHaveBeenCalledTimes(1);

    clearAllCaches();
    const fresh = await exportBin(params, 'stl');
    expect(Buffer.from(reused.data).equals(Buffer.from(fresh.data))).toBe(true);
    expect(reused.faceGroups).toEqual(fresh.faceGroups);
  });
});
