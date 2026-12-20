// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { connectorTop, perimeterWalls } from './splitWallKey';
import type { BinGeometryContext, CutFace } from './splitConnectorFrame';

const PLANE = 10;
const ALONG = 5;
const HALF_GAP = 0.05;
const WALL_TOP = 40;
const OPENING_FLOOR = 20;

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

/** A front-wall opening that starts `start` mm past the plane, along the cut. */
function withOpeningAt(start: number): BinGeometryContext {
  return {
    floorZ: 0,
    wallTopZ: WALL_TOP,
    wallThickness: 1.2,
    floorThickness: 1.2,
    openings: [
      { xMin: PLANE + start, xMax: PLANE + 30, yMin: -43, yMax: -38, zMin: OPENING_FLOOR },
    ],
  };
}

function frontTop(face: CutFace, context: BinGeometryContext): number {
  const [front] = perimeterWalls(face, context);
  return connectorTop(face, front, context, ALONG, 3.3);
}

describe('connectorTop', () => {
  it.each([
    ['inside both spans', ALONG - 2 * HALF_GAP, OPENING_FLOOR],
    ['between the two faces’ span ends', ALONG + HALF_GAP / 2, WALL_TOP],
    ['past both spans', ALONG + 2 * HALF_GAP, WALL_TOP],
  ])('gives both mates one top for an opening edge %s', (_, start, top) => {
    const context = withOpeningAt(start);
    expect(frontTop(mate(true), context)).toBe(top);
    expect(frontTop(mate(false), context)).toBe(top);
  });

  it('ignores an opening on the far wall', () => {
    const context: BinGeometryContext = {
      ...withOpeningAt(0),
      openings: [{ xMin: 0, xMax: 30, yMin: 38, yMax: 43, zMin: OPENING_FLOOR }],
    };
    expect(frontTop(mate(true), context)).toBe(WALL_TOP);
  });
});
