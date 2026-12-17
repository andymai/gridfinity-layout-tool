/**
 * Ask AI's measured sizes against the solid that the kernel builds.
 *
 * `designSizes()` derives each height from constants, so a saved design reads
 * without a build. This measures the real mesh: the top of the lip or the wall
 * is the mesh's top, a divider's top is the highest surface over its centre
 * line, and a tab's top is the highest surface over its shelf.
 *
 *   pnpm run test:run -- src/features/generation/worker/generators/designSizes.scenario
 */
// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { initBrepjs, getGenerateBin } from './__kernel-tests__/wasmInit';
import { boundingBox, columnCrossings } from './__kernel-tests__/meshAssertions';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { DEFAULT_TRAY_BOTTOM } from '@/features/bin-designer/types';
import type { BinParams } from '@/features/bin-designer/types';
import { designSizes } from '@/shared/utils/designSizes';
import { labelTabFootprints, labelTabInteriorDims } from '@/shared/utils/labelTabPlan';

beforeAll(async () => {
  await initBrepjs();
}, 30_000);

// Off the centre axes and the diagonals, which fan triangulation follows.
const FLOOR_X = -9.7;
const FLOOR_Y = -6.1;

function params(extra: Partial<BinParams> = {}, stackingLip = true): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: 2,
    height: 4,
    compartments: { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells: [0, 1] },
    label: { ...DEFAULT_BIN_PARAMS.label, enabled: true },
    ...extra,
    base: { ...DEFAULT_BIN_PARAMS.base, stackingLip },
  };
}

function highest(crossings: number[]): number {
  const top = crossings[crossings.length - 1];
  if (top === undefined) throw new Error('probe column missed the mesh');
  return top;
}

/** The middle of the first tab's shelf, in the mesh's frame. */
function shelfProbe(p: BinParams): { x: number; y: number } {
  const dims = labelTabInteriorDims(p);
  if (dims === null) throw new Error('no interior for tabs');
  const [tab] = labelTabFootprints(
    p,
    dims.innerW,
    dims.innerD,
    dims.interiorHeight,
    p.wallThickness
  );
  if (tab === undefined) throw new Error('no tab planned');
  return { x: (tab.xMin + tab.xMax) / 2, y: (tab.yMin + tab.yMax) / 2 };
}

describe('measured sizes match generated geometry', () => {
  const cases: Array<[string, BinParams]> = [
    ['dividers and tabs with a lip', params()],
    ['dividers and tabs without a lip', params({}, false)],
    [
      'low dividers and a dropped tab',
      params({
        compartments: {
          ...params().compartments,
          dividerHeight: 14,
        },
        label: { ...params().label, height: 18 },
      }),
    ],
    ['exterior-wall collar', params({ extraWallHeightMm: 6 })],
  ];

  it.each(cases)('%s', (_name, p) => {
    const sizes = designSizes(p);
    const mesh = getGenerateBin()(p);

    expect(boundingBox(mesh.vertices).maxZ).toBeCloseTo(sizes.tops.lip ?? sizes.tops.wall, 1);
    expect(highest(columnCrossings(mesh, FLOOR_X, FLOOR_Y))).toBeCloseTo(
      sizes.tops.floor ?? NaN,
      1
    );
    expect(highest(columnCrossings(mesh, 0, FLOOR_Y))).toBeCloseTo(sizes.tops.dividers ?? NaN, 1);
    const shelf = shelfProbe(p);
    expect(highest(columnCrossings(mesh, shelf.x, shelf.y))).toBeCloseTo(sizes.tops.tabs ?? NaN, 1);
  });
});

describe('measured sizes follow the settings that move a part', () => {
  const two = { ...DEFAULT_BIN_PARAMS.compartments, cols: 2, rows: 1, cells: [0, 1] };

  it.each(['round', 'chamfer', 'flat'] as const)('the %s lip tip', (lipTip) => {
    const p = { ...DEFAULT_BIN_PARAMS, base: { ...DEFAULT_BIN_PARAMS.base, lipTip } };
    expect(boundingBox(getGenerateBin()(p).vertices).maxZ).toBeCloseTo(
      designSizes(p).tops.lip ?? NaN,
      1
    );
  });

  it('a raised compartment floor', () => {
    const p = { ...DEFAULT_BIN_PARAMS, compartments: { ...two, floorRaises: [5, null] } };
    const { tops } = designSizes(p);
    const mesh = getGenerateBin()(p);
    expect(highest(columnCrossings(mesh, -20.3, FLOOR_Y))).toBeCloseTo(
      tops.raisedFloors?.highest ?? NaN,
      1
    );
    expect(highest(columnCrossings(mesh, 20.3, FLOOR_Y))).toBeCloseTo(tops.floor ?? NaN, 1);
  });

  it('a leaning body', () => {
    const p = { ...DEFAULT_BIN_PARAMS, height: 3, slant: { side: 'right', angleDeg: 45 } };
    const box = boundingBox(getGenerateBin()(p as BinParams).vertices);
    expect(box.maxX - box.minX).toBeCloseTo(designSizes(p as BinParams).outer.width, 1);
  });

  it('a leaning base-only tile', () => {
    const p = {
      ...DEFAULT_BIN_PARAMS,
      height: 1,
      wallThickness: 1.2,
      base: { ...DEFAULT_BIN_PARAMS.base, tile: true },
      slant: { side: 'right', angleDeg: 45 },
    };
    const box = boundingBox(getGenerateBin()(p as BinParams).vertices);
    expect(box.maxX - box.minX).toBeCloseTo(designSizes(p as BinParams).outer.width, 1);
  });

  it('a shaped footprint with an empty edge', () => {
    const p: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      cellMask: { cols: 4, rows: 4, cells: [1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0] },
    };
    const box = boundingBox(getGenerateBin()(p).vertices);
    const { outer } = designSizes(p);
    expect(box.maxX - box.minX).toBeCloseTo(outer.width, 1);
    expect(box.maxY - box.minY).toBeCloseTo(outer.depth, 1);
  });

  it('the dividers of a Nesting base with the slotted style', () => {
    const p: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      style: 'slotted',
      compartments: two,
      base: {
        ...DEFAULT_BIN_PARAMS.base,
        style: 'lid',
        trayBottom: { ...DEFAULT_TRAY_BOTTOM, floorAtBed: true },
      },
    };
    const mesh = getGenerateBin()(p);
    expect(highest(columnCrossings(mesh, 0, FLOOR_Y))).toBeCloseTo(
      designSizes(p).tops.dividers ?? NaN,
      1
    );
  });
});
