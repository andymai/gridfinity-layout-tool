import { mm } from '@/core/types';
import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { DrawerOutline } from '@/core/types';
import type { Bound } from '@/shared/components/preview/parts/clippedSurface';
import { buildFullParams } from './buildFullParams';
import type { BodyCells, PlateMesh, PlatePartKey, PlateRay } from './plateParts';
import {
  cellsBody,
  pieceKey,
  pieceLabelOf,
  platePicker,
  plateParts,
  plateShape,
  railBody,
} from './plateParts';
import { computeBaseplateTiling } from './splitPlanner';

/** A slab from z 0 to 5, as twelve triangles and the edges of its top. */
function slab(x0: number, y0: number, x1: number, y1: number): PlateMesh {
  const corners = [0, 5].flatMap((z) => [
    [x0, y0, z],
    [x1, y0, z],
    [x1, y1, z],
    [x0, y1, z],
  ]);
  const quads = [
    [0, 3, 2, 1],
    [4, 5, 6, 7],
    [0, 1, 5, 4],
    [1, 2, 6, 5],
    [2, 3, 7, 6],
    [3, 0, 4, 7],
  ];
  return {
    vertices: Float32Array.from(corners.flat()),
    indices: Uint32Array.from(quads.flatMap(([a, b, c, d]) => [a, b, c, a, c, d])),
    edgeVertices: Float32Array.from([4, 5, 5, 6, 6, 7, 7, 4].flatMap((corner) => corners[corner])),
  };
}

const down = (x: number, y: number): PlateRay => ({
  origin: { x, y, z: 100 },
  direction: { x: 0, y: 0, z: -1 },
});
const params = (stored: Partial<typeof DEFAULT_BASEPLATE_PARAMS>, outline?: DrawerOutline) =>
  buildFullParams(
    { ...DEFAULT_BASEPLATE_PARAMS, ...stored },
    ...([2, 1, 42, 'end', 'end', undefined, outline] as const)
  );
const padding = (paddingLeft: number, paddingFront: number) =>
  ({ paddingLeft, paddingFront }) as Partial<typeof DEFAULT_BASEPLATE_PARAMS>;

/** 2 x 1 cells of 42 mm, with 10 mm on the left and 8 mm at the front. */
const PADDED = params(padding(10, 8));
const CELLS: BodyCells = {
  ...{ key: 'grid', x: 0, y: 0, widthMm: 84, depthMm: 42 },
  padded: ['left', 'front'],
};
const plate = cellsBody(slab(-52, -29, 42, 21), { x: 0, y: 0 }, CELLS);

function boxOf(points: Float32Array): readonly number[] {
  const along = (axis: number) => [...points].filter((_, i) => i % 3 === axis);
  return [0, 1].flatMap((axis) => [Math.min(...along(axis)), Math.max(...along(axis))]);
}

describe('plateParts', () => {
  it('has the grid of a plate in one piece, and the sides that have padding', () => {
    expect(plateParts(PADDED, [])).toEqual([
      { key: 'grid', kind: 'grid', sizeMm: [84, 42] },
      { key: 'padding:front', kind: 'padding', side: 'front', sizeMm: [8] },
      { key: 'padding:left', kind: 'padding', side: 'left', sizeMm: [10] },
    ]);
  });

  it('has the pieces of a split plate in place of its grid, at the size that they print', () => {
    const tiling = computeBaseplateTiling(PADDED, 60);
    const parts = plateParts(PADDED, tiling.pieces);
    expect(parts.map(({ key }) => key)).toEqual([
      ...['piece:A1', 'piece:B1'],
      ...['padding:front', 'padding:left'],
    ]);
    expect(parts[0].sizeMm).toEqual([52, 50]);
    expect(parts[1].sizeMm).toEqual([42, 50]);
    const joined = params({ ...padding(10, 8), connectorNubs: true, connectorStyle: 'dovetail' });
    const [, withTongue] = plateParts(joined, computeBaseplateTiling(joined, 60).pieces);
    expect(withTongue.sizeMm).toEqual([43.5, 50]);
  });

  it('tells a piece by its label', () => {
    expect(pieceLabelOf(pieceKey('B12'))).toBe('B12');
    expect(pieceLabelOf('padding:left')).toBeNull();
  });
});

describe('platePicker', () => {
  const pick = platePicker([plate], PADDED);

  it.each<readonly [string, number, number, PlatePartKey | null]>([
    ['over the cells', 20, 10, 'grid'],
    ['over the left padding', -45, 0, 'padding:left'],
    ['over the front padding', 0, -25, 'padding:front'],
    ['over the corner of both', -45, -25, 'padding:front'],
    ['beside the plate', 60, 0, null],
  ])('finds the part %s', (_, x, y, key) => {
    expect(pick(down(x, y), null)).toBe(key);
  });

  it('finds padding from its side', () => {
    const fromLeft = { origin: { x: -200, y: 0, z: 2 }, direction: { x: 1, y: 0, z: 0 } };
    expect(pick(fromLeft, null)).toBe('padding:left');
  });

  it('goes by what a cut leaves', () => {
    const fromLeft = { origin: { x: -200, y: 0, z: 2 }, direction: { x: 1, y: 0, z: 0 } };
    const rightHalf: Bound = [1, 0, 0, 0];
    expect(pick(fromLeft, rightHalf)).toBe('grid');
    expect(pick(down(-20, 0), rightHalf)).toBeNull();
  });

  it('finds the nearest of two bodies', () => {
    const rail = railBody(slab(-5, -21, 5, 21), { x: -60, y: 0 }, 'left');
    const both = platePicker([plate, rail], PADDED);
    const fromLeft = { origin: { x: -200, y: 0, z: 2 }, direction: { x: 1, y: 0, z: 0 } };
    expect(both(fromLeft, null)).toBe('padding:left');
    expect(
      both({ ...fromLeft, origin: { x: 200, y: 0, z: 2 }, direction: { x: -1, y: 0, z: 0 } }, null)
    ).toBe('grid');
  });

  it('finds nothing where a shaped plate has no plate, also with its pieces apart', () => {
    const outline: DrawerOutline = {
      vertices: [
        { x: 0, y: 0 },
        { x: 84, y: 0 },
        { x: 84, y: 21 },
        { x: 42, y: 21 },
        { x: 42, y: 42 },
        { x: 0, y: 42 },
      ],
    };
    const shaped = params({}, outline);
    const mesh = slab(-42, -21, 42, 21);
    const cells = { ...CELLS, padded: [] };
    const whole = platePicker([cellsBody(mesh, { x: 0, y: 0 }, cells)], shaped);
    expect(whole(down(-20, 10), null)).toBe('grid');
    expect(whole(down(20, 10), null)).toBeNull();
    const moved = cellsBody(mesh, { x: 30, y: 0 }, { ...cells, x: 30 }, { x: 30, y: 0 });
    const apart = platePicker([moved], shaped);
    expect(apart(down(20, 10), null)).toBe('grid');
    expect(apart(down(50, 10), null)).toBeNull();
    // Low over the empty corner, onto the wall of the plate behind it.
    const low = { origin: { x: 200, y: 10, z: 7 }, direction: { x: -1, y: 0, z: -0.02 } };
    expect(whole(low, null)).toBe('grid');
  });

  it('finds nothing beside a rounded corner', () => {
    const rounded = params({ cornerRadius: mm(10) });
    const cells = { ...CELLS, padded: [] };
    const at = platePicker([cellsBody(slab(-42, -21, 42, 21), { x: 0, y: 0 }, cells)], rounded);
    expect(at(down(41, 20), null)).toBeNull();
    expect(at(down(38, 17), null)).toBe('grid');
    // Over the empty corner, onto the round wall behind it.
    const low = { origin: { x: 200, y: 20, z: 2 }, direction: { x: -1, y: 0, z: 0 } };
    expect(at(low, null)).toBe('grid');
  });

  it('finds the square corners of a body whose padding is a rail', () => {
    const railed = params({ ...padding(10, 0), cornerRadius: mm(10), detachMargins: true });
    const cells = { ...CELLS, padded: [] };
    const at = platePicker([cellsBody(slab(-42, -21, 42, 21), { x: 0, y: 0 }, cells)], railed);
    expect(at(down(-41, 20), null)).toBe('grid');
    expect(at(down(41, 20), null)).toBeNull();
  });

  it('gives a tongue to the piece that it reaches into, unless the pieces are apart', () => {
    const piece = (key: PlatePartKey, x: number, mesh: PlateMesh, seams: BodyCells['seams']) =>
      cellsBody(mesh, { x, y: 0 }, { ...CELLS, key, x, widthMm: 42, padded: [], seams });
    const left = slab(-21, -21, 24, 21);
    const right = slab(-21, -21, 21, 21);
    const plain = params({});
    const b = piece('piece:B1', 21, right, ['left']);
    const together = platePicker([piece('piece:A1', -21, left, ['right']), b], plain);
    expect(together(down(1, 0), null)).toBe('piece:B1');
    expect(together(down(-1, 0), null)).toBe('piece:A1');
    const alone = platePicker([piece('piece:A1', -21, left, [])], plain);
    expect(alone(down(1, 0), null)).toBe('piece:A1');
  });

  it('meets an arm of the plate however narrow it is', () => {
    const arm = params(
      {},
      {
        vertices: [
          { x: 0, y: 0 },
          { x: 84, y: 0 },
          { x: 84, y: 10 },
          { x: 62, y: 10 },
          { x: 62, y: 42 },
          { x: 60, y: 42 },
          { x: 60, y: 10 },
          { x: 0, y: 10 },
        ],
      }
    );
    const cells = { ...CELLS, padded: [] };
    const at = platePicker([cellsBody(slab(-42, -21, 42, 21), { x: 0, y: 0 }, cells)], arm);
    const along = (y: number): PlateRay => ({
      origin: { x: -200, y, z: 2 },
      direction: { x: 1, y: 0, z: 0 },
    });
    expect(at(along(9), null)).toBe('grid');
    expect(at({ ...along(20.9), direction: { x: 1, y: 0.002, z: 0 } }, null)).toBeNull();
    expect(at(along(9), [-1, 0, 0, 10])).toBeNull();
  });
});

describe('plateShape', () => {
  it('has the surface and the edges of a part, up to where the next one begins', () => {
    const left = plateShape([plate], ['padding:left']);
    expect(boxOf(left.surface)).toEqual([-52, -42, -21, 21]);
    expect(boxOf(left.edges)).toEqual([-52, -42, -21, 21]);
    expect(boxOf(plateShape([plate], ['padding:front']).surface)).toEqual([-52, 42, -29, -21]);
    expect(boxOf(plateShape([plate], ['grid']).surface)).toEqual([-42, 42, -21, 21]);
  });

  it('stops at a cut', () => {
    expect(boxOf(plateShape([plate], ['grid'], [1, 0, 0, 0]).surface)).toEqual([0, 42, -21, 21]);
  });

  it('follows a piece to where it is, turned or not', () => {
    const mesh = slab(-31, -21, 21, 21);
    const cells = {
      ...CELLS,
      key: 'piece:B1',
      widthMm: 42,
      x: 100,
      padded: ['right'],
    } satisfies BodyCells;
    const turned = cellsBody(mesh, { x: 100, y: 5, turned: true }, { ...cells, y: 5 });
    expect(boxOf(plateShape([turned], ['piece:B1']).surface)).toEqual([79, 131, -16, 26]);
    expect(boxOf(plateShape([turned], ['padding:right']).surface)).toEqual([121, 131, -16, 26]);
    expect(platePicker([turned], PADDED)(down(125, 0), null)).toBe('padding:right');
  });

  it('takes several parts at once, and all cells of a split plate for its grid', () => {
    const both = plateShape([plate], ['padding:front', 'padding:left']);
    expect(boxOf(both.surface)).toEqual([-52, 42, -29, 21]);
    const piece = (label: string, x: number, padded: BodyCells['padded']) =>
      cellsBody(
        slab(-31, -21, 31, 21),
        { x, y: 0 },
        { ...CELLS, key: `piece:${label}`, x, widthMm: 42, padded }
      );
    const split = [piece('A1', -21, ['left']), piece('B1', 21, ['right'])];
    expect(boxOf(plateShape(split, ['grid']).surface)).toEqual([-42, 42, -21, 21]);
    expect(plateShape(split, ['padding:back']).surface).toHaveLength(0);
  });

  it('takes the padding of a side from every body along it', () => {
    const rail = (y: number) => railBody(slab(-5, -10, 5, 10), { x: -60, y }, 'left');
    expect(boxOf(plateShape([rail(-20), rail(20)], ['padding:left']).surface)).toEqual([
      -65, -55, -30, 30,
    ]);
  });
});
