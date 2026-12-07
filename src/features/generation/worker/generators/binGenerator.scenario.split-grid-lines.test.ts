// @vitest-environment node
/**
 * A grid-line split must reach the exported solid: each piece spans its whole
 * grid units, and no piece's bottom carries part of a foot cut in half.
 *
 * A piece-count or bounding-box check passes on an equal split too, so the
 * foot claim is made on the bottom band of each piece, where a foot cut in
 * half reaches the cut plane and a whole foot stops at its taper.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { DEFAULT_BIN_PARAMS, GRIDFINITY } from '@/shared/constants/bin';
import { DEFAULT_SPLIT_CONNECTOR_CONFIG } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '@/shared/types/bin';
import { binSplitCuts } from '@/shared/utils/splitFootCells';
import { parseSTLBinary } from '@/shared/generation/stlParser';
import { isOk } from '@/core/result';
import { initBrepjs, getExportSplitBin } from './__kernel-tests__/wasmInit';
import { boundingBox, hasNoNaNOrInfinity } from './__kernel-tests__/meshAssertions';

beforeAll(async () => {
  await initBrepjs();
}, 30000);

const GRID = GRIDFINITY.GRID_SIZE;
const NO_CONNECTORS = { ...DEFAULT_SPLIT_CONNECTOR_CONFIG, enabled: false };
/** Height above a piece's lowest point that only the foot bottoms reach. */
const FOOT_BAND_MM = 0.5;

interface Piece {
  readonly minX: number;
  readonly maxX: number;
  /** X extent of the vertices in the bottom band: the feet's lowest faces. */
  readonly footMinX: number;
  readonly footMaxX: number;
}

function measure(data: ArrayBuffer): Piece {
  const parsed = parseSTLBinary(data);
  if (!isOk(parsed)) throw new Error('STL parse failed');
  const { vertices } = parsed.value;
  expect(hasNoNaNOrInfinity(vertices)).toBe(true);
  const bb = boundingBox(vertices);
  let footMinX = Infinity;
  let footMaxX = -Infinity;
  for (let i = 0; i < vertices.length; i += 3) {
    if (vertices[i + 2] > bb.minZ + FOOT_BAND_MM) continue;
    footMinX = Math.min(footMinX, vertices[i]);
    footMaxX = Math.max(footMaxX, vertices[i]);
  }
  return { minX: bb.minX, maxX: bb.maxX, footMinX, footMaxX };
}

async function exportPieces(params: BinParams, chunkWidth: number): Promise<Piece[]> {
  const cuts = binSplitCuts(params, { width: chunkWidth, depth: params.depth }, 'equal');
  const exported = await getExportSplitBin()(
    params,
    cuts.cutPlanesX,
    cuts.cutPlanesY,
    0.01,
    5,
    NO_CONNECTORS
  );
  expect(exported.pieces).toHaveLength(cuts.totalPieceCount);
  return exported.pieces.map((p) => measure(p.data)).sort((a, b) => a.minX - b.minX);
}

describe('split along grid lines: exported geometry', () => {
  const base: BinParams = { ...DEFAULT_BIN_PARAMS, width: 5, depth: 2, height: 3 };

  it('cuts a 5-wide bin into a 3-unit and a 2-unit piece', async () => {
    const [left, right] = await exportPieces({ ...base, splitMode: 'gridLines' }, 3);
    expect(left.maxX - left.minX).toBeGreaterThan(3 * GRID - 1);
    expect(left.maxX - left.minX).toBeLessThan(3 * GRID + 1);
    expect(right.maxX - right.minX).toBeGreaterThan(2 * GRID - 1);
    expect(right.maxX - right.minX).toBeLessThan(2 * GRID + 1);
  }, 120000);

  it('leaves every foot whole: no foot bottom reaches the cut', async () => {
    // The cut sits on the cell boundary 21mm right of centre; a whole foot's
    // bottom face stops its taper short of it on both sides.
    const cutX = 21;
    const [left, right] = await exportPieces({ ...base, splitMode: 'gridLines' }, 3);
    expect(left.footMaxX).toBeLessThan(cutX - 2);
    expect(right.footMinX).toBeGreaterThan(cutX + 2);
  }, 120000);

  it('contrast: an equal split cuts the middle foot, so its bottom reaches the cut', async () => {
    const [left, right] = await exportPieces(base, 3);
    expect(left.footMaxX).toBeGreaterThan(-1);
    expect(right.footMinX).toBeLessThan(1);
  }, 120000);
});
