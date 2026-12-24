import { describe, expect, it } from 'vitest';
import type { DrawerOutline, StackPrintParams } from '@/core/types';
import { mm } from '@/core/types';
import { DEFAULT_CUT } from '@/shared/components/preview/cutView/cutPlacement';
import { baseplateTotalHeight } from '@/shared/printSettings/baseplateHeight';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import type { BaseplatePiece } from '../types/tiling';
import type { StackPreviewTower } from './stackPreview';
import { buildStackPreviewMeshes } from './stackPreview';
import type { StackMeshArrays } from './stackPrint';
import { planPlateFlip } from './stackPrint';
import { cutFocus, cutPlaces, distanceToCut, plateCut, stackCut, topCutHeight } from './plateCut';

const plate = (over: Partial<ResolvedBaseplateParams> = {}): ResolvedBaseplateParams => ({
  width: 4,
  depth: 3,
  gridUnitMm: 42,
  magnetHoles: false,
  magnetDiameter: 6.5,
  magnetDepth: 2,
  paddingLeft: 0,
  paddingRight: 0,
  paddingFront: 0,
  paddingBack: 0,
  fractionalEdgeX: 'end',
  fractionalEdgeY: 'end',
  ...over,
});

const piece = (col: number, row: number, over: Partial<BaseplatePiece>): BaseplatePiece =>
  ({ col, row, ...over }) as BaseplatePiece;

type Corners = readonly (readonly [number, number])[];

const cells = (corners: Corners): DrawerOutline => ({
  vertices: corners.map(([x, y]) => ({ x: x * 42, y: y * 42 })),
});

/** Three by three, without the middle cell and the one behind it. */
const U_SHAPE: Corners = [
  [0, 0],
  [3, 0],
  [3, 3],
  [2, 3],
  [2, 1],
  [1, 1],
  [1, 3],
  [0, 3],
];

/** Two by two, without the back right cell. */
const L_SHAPE: Corners = [
  [0, 0],
  [2, 0],
  [2, 1],
  [1, 1],
  [1, 2],
  [0, 2],
];

describe('plateCut', () => {
  it('measures from the edge of the padding, with the pockets around the origin', () => {
    const params = plate({ paddingLeft: 15, paddingBack: 14 });
    expect(plateCut(params).body).toEqual({
      min: [-99, -63, 0.1],
      max: [84, 77, 0.1 + baseplateTotalHeight(params)],
    });
  });

  it('starts in the middle pocket, and beside a wall in the middle keeps the larger part', () => {
    expect(plateCut(plate()).start).toEqual({ x: 105, y: 63 });
    expect(plateCut(plate({ depth: 4 })).start.y).toBe(63);
  });

  it('starts through a row of magnet holes, past the padding', () => {
    const { start } = plateCut(plate({ magnetHoles: true, paddingLeft: 15, paddingFront: 9 }));
    expect(start).toEqual({ x: 15 + 105 - 13, y: 9 + 63 - 13 });
  });

  it('finds the magnet holes where the grid and the anchor put them', () => {
    const wide = { magnetHoles: true, gridUnitMm: 50, width: 3 };
    expect(plateCut(plate(wide)).start).toEqual({ x: 75 + 17, y: 75 - 17 });
    expect(plateCut(plate({ ...wide, gridUnitMmY: 42 })).start).toEqual({ x: 75 + 17, y: 63 - 13 });
    expect(plateCut(plate({ ...wide, magnetAnchor: 'center' })).start.x).toBe(75 + 13);
    expect(plateCut(plate({ ...wide, gridUnitMm: 25 })).start.x).toBe(37.5);
  });

  it('counts the whole cells from after a half cell that comes first', () => {
    const half = { width: 2.5, depth: 2.5 };
    expect(plateCut(plate({ ...half, fractionalEdgeX: 'start' })).start.x).toBe(42);
    expect(plateCut(plate(half)).start.x).toBe(63);
    expect(plateCut(plate({ ...half, width: 1.5, fractionalEdgeX: 'start' })).start.x).toBe(42);
  });

  it('takes the middle of a plate that is less than a cell wide', () => {
    const narrow = plate({ width: 0.5, magnetHoles: true });
    expect(plateCut(narrow).start).toEqual({ x: 10.5, y: 63 - 13 });
  });

  it('goes through the holes of a narrow cell, which can be beside its middle', () => {
    const narrow = { width: 0.5, magnetHoles: true };
    expect(plateCut(plate({ ...narrow, gridUnitMm: 60 })).start).toEqual({ x: 15 + 7, y: 90 - 22 });
    expect(plateCut(plate({ ...narrow, gridUnitMm: 28 })).start).toEqual({ x: 7, y: 42 });
  });

  it('starts in a sliced pocket on a plate without a whole one', () => {
    const outline = cells([
      [1, 0],
      [2, 1],
      [1, 2],
      [0, 1],
    ]);
    const diamond = { width: 2, depth: 2, outline };
    const inside = { x: 63, y: expect.closeTo(29.4) };
    expect(plateCut(plate(diamond)).start).toEqual(inside);
    expect(plateCut(plate({ ...diamond, magnetHoles: true })).start).toEqual(inside);
    expect(plateCut(plate({ ...diamond, wholeCellsOnly: true })).start).toEqual({});
  });

  it('starts in a half cell when the outline leaves no larger pocket', () => {
    const outline = cells([
      [2, 0],
      [2.5, 0],
      [2.5, 1],
      [2, 1],
    ]);
    expect(plateCut(plate({ width: 2.5, depth: 1, outline })).start).toEqual({ x: 94.5, y: 21 });
  });

  it('starts inside a sliced pocket that has lost its middle', () => {
    const arm = 20 / 42;
    const outline = cells([
      [0, 0],
      [4, 0],
      [4, arm],
      [arm, arm],
      [arm, 4],
      [0, 4],
    ]);
    const { x = 0, y = 0 } = plateCut(plate({ depth: 4, outline })).start;
    expect(Math.min(x, y)).toBeGreaterThan(5);
    expect(Math.min(x, y)).toBeLessThan(15);
  });

  it('starts well inside a pocket that ends just before its middle', () => {
    const half = 20.7 / 42;
    const outline = cells([
      [0, 0],
      [1, 0],
      [1, half],
      [0, half],
    ]);
    const { y = 0 } = plateCut(plate({ width: 1, depth: 1, outline })).start;
    expect(y).toBeLessThan(15);
  });

  it('takes no cell for a pocket that too little is left of', () => {
    const band = cells([
      [0, 0.45],
      [2, 0.45],
      [2, 0.55],
      [0, 0.55],
    ]);
    expect(plateCut(plate({ width: 2, depth: 1, outline: band })).start).toEqual({});
  });

  it('starts in a pocket that the outline leaves there', () => {
    const u = plate({ width: 3, outline: cells(U_SHAPE) });
    expect(plateCut(u).start).toEqual({ x: 63, y: 21 });
    const turned = plate({ width: 3, outline: cells(U_SHAPE.map(([x, y]) => [3 - x, 3 - y])) });
    expect(plateCut(turned).start).toEqual({ x: 105, y: 63 });
  });

  it('uses the pitch of each axis', () => {
    expect(plateCut(plate({ gridUnitMmY: 50 })).start).toEqual({ x: 105, y: 75 });
  });

  it('follows the pieces when they are apart', () => {
    const pieces = [
      piece(0, 0, { gridOffsetX: 0, gridOffsetY: 0, widthUnits: 2, depthUnits: 3 }),
      piece(1, 0, { gridOffsetX: 2, gridOffsetY: 0, widthUnits: 2, depthUnits: 3 }),
    ];
    const { body, start } = plateCut(plate(), pieces);
    expect(body.max[0]).toBe(84 + 10);
    expect(body.max[1]).toBe(63);
    expect(start).toEqual({ x: 105 + 10, y: 63 });
  });
});

describe('stackCut', () => {
  const GAP: StackPrintParams = { enabled: true, gapMm: mm(0.2) };
  const PLATE_MM = 5;

  /** The bottom of a stacked plate, as large as its padding makes it. */
  function slab(params: ResolvedBaseplateParams): StackMeshArrays {
    const { min, max } = plateCut(params).body;
    return {
      vertices: new Float32Array([
        ...[min[0], min[1], 0],
        ...[max[0], min[1], 0],
        ...[max[0], max[1], PLATE_MM],
      ]),
      normals: new Float32Array(9),
      indices: new Uint32Array([0, 1, 2]),
      edgeVertices: new Float32Array(0),
    };
  }

  const tower = (
    params: ResolvedBaseplateParams,
    over: Partial<StackPreviewTower> = {}
  ): StackPreviewTower => ({
    mesh: slab(params),
    copies: 3,
    flip: planPlateFlip(params),
    places: cutPlaces(params),
    ...over,
  });

  /** Where the cuts of a field start in the scene, and what they are measured from. */
  function cutOf(towers: readonly StackPreviewTower[], separationMm = 0) {
    const { towerLayouts, ...field } = buildStackPreviewMeshes(towers, GAP, separationMm, 42);
    const cut = stackCut({ ...field, towers: towerLayouts, prints: towers });
    const { body, start } = cut;
    const at = (i: 0 | 1, mm = 0): number => Math.round((body.min[i] + mm) * 100) / 100;
    return { cut, body, x: at(0, start.x), y: at(1, start.y), z: start.z, towers: towerLayouts };
  }

  const square = plate({ width: 3 });

  it('measures from the towers, not from the space around them', () => {
    expect(cutOf([tower(square), tower(square)]).body).toEqual({
      min: [-147, -63, 0],
      max: [147, 63, expect.closeTo(15.4)],
    });
  });

  it('starts in the pocket nearest the middle of the field', () => {
    expect(cutOf([tower(square), tower(square)])).toMatchObject({ x: -42, y: 0 });
  });

  it('starts through magnet holes', () => {
    const magnets = plate({ width: 3, depth: 4, magnetHoles: true });
    expect(cutOf([tower(magnets)])).toMatchObject({ x: 13, y: -8 });
  });

  it('finds the pockets of a plate with padding on one side, or as much as a cell', () => {
    expect(cutOf([tower(plate({ width: 3, paddingFront: 22 }))])).toMatchObject({ x: 0, y: 11 });
    const corner = plate({ width: 3, paddingFront: 22, paddingLeft: 8 });
    for (const copies of [1, 3]) {
      expect(cutOf([tower(corner, { copies })])).toMatchObject({ x: 4, y: 11 });
    }
    const wide = plate({ width: 3, paddingFront: 21, paddingBack: 21 });
    expect(cutOf([tower(wide)])).toMatchObject({ x: 0, y: 0 });
  });

  it('turns the pockets of a shaped plate with the plate', () => {
    const corner = plate({ width: 2, depth: 2, outline: cells(L_SHAPE) });
    expect(cutPlaces(corner)).toHaveLength(9);
    const missing = ({ towers }: ReturnType<typeof cutOf>): string => {
      const [{ places }] = towers;
      const seen = [0, 3, 6].map((i) => `${places[i]},${places[i + 1]}`);
      return ['-21,-21', '21,-21', '-21,21', '21,21'].filter((at) => !seen.includes(at)).join();
    };
    const flip = { axis: 'x', offsetMm: 0 } as const;
    expect(missing(cutOf([tower(corner, { copies: 1, flip })]))).toBe('21,21');
    expect(missing(cutOf([tower(corner, { flip })]))).toBe('21,-21');
    const { mesh, places } = tower(corner);
    const layers = [{ mesh, places, flip, dxMm: 0, dyMm: 0, rotationDeg: 180 as const }];
    expect(missing(cutOf([tower(corner, { copies: 1, layers })]))).toBe('-21,-21');
  });

  it('starts in a pocket of the plate that it is level with, in a stack of several sizes', () => {
    const large = plate({ depth: 4 });
    const small = plate({ depth: 1 });
    const layer = (params: ResolvedBaseplateParams, dyMm: number) => {
      const { mesh, places, flip } = tower(params);
      return { mesh, places, flip, dxMm: 0, dyMm };
    };
    const layers = [layer(large, 0), layer(small, -63), layer(small, -63)];
    expect(cutOf([tower(large, { layers })])).toMatchObject({ x: 21, y: -63 });
  });

  it('knows how high a cut from above is as soon as the copies are apart', () => {
    const height = (offsetMm: number | null, separationMm: number) =>
      topCutHeight(
        { axis: 'z', offsetMm, flipped: false },
        cutOf([tower(square)], separationMm).cut
      );
    expect(height(null, 0)).toBeCloseTo(7.7);
    expect(height(null, 60)).toBeCloseTo(67.7);
    expect(height(100, 60)).toBe(100);
    expect(height(100, 0)).toBeCloseTo(15.2);
    const front = { axis: 'y', offsetMm: null, flipped: false } as const;
    expect(topCutHeight(front, cutOf([tower(square)]).cut)).toBeNull();
  });

  it('starts half way up a copy of its own tower, also when the copies are apart', () => {
    const towers = [
      tower(square),
      tower(square, { copies: 4 }),
      tower(square, { copies: 9 }),
      tower(square),
    ];
    expect(cutOf(towers.slice(1, 2), 30).z).toBeCloseTo(35.2 + 2.5);
    const { cut, body, z } = cutOf(towers);
    expect(z).toBeCloseTo(5.2 + 2.5);
    expect(body.max[2]).toBeGreaterThan(40);
    expect(cutFocus(DEFAULT_CUT, cut)[2]).toBe(z);
  });
});

describe('cutFocus', () => {
  it('looks at the face of the cut, where the other cuts would start', () => {
    const bounds = plateCut(plate({ paddingLeft: 15 }));
    const [x, y, z] = cutFocus(DEFAULT_CUT, bounds);
    expect([x, y]).toEqual([21, 0]);
    expect(z).toBeCloseTo((bounds.body.min[2] + bounds.body.max[2]) / 2);
    expect(cutFocus({ ...DEFAULT_CUT, offsetMm: 20 }, bounds)[1]).toBe(-43);
  });

  it('stays on the plate with an offset kept from a larger one', () => {
    const [, y] = cutFocus({ ...DEFAULT_CUT, offsetMm: 400 }, plateCut(plate()));
    expect(y).toBeCloseTo(62.8);
  });

  it('follows a cut past the plate to a rail beside it', () => {
    const bounds = plateCut(plate());
    const { min, max } = bounds.body;
    const shown = { min, max: [max[0], max[1] + 40, max[2]] } as const;
    const cut = { ...DEFAULT_CUT, offsetMm: 150 };
    expect(cutFocus(cut, bounds, shown)[1]).toBeCloseTo(87);
    expect(distanceToCut([0, 87, 2], cut, bounds, shown)).toBeCloseTo(0);
  });
});

it('measures how far a point is from the face of a cut', () => {
  const bounds = plateCut(plate());
  const far = (x: number, y: number): number => distanceToCut([x, y, 2], DEFAULT_CUT, bounds);
  expect([far(0, 0), far(-70, 0), far(0, -50), far(-124, -30)]).toEqual([0, 0, 50, 50]);
});
