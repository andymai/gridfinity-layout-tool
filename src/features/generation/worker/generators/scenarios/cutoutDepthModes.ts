import { expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { binDimensions } from '@/shared/utils/binDimensions';
import type { BinParams, Cutout } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';
import { defineScenario, makeCutout } from '../__kernel-tests__/scenarioTypes';
import { boundingBox, columnCrossings } from '../__kernel-tests__/meshAssertions';

const SOCKETED = { ...DEFAULT_BIN_PARAMS.base, solid: true, stackingLip: false } as const;
const FLAT = { ...SOCKETED, style: 'flat' } as const;

/**
 * A 2×2 bin is 81.1mm inside, so a 20mm pocket at x=y=10.55 is centred on the
 * front-left cell (41.5mm pitch, centre 20.55mm in): over the middle of one
 * socket, clear of its magnet holes and of the seams between sockets, which
 * are the two places a column probe would read the socket's own geometry.
 */
const POCKET = { x: 10.55, y: 10.55, width: 20, depth: 20 } as const;

function pocketColumn(result: MeshData, params: BinParams): { x: number; y: number } {
  const bb = boundingBox(result.vertices);
  const innerW = bb.maxX - bb.minX - 2 * params.wallThickness;
  const innerD = bb.maxY - bb.minY - 2 * params.wallThickness;
  return {
    x: -innerW / 2 + POCKET.x + POCKET.width / 2,
    y: -innerD / 2 + POCKET.y + POCKET.depth / 2,
  };
}

function pocket(overrides: Partial<Cutout>): Cutout {
  return makeCutout({ ...POCKET, cutDepth: 5, ...overrides });
}

/** Nothing at all along the column: the opening runs out of the underside. */
function assertOpenThrough(result: MeshData, params: BinParams): void {
  const { x, y } = pocketColumn(result, params);
  expect(columnCrossings(result, x, y)).toEqual([]);
  // The probe sits where the bin is: just outside the pocket there is plastic.
  expect(columnCrossings(result, x + POCKET.width, y).length).toBeGreaterThan(0);
}

/**
 * Centred on the bin, over the point where the four feet meet. The feet stand
 * apart up to the top of the socket (4.75mm), so the column there holds only
 * the floor the pocket leaves above them.
 */
function seamPocket(overrides: Partial<Cutout>): Cutout {
  return pocket({ x: 30.55, y: 30.55, depthMode: 'floor', ...overrides });
}

/** A fixed pocket over the same point, asking for more than the fill holds. */
function deepSeamPocket(overrides: Partial<Cutout>): Cutout {
  return pocket({ x: 30.55, y: 30.55, cutDepth: 30, ...overrides });
}

/** The least fill the designer offers: thinner than the floor every pocket keeps. */
const THINNEST_FILL_MM = 0.5;
const THIN_FILL_TOP_OFFSET =
  binDimensions({ ...DEFAULT_BIN_PARAMS, style: 'solid', base: SOCKETED, height: 4 }).wallHeight -
  THINNEST_FILL_MM;

function assertBridgesSeams(result: MeshData): void {
  for (const [x, y] of [
    [0, 0],
    [0, 6],
    [6, 0],
  ] as const) {
    const crossings = columnCrossings(result, x, y);
    expect(crossings).toHaveLength(2);
    expect(crossings[0]).toBeCloseTo(4.75, 1);
    expect(crossings[1]).toBeCloseTo(5.35, 1);
  }
}

export const cutoutDepthModes = [
  defineScenario('cutoutDepthModes', 'through cut opens a socketed bin to the bed', {
    params: {
      style: 'solid',
      base: SOCKETED,
      height: 4,
      cutouts: [pocket({ depthMode: 'through' })],
    },
    forExport: true,
    assert: 'structural',
    customAssert: assertOpenThrough,
  }),
  defineScenario('cutoutDepthModes', 'through cut opens a flat bin to the bed', {
    params: {
      style: 'solid',
      base: FLAT,
      height: 4,
      cutouts: [pocket({ depthMode: 'through' })],
    },
    forExport: true,
    assert: 'structural',
    customAssert: assertOpenThrough,
  }),
  defineScenario('cutoutDepthModes', 'repeated through cuts each open to the bed', {
    params: {
      style: 'solid',
      base: SOCKETED,
      height: 4,
      cutouts: [
        pocket({
          depthMode: 'through',
          array: {
            mode: 'grid',
            cols: 2,
            rows: 1,
            pitchX: 41.5,
            pitchY: 0,
            count: 2,
            radius: 0,
            startAngle: 0,
            rotateToCenter: false,
          },
        }),
      ],
    },
    forExport: true,
    assert: 'structural',
    customAssert: (result, params) => {
      assertOpenThrough(result, params);
      const { x, y } = pocketColumn(result, params);
      expect(columnCrossings(result, x + 41.5, y)).toEqual([]);
    },
  }),
  defineScenario('cutoutDepthModes', 'leaning floored pocket keeps its low edge on the floor', {
    params: {
      style: 'solid',
      base: FLAT,
      height: 3,
      cutouts: [
        pocket({ x: 25.55, y: 30.55, depth: 20, leanDeg: 30, depthMode: 'floor', floorMm: 8 }),
      ],
    },
    forExport: true,
    assert: 'structural',
    customAssert: (result) => {
      // On a flat solid bin every vertex above the bed belongs to the top or
      // to the pocket, so the lowest of them is the pocket floor's low edge.
      let lowest = Infinity;
      for (let i = 2; i < result.vertices.length; i += 3) {
        const z = result.vertices[i];
        if (z > 0.5 && z < lowest) lowest = z;
      }
      expect(lowest).toBeCloseTo(8, 1);
    },
  }),
  defineScenario(
    'cutoutDepthModes',
    'leaning floored path keeps its cleared low edge on the floor',
    {
      params: {
        style: 'solid',
        base: FLAT,
        height: 3,
        cutouts: [
          pocket({
            shape: 'path',
            x: 25.55,
            y: 30.55,
            width: 20,
            depth: 20,
            clearance: 2,
            leanDeg: 30,
            depthMode: 'floor',
            floorMm: 8,
            path: [
              { x: 25.55, y: 30.55, handleIn: null, handleOut: null, symmetric: false },
              { x: 45.55, y: 30.55, handleIn: null, handleOut: null, symmetric: false },
              { x: 45.55, y: 50.55, handleIn: null, handleOut: null, symmetric: false },
              { x: 25.55, y: 50.55, handleIn: null, handleOut: null, symmetric: false },
            ],
          }),
        ],
      },
      forExport: true,
      assert: 'structural',
      customAssert: (result) => {
        let lowest = Infinity;
        for (let i = 2; i < result.vertices.length; i += 3) {
          const z = result.vertices[i];
          if (z > 0.5 && z < lowest) lowest = z;
        }
        expect(lowest).toBeCloseTo(8, 1);
      },
    }
  ),
  defineScenario('cutoutDepthModes', 'floored pocket bridges the seams at its default floor', {
    params: { style: 'solid', base: SOCKETED, height: 4, cutouts: [seamPocket({})] },
    forExport: true,
    assert: 'structural',
    customAssert: assertBridgesSeams,
  }),
  defineScenario('cutoutDepthModes', 'floored pocket bridges the seams at a floor on the feet', {
    params: { style: 'solid', base: SOCKETED, height: 4, cutouts: [seamPocket({ floorMm: 4.75 })] },
    forExport: true,
    assert: 'structural',
    customAssert: assertBridgesSeams,
  }),
  defineScenario('cutoutDepthModes', 'fixed pocket deeper than the fill bridges the seams', {
    params: { style: 'solid', base: SOCKETED, height: 4, cutouts: [deepSeamPocket({})] },
    forExport: true,
    assert: 'structural',
    customAssert: assertBridgesSeams,
  }),
  // 30mm wide, so the 6mm the lean carries the floor sideways keeps every probe under it.
  defineScenario('cutoutDepthModes', 'leaning pocket clipped by the fill bridges the seams', {
    params: {
      style: 'solid',
      base: SOCKETED,
      height: 4,
      cutouts: [deepSeamPocket({ x: 25.55, y: 25.55, width: 30, depth: 30, leanDeg: 15 })],
    },
    forExport: true,
    assert: 'structural',
    customAssert: assertBridgesSeams,
  }),
  defineScenario('cutoutDepthModes', 'pocket in a fill thinner than the floor cuts nothing', {
    params: {
      style: 'solid',
      base: SOCKETED,
      height: 4,
      cutoutConfig: { topOffset: THIN_FILL_TOP_OFFSET },
      cutouts: [pocket({})],
    },
    forExport: true,
    assert: 'structural',
    customAssert: (result, params) => {
      const { x, y } = pocketColumn(result, params);
      const beside = columnCrossings(result, x + POCKET.width, y).at(-1) ?? 0;
      expect(columnCrossings(result, x, y).at(-1)).toBeCloseTo(beside, 2);
    },
  }),
  defineScenario('cutoutDepthModes', 'floored pocket keeps its floor above the underside', {
    params: {
      style: 'solid',
      base: SOCKETED,
      height: 4,
      cutouts: [pocket({ depthMode: 'floor', floorMm: 9 })],
    },
    forExport: true,
    assert: 'structural',
    customAssert: (result, params) => {
      const { x, y } = pocketColumn(result, params);
      const crossings = columnCrossings(result, x, y);
      expect(crossings[0]).toBeCloseTo(0, 1);
      expect(crossings.at(-1)).toBeCloseTo(9, 1);
    },
  }),
];
