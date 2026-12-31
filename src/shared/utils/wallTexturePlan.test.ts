import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import type { ReliefPlan } from './textureRelief';
import {
  planWallRelief,
  resolveWallTexture,
  WALL_TEXTURE_BACK_MM,
  WALL_TEXTURE_WALL_MM,
  wallTextureFaces,
  type WallTextureDims,
} from './wallTexturePlan';

const BIN: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 1,
  wallThickness: 2,
  wallTexture: { pattern: 'diamond' },
};
const DIMS: WallTextureDims = {
  innerW: 79.5,
  innerD: 37.5,
  innerOffsetX: 0,
  innerOffsetY: 0,
  wallMm: 30,
  taper: null,
};
const SIDES = { left: true, right: true, front: true, back: true };

function resolved(over: Partial<BinParams> = {}) {
  const texture = resolveWallTexture({ ...BIN, ...over });
  if (!texture) throw new Error('expected a texture');
  return texture;
}
const faces = (over: Partial<BinParams> = {}, dims: Partial<WallTextureDims> = {}) =>
  wallTextureFaces({ ...BIN, ...over }, resolved(over), { ...DIMS, ...dims });
const squares = (plan: ReliefPlan | null): number =>
  plan ? plan.runs.reduce((sum, { length }) => sum + length, 0) : 0;

describe('resolveWallTexture', () => {
  it('goes deeper with its size, and as deep in any wall of 2 mm or more', () => {
    const [fine, bold] = [0, 1].map((scale) => ({ pattern: 'ribs', scale }) as const);
    expect(resolved({ wallTexture: bold }).depthMm).toBeGreaterThan(
      resolved({ wallTexture: fine }).depthMm
    );
    for (const wallThickness of [WALL_TEXTURE_WALL_MM, 8]) {
      const { depthMm } = resolved({ wallTexture: bold, wallThickness });
      expect(depthMm).toBeCloseTo(1.2);
    }
  });

  it('leaves 0.8 mm of a thin wall, and none where that is too shallow to show', () => {
    expect(resolved({ wallThickness: 1.2 }).depthMm).toBeCloseTo(1.2 - WALL_TEXTURE_BACK_MM);
    expect(resolveWallTexture({ ...BIN, wallThickness: 1 })).toBeNull();
  });

  it.each<[string, Partial<BinParams>]>([
    ['no texture', { wallTexture: undefined }],
    [
      'no wall that is on',
      {
        wallTexture: {
          pattern: 'ribs',
          sides: { left: false, right: false, front: false, back: false },
        },
      },
    ],
    ['only a base', { base: { ...BIN.base, tile: true } }],
    ['a spacer, which has no walls', { base: { ...BIN.base, spacer: true } }],
  ])('is null for a bin with %s', (_name, over) => {
    expect(resolveWallTexture({ ...BIN, ...over })).toBeNull();
  });
});

describe('wallTextureFaces', () => {
  it('puts each wall on the outside of the bin, between its rounded corners', () => {
    expect(faces()).toHaveLength(4);
    const right = faces().find(({ side }) => side === 'right');
    expect(right).toMatchObject({ x: 41.75, y: 0, inX: -1, footZ: 0, flare: 0 });
    expect(right?.lengthMm).toBeCloseTo(41.5 - 7.5);
  });

  it('gives only the walls that are on', () => {
    const sides = { ...SIDES, front: false, left: false };
    const on = faces({ wallTexture: { pattern: 'ribs', sides } });
    expect(on.map(({ side }) => side).sort()).toEqual(['back', 'right']);
  });

  it('leans with a flare over the whole wall, and starts above a lower one', () => {
    const taper = { profile: 'chamfer', left: 3, right: 0, front: 0, back: 0 } as const;
    const left = (bandHeight: number) =>
      faces({}, { taper: { ...taper, bandHeight } }).find(({ side }) => side === 'left');
    expect(left(30)).toMatchObject({ x: -41.75 + 3, footZ: 0, flare: 0.1 });
    expect(left(8)).toMatchObject({ x: -41.75, footZ: 8, flare: 0 });
  });

  it('follows the outline of a custom shape', () => {
    const cells = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as const;
    const on = faces({ depth: 2, cellMask: { cols: 4, rows: 4, cells: [...cells] } });
    expect(on).toHaveLength(6);
    expect(on.filter(({ side }) => side === 'right')).toHaveLength(2);
  });

  it('counts the walls round a hole in a custom shape, which are outside the bin too', () => {
    const cells = Array.from({ length: 36 }, (_, i) => {
      const [col, row] = [i % 6, Math.floor(i / 6)];
      return col > 1 && col < 4 && row > 1 && row < 4 ? 0 : 1;
    });
    const on = faces({ width: 3, depth: 3, cellMask: { cols: 6, rows: 6, cells } });
    expect(on).toHaveLength(8);
    const right = on.filter(({ side }) => side === 'right').map(({ x }) => x);
    expect(right.sort((a, b) => a - b)).toEqual([-21.25, 62.75]);
  });
});

describe('planWallRelief', () => {
  const [face] = faces();

  it('leaves out a patch that is too small to look like a texture', () => {
    const strip = (gap: number) =>
      planWallRelief(resolved(), face, DIMS.wallMm, {
        obstacles: [{ kind: 'rect', x0: -50, x1: 50, y0: 1.5 + gap, y1: 50 }],
      });
    const whole = squares(planWallRelief(resolved(), face, DIMS.wallMm, { obstacles: [] }));
    expect(squares(strip(6))).toBe(0);
    expect(squares(strip(14))).toBeGreaterThanOrEqual(12);
    expect(squares(strip(14))).toBeLessThan(whole);
  });
});
