// @vitest-environment node
/**
 * A custom shape with an overhang. The walls on the outermost edge of each side
 * move out, and the notch, the holes and the feet stay on the grid.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS, GRIDFINITY } from '@/shared/constants/bin';
import { DEFAULT_SPLIT_CONNECTOR_CONFIG } from '@/features/bin-designer/constants/defaults';
import type { BinParams, OverhangConfig } from '@/shared/types/bin';
import type { CellMask } from '@/shared/utils/cellMask';
import type { MeshData } from '@/features/generation/bridge/types';
import { getGenerateBin, getGenerateSplitPreview, initBrepjs } from './__kernel-tests__/wasmInit';
import {
  assertStructurallyValid,
  assertWatertight,
  boundingBox,
  columnCrossings,
} from './__kernel-tests__/meshAssertions';
import { lidZOffset, ungrippedRailMm, worstSeatInterference } from './__kernel-tests__/lidSeating';

beforeAll(async () => {
  await initBrepjs();
}, 30_000);

const SIDES = { left: 4, right: 9, front: 2, back: 6 };
const OVERHANG: OverhangConfig = { ...SIDES, enabled: true, customShape: true };

const fromRows = (topFirst: (0 | 1)[][]): CellMask => {
  const rows = topFirst.slice().reverse();
  return { cols: rows[0].length, rows: rows.length, cells: rows.flat() };
};
/** The front-right cell is off. */
const L = fromRows([
  [1, 1, 1, 1],
  [1, 1, 1, 1],
  [1, 1, 0, 0],
  [1, 1, 0, 0],
]);
/** Open at the back. */
const U = fromRows([
  [1, 1, 0, 0, 1, 1],
  [1, 1, 0, 0, 1, 1],
  [1, 1, 1, 1, 1, 1],
  [1, 1, 1, 1, 1, 1],
]);
const O = fromRows([
  [1, 1, 1, 1, 1, 1],
  [1, 1, 1, 1, 1, 1],
  [1, 1, 0, 0, 1, 1],
  [1, 1, 0, 0, 1, 1],
  [1, 1, 1, 1, 1, 1],
  [1, 1, 1, 1, 1, 1],
]);
const HALF_L = fromRows([
  [1, 1, 1],
  [1, 1, 1],
  [1, 1, 0],
]);

const shaped = (cellMask: CellMask, over: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width: cellMask.cols / 2,
  depth: cellMask.rows / 2,
  height: 4,
  cellMask,
  overhang: OVERHANG,
  ...over,
});
const base = (over: Partial<BinParams['base']>): Partial<BinParams> => ({
  base: { ...DEFAULT_BIN_PARAMS.base, ...over },
});
const build = (params: BinParams): MeshData => getGenerateBin()(params, undefined, true);

describe('custom shape with an overhang', () => {
  it.each([
    ['L', shaped(L)],
    ['U', shaped(U)],
    ['O', shaped(O)],
    ['half-unit L', shaped(HALF_L)],
    ['L, flat base, no lip', shaped(L, base({ style: 'flat', stackingLip: false }))],
    ['L, magnets', shaped(L, base({ style: 'magnet' }))],
    ['L, lightweight', shaped(L, base({ lightweight: true }))],
    ['L, low profile', shaped(L, base({ lowProfile: true }))],
    ['L, solid', shaped(L, { style: 'solid', ...base({ solid: true }) })],
    ['L, interior fillet', shaped(L, { interiorFilletMm: 3 })],
    [
      'L, wall pattern',
      shaped(L, { wallPattern: { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true } }),
    ],
    [
      'L, wall cutouts',
      shaped(L, {
        walls: {
          ...DEFAULT_BIN_PARAMS.walls,
          enabled: true,
          right: { ...DEFAULT_BIN_PARAMS.walls.right, enabled: true },
          back: { ...DEFAULT_BIN_PARAMS.walls.back, enabled: true },
        },
      }),
    ],
    ['L, handles', shaped(L, { handles: { ...DEFAULT_BIN_PARAMS.handles, enabled: true } })],
  ])('%s grows on each side and stays watertight', (name, params) => {
    const mesh = build(params);
    assertStructurallyValid(mesh, name);
    assertWatertight(mesh, name);
    const before = boundingBox(build({ ...params, overhang: undefined }).vertices);
    const after = boundingBox(mesh.vertices);
    expect(before.minX - after.minX).toBeCloseTo(SIDES.left, 2);
    expect(after.maxX - before.maxX).toBeCloseTo(SIDES.right, 2);
    expect(before.minY - after.minY).toBeCloseTo(SIDES.front, 2);
    expect(after.maxY - before.maxY).toBeCloseTo(SIDES.back, 2);
    expect(after.minZ).toBeCloseTo(before.minZ, 3);
    expect(after.maxZ).toBeCloseTo(before.maxZ, 3);
  });

  it('keeps the notch of an L open and its inner walls on the grid', () => {
    const mesh = build(shaped(L));
    expect(columnCrossings(mesh, 21, -21)).toEqual([]);
    // Both inner walls stand a quarter millimetre in from the grid line.
    expect(columnCrossings(mesh, 0.1, -30)).toEqual([]);
    expect(columnCrossings(mesh, -0.6, -30).length).toBeGreaterThan(0);
    expect(columnCrossings(mesh, 30, 0.1)).toEqual([]);
    expect(columnCrossings(mesh, 30, 0.6).length).toBeGreaterThan(0);
  });

  it('keeps the feet on the grid, with a flat bottom under the overhang', () => {
    const mesh = build(shaped(L));
    // Past the grid's right edge (x = 42), beside the back-right cell.
    expect(Math.min(...columnCrossings(mesh, 46.3, 20.7))).toBeCloseTo(GRIDFINITY.SOCKET_HEIGHT, 1);
    expect(Math.min(...columnCrossings(mesh, 21.3, 20.7))).toBeCloseTo(0, 2);
  });

  it('hollows the overhang: the wall keeps its thickness', () => {
    const params = shaped(L, base({ stackingLip: false }));
    const mesh = build(params);
    const face = 42 - 0.25 + SIDES.right;
    const top = params.height * params.heightUnitMm;
    expect(Math.max(...columnCrossings(mesh, face - params.wallThickness / 2, 20))).toBeCloseTo(
      top,
      1
    );
    expect(Math.max(...columnCrossings(mesh, face - params.wallThickness - 0.3, 20))).toBeLessThan(
      top / 2
    );
  });

  it('prints an older custom shape as before, whatever overhang it holds', () => {
    const plain = build(shaped(L, { overhang: undefined }));
    const old = build(shaped(L, { overhang: { ...SIDES, enabled: true } }));
    expect(boundingBox(old.vertices)).toEqual(boundingBox(plain.vertices));
  });

  it('takes a lid that covers the overhang and seats as it does on the plain shape', async () => {
    const { generateLid } = await import('./lidOrchestrator');
    const params = shaped(L, { lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true } });
    const seat = (p: BinParams): { bin: MeshData; lid: MeshData; mm: number } => {
      const bin = getGenerateBin()(p, undefined, false);
      const lid = generateLid(p);
      if (!lid) throw new Error('expected a lid');
      return { bin, lid, mm: worstSeatInterference(bin, lid, lidZOffset(p)).mm };
    };
    const grown = seat(params);
    const plain = seat({ ...params, overhang: undefined });
    const [lid, lidBefore] = [grown.lid, plain.lid].map((m) => boundingBox(m.vertices));
    expect(lidBefore.minX - lid.minX).toBeCloseTo(SIDES.left, 2);
    expect(lid.maxX - lidBefore.maxX).toBeCloseTo(SIDES.right, 2);
    expect(lidBefore.minY - lid.minY).toBeCloseTo(SIDES.front, 2);
    expect(lid.maxY - lidBefore.maxY).toBeCloseTo(SIDES.back, 2);
    expect(grown.mm).toBeLessThan(plain.mm + 0.1);
    expect(ungrippedRailMm(grown.bin, grown.lid, params, lidZOffset(params))).toBe(0);
  }, 300_000);

  it('splits into pieces that reach every overhung wall', () => {
    const params = shaped(U);
    const whole = boundingBox(build(params).vertices);
    const { pieces } = getGenerateSplitPreview()(params, [0], [], {
      ...DEFAULT_SPLIT_CONNECTOR_CONFIG,
      enabled: false,
    });
    expect(pieces).toHaveLength(2);
    const boxes = pieces.map((piece) => boundingBox(piece.vertices));
    const width = boxes.reduce((sum, b) => sum + b.maxX - b.minX, 0);
    expect(width).toBeCloseTo(whole.maxX - whole.minX, 0);
    for (const b of boxes) expect(b.maxY - b.minY).toBeCloseTo(whole.maxY - whole.minY, 1);
  }, 300_000);

  it('keeps the split piece that holds nothing but overhang', () => {
    // The first unit of the width is empty, and the overhang grows into it.
    const offset = fromRows([
      [0, 0, 1, 1, 1, 1],
      [0, 0, 1, 1, 1, 1],
    ]);
    const params = shaped(offset, { overhang: { ...OVERHANG, left: 30 } });
    const { pieces } = getGenerateSplitPreview()(params, [-21, 21], [], {
      ...DEFAULT_SPLIT_CONNECTOR_CONFIG,
      enabled: false,
    });
    expect(pieces).toHaveLength(3);
  }, 300_000);
});
