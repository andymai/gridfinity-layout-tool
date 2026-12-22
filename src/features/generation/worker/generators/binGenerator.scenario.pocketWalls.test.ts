// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { initBrepjs, getGenerateBin } from './__kernel-tests__/wasmInit';
import { buildParams, makeInsert } from './__kernel-tests__/scenarioTypes';
import { isSolidThrough } from './__kernel-tests__/meshAssertions';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import type { BinParams } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';
import { SOCKET_HEIGHT } from './generatorConstants';

beforeAll(async () => {
  await initBrepjs();
}, 30_000);

const THIN = 0.8;
const RADIUS = GRIDFINITY_SPEC.BOX_CORNER_RADIUS;
const HALF = (DEFAULT_BIN_PARAMS.gridUnitMm - 0.5) / 2;

const build = (over: Partial<BinParams>): MeshData =>
  getGenerateBin()(buildParams({ width: 1, depth: 1, ...over }), undefined, true);

/** The middle of the front-left corner wall, on its diagonal. */
function cornerWall(wall: number): [number, number] {
  const centre = -HALF + RADIUS;
  const reach = (RADIUS - wall / 2) / Math.SQRT2;
  return [centre - reach, centre - reach];
}

/** The middle of the corner pocket, where the cut must reach. */
const pocketMiddle = (wall: number): [number, number] => [-HALF + wall + 5, -HALF + wall + 5];

describe('an insert keeps the wall beside it', () => {
  it('keeps a thin corner beside an insert', () => {
    const plain = build({ wallThickness: THIN });
    const cut = build({
      wallThickness: THIN,
      inserts: [makeInsert({ shape: 'rectangle', x: 0, y: 0, width: 10, depth: 10, cutDepth: 3 })],
    });
    const band = [SOCKET_HEIGHT + 0.2, SOCKET_HEIGHT + 1.5] as const;
    expect(isSolidThrough(plain, ...cornerWall(THIN), ...band)).toBe(true);
    expect(isSolidThrough(cut, ...pocketMiddle(THIN), ...band)).toBe(false);
    expect(isSolidThrough(cut, ...cornerWall(THIN), ...band)).toBe(true);
  });

  it('keeps a wall that leans in beside an insert', () => {
    const wall = DEFAULT_BIN_PARAMS.wallThickness;
    const lean = { profile: 'chamfer' as const, bandHeight: 20, right: 0, front: 0, back: 0 };
    const overhang = { right: 0, front: 0, back: 0, left: 10, taper: { ...lean, left: 10 } };
    const plain = build({ overhang });
    const cut = build({
      overhang,
      inserts: [makeInsert({ shape: 'rectangle', x: 6, y: 15, width: 4, depth: 4, cutDepth: 3 })],
    });
    // A chamfer moves the inner face in by 10 * (1 - z / 20) at height z over the body bottom. A
    // column through the middle of the wall at z = 0.85 stays inside the wall from 0.35 to 1.35.
    const rimEdge = -HALF - 10 + wall;
    const x = rimEdge + 10 * (1 - 0.85 / 20) - wall / 2;
    const y = -HALF + wall + 17;
    const band = [SOCKET_HEIGHT + 0.35, SOCKET_HEIGHT + 1.35] as const;
    expect(isSolidThrough(plain, x, y, ...band)).toBe(true);
    expect(isSolidThrough(cut, x, y, ...band)).toBe(true);
  });
});
