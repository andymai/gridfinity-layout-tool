// @vitest-environment node
/**
 * Walls thicker than the outer corner radius (3.75 mm). An inner corner radius
 * of radius minus wall is negative there, and the shell then builds as a solid
 * block that is watertight and has the correct bounding box.
 */

import { beforeAll, describe, expect, it } from 'vitest';
import type { BinParams } from '@/shared/types/bin';
import { MAX_PLATE_THICKNESS_MM } from '@/shared/types/bin';
import type { MeshData } from '@/features/generation/bridge/types';
import { isOk } from '@/core/result';
import { parseSTLBinary } from '@/shared/generation/stlParser';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { STACK_JUNCTION_MM } from '@/shared/utils/heightUnits';
import { DEFAULT_SPLIT_CONNECTOR_CONFIG } from '@/features/bin-designer/constants/defaults';
import { SOCKET_HEIGHT } from './generatorConstants';
import type * as BinGeneratorModule from './binGenerator';
import { initTestKernel } from '@/test/initTestKernel';
import { stackSeat } from './__kernel-tests__/binStacking';
import {
  assertWatertight,
  meshTopologyStats,
  verticalSolidSpans,
} from './__kernel-tests__/meshAssertions';

let generateBin: (params: BinParams, onProgress: undefined, forExport: boolean) => MeshData;
let exportSplitBin: typeof BinGeneratorModule.exportSplitBin;

beforeAll(async () => {
  await initTestKernel();
  generateBin = (await import('./binOrchestrator')).generateBin;
  ({ exportSplitBin } = await import('./binGenerator'));
}, 60000);

const params = (over: Partial<BinParams> = {}): BinParams => ({
  ...DEFAULT_BIN_PARAMS,
  width: 2,
  depth: 2,
  height: 4,
  base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true },
  ...over,
});
/** Three of the four cells, in the half-cell mask that the shape editor writes. */
const L_SHAPE = {
  cols: 4,
  rows: 4,
  cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
};
const OUTER_HALF = (2 * 42 - 0.5) / 2;
const topAt = (mesh: MeshData, x: number, y: number): number =>
  Math.max(...verticalSolidSpans(mesh, x, y).map(([, to]) => to));

describe.each([3.2, 4, 6, 8])('a %s mm wall', (wallThickness) => {
  let mesh: MeshData;
  beforeAll(() => {
    mesh = generateBin(params({ wallThickness }), undefined, true);
  }, 60000);

  it('is one closed solid', () => {
    assertWatertight(mesh);
  });

  it('is as thick as asked, with an open cavity behind it', () => {
    const inside = OUTER_HALF - wallThickness;
    expect(topAt(mesh, inside + 0.1, 3)).toBeGreaterThan(20);
    expect(topAt(mesh, inside - 0.1, 3)).toBeLessThan(10);
  });

  it('keeps the floor of the thickest standard wall', () => {
    expect(topAt(mesh, 3, 3)).toBeCloseTo(SOCKET_HEIGHT + MAX_PLATE_THICKNESS_MM, 2);
  });

  it('seats the bin above it at the standard depth', () => {
    expect(stackSeat(mesh, mesh).junctionMm).toBeCloseTo(STACK_JUNCTION_MM, 1);
  });
});

describe('what stands inside an 8 mm wall', () => {
  it.each<[string, Partial<BinParams>]>([
    ['dividers', { compartments: { cols: 2, rows: 2, cells: [0, 1, 2, 3], thickness: 1.2 } }],
    [
      'a lowered solid fill',
      {
        base: { ...DEFAULT_BIN_PARAMS.base, stackingLip: true, solid: true },
        cutoutConfig: { topOffset: 3 },
      },
    ],
    ['label shelves', { label: { ...DEFAULT_BIN_PARAMS.label, enabled: true } }],
    ['a custom shape', { cellMask: L_SHAPE }],
  ])('leaves the lip to carry the next bin: %s', (_name, over) => {
    const lower = generateBin(params({ wallThickness: 8, ...over }), undefined, true);
    assertWatertight(lower);
    const upper = generateBin(params({ cellMask: over.cellMask }), undefined, true);
    expect(stackSeat(upper, lower).junctionMm).toBeCloseTo(STACK_JUNCTION_MM, 1);
  });
});

describe('a honeycomb bin', () => {
  it.each([2.6, 6, 8])('is open through to all four outer faces at %s mm', (wallThickness) => {
    const mesh = generateBin(
      params({
        height: 6,
        wallThickness,
        wallPattern: { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true, pattern: 'honeycomb' },
      }),
      undefined,
      true
    );
    const justInside = OUTER_HALF - 0.05;
    const along = [-12, -8, -4, 0, 4, 8, 12];
    const holed = (at: (u: number) => [number, number]): number =>
      along.filter((u) => verticalSolidSpans(mesh, ...at(u)).length > 1).length;
    expect({
      front: holed((u) => [u, -justInside]) > 3,
      back: holed((u) => [u, justInside]) > 3,
      left: holed((u) => [-justInside, u]) > 3,
      right: holed((u) => [justInside, u]) > 3,
    }).toEqual({ front: true, back: true, left: true, right: true });
  });
});

describe('a honeycomb wall beside a close divider', () => {
  const sides = { front: false, back: false, left: false, right: false };
  const innerFace = (1.5 * 42 - 0.5) / 2 - 8;
  const close = innerFace - 8.9;
  const cells = [0, 1, 2, 3, 4];

  it.each([
    { side: 'front', cols: 1, rows: 5, at: (u: number): [number, number] => [u, -close] },
    { side: 'back', cols: 1, rows: 5, at: (u: number): [number, number] => [u, close] },
    { side: 'left', cols: 5, rows: 1, at: (u: number): [number, number] => [-close, u] },
    { side: 'right', cols: 5, rows: 1, at: (u: number): [number, number] => [close, u] },
  ])('leaves the divider at the $side whole', ({ side, cols, rows, at }) => {
    const spansAcross = (enabled: boolean): number[] => {
      const mesh = generateBin(
        params({
          width: 1.5,
          depth: 1.5,
          height: 6,
          wallThickness: 8,
          compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols, rows, cells },
          wallPattern: {
            ...DEFAULT_BIN_PARAMS.wallPattern,
            pattern: 'honeycomb',
            sides: { ...sides, [side]: true },
            enabled,
          },
        }),
        undefined,
        true
      );
      return [-9, -6, -3, 0, 3, 6, 9].map((u) => verticalSolidSpans(mesh, ...at(u)).length);
    };
    expect(spansAcross(true)).toEqual(spansAcross(false));
  });
});

describe('a bin that its walls fill', () => {
  it('is solid, not a bin with a slit in it', () => {
    const mesh = generateBin(
      params({ width: 0.5, gridUnitMm: 25, wallThickness: 8 }),
      undefined,
      true
    );
    assertWatertight(mesh);
    expect(topAt(mesh, 0, 3)).toBeGreaterThan(20);
  });
});

describe('a split bin with 8 mm walls', () => {
  it.each(['none', 'key'] as const)(
    'gives two closed pieces with the joint "%s"',
    async (wallConnector) => {
      const { pieces } = await exportSplitBin(
        params({ width: 4, wallThickness: 8 }),
        [0],
        [],
        undefined,
        undefined,
        {
          ...DEFAULT_SPLIT_CONNECTOR_CONFIG,
          wallConnector,
        }
      );
      expect(pieces).toHaveLength(2);
      for (const piece of pieces) {
        const parsed = parseSTLBinary(piece.data);
        if (!isOk(parsed)) throw new Error('the piece is not a readable STL');
        const { vertices } = parsed.value;
        const indices = Uint32Array.from({ length: vertices.length / 3 }, (_, i) => i);
        const mesh = {
          vertices,
          normals: vertices,
          indices,
          edgeVertices: new Float32Array(),
          triangleCount: indices.length / 3,
        };
        expect(meshTopologyStats(mesh)).toMatchObject({
          boundaryEdges: 0,
          nonManifoldEdges: 0,
        });
      }
    }
  );
});
