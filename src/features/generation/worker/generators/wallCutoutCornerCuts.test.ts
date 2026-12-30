// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { DEFAULT_BIN_PARAMS, DISABLED_WALL_CUTOUT, GRIDFINITY } from '@/shared/constants/bin';
import type { BinParams, WallCutout } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';
import {
  initBrepjs,
  getGenerateBin,
} from '@/features/generation/worker/generators/__kernel-tests__/wasmInit';
import {
  assertWatertight,
  boundingBox,
  columnCrossings,
} from '@/features/generation/worker/generators/__kernel-tests__/meshAssertions';
import { deriveDimensions } from '@/features/generation/worker/generators/pipeline/context';
import { wallCutoutReaches } from '@/features/generation/worker/generators/wallCutoutBuilder';

const WALL = 1.2;
const HALF = (3 * GRIDFINITY.GRID_SIZE - GRIDFINITY.TOLERANCE) / 2;
const OPEN: WallCutout = { ...DISABLED_WALL_CUTOUT, enabled: true, width: 100, depth: 100 };
const PUSHED: WallCutout = { ...OPEN, width: 95, offset: -50 };

function bin(front: WallCutout, left: WallCutout, over: Partial<BinParams> = {}): BinParams {
  const walls = { ...DEFAULT_BIN_PARAMS.walls, enabled: true, right: DISABLED_WALL_CUTOUT };
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 3,
    depth: 3,
    height: 9,
    wallThickness: WALL,
    walls: { ...walls, shape: 'u-shape', front, left },
    ...over,
  };
}

const build = (params: BinParams, forExport = true): MeshData =>
  getGenerateBin()(params, undefined, forExport);

const topAt = (mesh: MeshData, fromLeft: number, fromFront: number): number =>
  columnCrossings(mesh, -HALF + fromLeft, -HALF + fromFront).at(-1) ?? -Infinity;

function cornerAreaUnderRim(mesh: MeshData): number {
  const z = boundingBox(mesh.vertices).maxZ - 6;
  const step = 0.04;
  let hits = 0;
  for (let x = step / 3; x < 2.4; x += step) {
    for (let y = step / 2; y < 2.4; y += step) {
      if (topAt(mesh, x, y) > z) hits++;
    }
  }
  return hits * step * step;
}

describe('the corner between two open sides', () => {
  beforeAll(async () => {
    await initBrepjs();
  }, 120_000);

  const grid = { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 2, cells: [0, 1, 2, 3] };
  const cutDividers = { ...bin(PUSHED, PUSHED).walls, interior: OPEN };

  it.each([
    ['fully open', bin(OPEN, OPEN)],
    ['95% and pushed against the corner', bin(PUSHED, PUSHED)],
    [
      'with cut dividers and an interior fillet',
      bin(PUSHED, PUSHED, { walls: cutDividers, compartments: grid, interiorFilletMm: 3 }),
    ],
  ])(
    'has no material 6 mm under the rim, in the export and the draft: %s',
    (_name, params) => {
      const exported = build(params);
      assertWatertight(exported, 'open corner');
      expect(cornerAreaUnderRim(exported), 'export').toBe(0);
      expect(cornerAreaUnderRim(build(params, false)), 'draft').toBe(0);
    },
    180_000
  );

  it('keeps the corner when only one side reaches it', () => {
    const mesh = build(bin(PUSHED, DISABLED_WALL_CUTOUT));
    expect(cornerAreaUnderRim(mesh)).toBeGreaterThan(1);
  }, 120_000);

  it.each([
    [10, 20],
    [20, 10],
    [10, 10.6],
  ])(
    'is solid up to the higher sill and level around it, with drops of %s and %s mm',
    (frontDrop, leftDrop) => {
      const params = bin({ ...PUSHED, depthMm: frontDrop }, { ...PUSHED, depthMm: leftDrop });
      const mesh = build(params);
      const sill = deriveDimensions(params, true).wallTopZ - Math.min(frontDrop, leftDrop);
      const mid = WALL / 2 + 0.013;

      expect(topAt(mesh, 1.57, 1.61)).toBeCloseTo(sill, 3);
      for (const along of [2.03, 2.21, 2.47, 3.1, 4.3]) {
        const higher = Math.max(topAt(mesh, along, mid), topAt(mesh, mid, along));
        expect(higher, `${along} mm from the corner`).toBeCloseTo(sill, 3);
      }
    },
    120_000
  );

  it.each([
    ['one path', DISABLED_WALL_CUTOUT],
    ['the same path from both sides', { ...PUSHED, depthMm: 20 }],
  ])(
    'opens a divider as square as the wall in its path: %s',
    (_name, back) => {
      const front = { ...PUSHED, depthMm: 20 };
      const left = { ...PUSHED, width: 30, depthMm: 20 };
      const walls = { ...bin(front, left).walls, back, interior: OPEN };
      const params = bin(front, left, { walls, compartments: grid });
      const mesh = build(params);
      const sill = deriveDimensions(params, true).wallTopZ - 20;

      assertWatertight(mesh, 'divider in the path of an open corner');
      for (const past of [0.11, 0.37, 0.83]) {
        const fromLeft = 2 * WALL + past;
        expect(topAt(mesh, fromLeft, WALL / 2 + 0.013), `wall, ${past} mm`).toBeCloseTo(sill, 3);
        expect(topAt(mesh, fromLeft, HALF + 0.017), `divider, ${past} mm`).toBeCloseTo(sill, 3);
      }
    },
    120_000
  );

  it('reports the corner cut in the reaches', () => {
    const inner = 2 * (HALF - WALL);
    const reaches = wallCutoutReaches(bin(OPEN, OPEN), inner, inner, 58, 0, true, 58);
    expect(reaches).toHaveLength(3);
    expect(reaches.some((r) => r.xMin <= -HALF && r.yMin <= -HALF)).toBe(true);
  });
});
