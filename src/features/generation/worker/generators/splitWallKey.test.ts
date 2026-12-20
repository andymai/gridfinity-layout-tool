// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { getBounds } from 'brepjs';
import type { Shape3D } from 'brepjs';
import { DEFAULT_SPLIT_CONNECTOR_CONFIG } from '@/shared/constants/bin';
import type { SplitConnectorConfig } from '@/shared/types/bin';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { addWallConnectors, connectorTop, perimeterWalls } from './splitWallKey';
import type { BinGeometryContext, CutFace } from './splitConnectorFrame';

beforeAll(async () => {
  await initBrepjs();
}, 30000);

const PLANE = 10;
const HALF_GAP = 0.05;
const FLOOR = 5;
const WALL_TOP = 45;
const OPENING_FLOOR = 25;
const KEYS: SplitConnectorConfig = {
  ...DEFAULT_SPLIT_CONNECTOR_CONFIG,
  enabled: true,
  wallConnector: 'key',
};

function mate(isMale: boolean): CutFace {
  return {
    axis: 'x',
    position: PLANE + (isMale ? -HALF_GAP : HALF_GAP),
    plane: PLANE,
    isMale,
    binEdgeMin: -41.75,
    binEdgeMax: 41.75,
    pieceEdgeLength: 83.5,
    pieceCenterOffset: 0,
    perpendicularCuts: [],
  };
}

/** A context whose front wall is open from `xMin` to `xMax`. */
function frontOpen(xMin: number, xMax: number): BinGeometryContext {
  return {
    floorZ: FLOOR,
    wallTopZ: WALL_TOP,
    wallThickness: 1.2,
    floorThickness: 1.2,
    openings: [{ xMin, xMax, yMin: -43, yMax: -38, zMin: OPENING_FLOOR }],
  };
}

describe('connectorTop', () => {
  const REACH = 3;
  const frontTop = (face: CutFace, context: BinGeometryContext): number => {
    const [front] = perimeterWalls(face, context);
    return connectorTop(face, front, context, REACH, 3.3);
  };

  it.each([
    ['between the two faces’ own span ends', REACH + HALF_GAP / 2, OPENING_FLOOR],
    ['past both spans', REACH + 2 * HALF_GAP, WALL_TOP],
  ])('gives both mates one top for an opening edge %s', (_, start, top) => {
    const context = frontOpen(PLANE + start, PLANE + 30);
    expect(frontTop(mate(true), context)).toBe(top);
    expect(frontTop(mate(false), context)).toBe(top);
  });

  it('ignores an opening on the far wall', () => {
    const context: BinGeometryContext = {
      ...frontOpen(0, 0),
      openings: [{ xMin: 0, xMax: 30, yMin: 38, yMax: 43, zMin: OPENING_FLOOR }],
    };
    expect(frontTop(mate(true), context)).toBe(WALL_TOP);
  });
});

interface Parts {
  readonly min: number;
  readonly max: number;
  readonly top: number;
}

/** The extent along the cut, and the top, of the parts one mate builds on the front wall. */
function frontParts(face: CutFace, context: BinGeometryContext): Parts {
  const fuse: Shape3D[] = [];
  const cut: Shape3D[] = [];
  addWallConnectors(face, context, KEYS, fuse, cut);
  let min = Infinity;
  let max = -Infinity;
  let top = -Infinity;
  for (const solid of [...fuse, ...cut]) {
    const b = getBounds(solid);
    if (b.yMin < 0) {
      min = Math.min(min, b.xMin);
      max = Math.max(max, b.xMax);
      top = Math.max(top, b.zMax);
    }
    solid.delete();
  }
  return { min, max, top };
}

describe('wall key span against its built parts', () => {
  let male: Parts;
  let female: Parts;
  let lo: number;
  let hi: number;
  beforeAll(() => {
    const closed = frontOpen(1000, 1001);
    male = frontParts(mate(true), closed);
    female = frontParts(mate(false), closed);
    lo = Math.min(male.min, female.min);
    hi = Math.max(male.max, female.max);
  });

  it.each([
    ['ends just short of', (): [number, number] => [lo - 30, lo - 0.02]],
    ['starts just past', (): [number, number] => [hi + 0.02, hi + 30]],
  ])('keeps the full key where an opening %s the parts', (_, span) => {
    const open = frontOpen(...span());
    expect(frontParts(mate(true), open).top).toBeCloseTo(male.top, 6);
    expect(frontParts(mate(false), open).top).toBeCloseTo(female.top, 6);
  });

  it.each([
    ['the far end of', (): [number, number] => [hi - 0.1, hi + 30]],
    ['the near end of', (): [number, number] => [lo - 30, lo + 0.1]],
  ])('lowers both mates under an opening over %s the parts', (_, span) => {
    const open = frontOpen(...span());
    expect(frontParts(mate(true), open).top).toBeLessThanOrEqual(OPENING_FLOOR + 1e-6);
    expect(frontParts(mate(false), open).top).toBeLessThanOrEqual(OPENING_FLOOR + 1e-6);
  });

  it('builds the full key with no opening', () => {
    expect(male.top).toBeGreaterThan(OPENING_FLOOR);
    expect(female.top).toBeGreaterThan(OPENING_FLOOR);
  });
});
