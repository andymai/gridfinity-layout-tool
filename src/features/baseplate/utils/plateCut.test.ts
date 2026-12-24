import { describe, expect, it } from 'vitest';
import { DEFAULT_CUT } from '@/shared/components/preview/cutView/cutPlacement';
import { baseplateTotalHeight } from '@/shared/printSettings/baseplateHeight';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import type { BaseplatePiece } from '../types/tiling';
import type { StackPreviewTowerLayout } from './stackPreview';
import { cutFocus, distanceToCut, plateCut, stackCut } from './plateCut';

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
    expect(plateCut(plate(wide)).start).toEqual({ x: 75 - 17, y: 75 - 17 });
    expect(plateCut(plate({ ...wide, gridUnitMmY: 42 })).start).toEqual({ x: 75 - 17, y: 63 - 13 });
    expect(plateCut(plate({ ...wide, magnetAnchor: 'center' })).start.x).toBe(75 - 13);
    expect(plateCut(plate({ ...wide, gridUnitMm: 25 })).start.x).toBe(37.5);
  });

  it('counts the whole cells from after a half cell that comes first', () => {
    const half = { width: 2.5, depth: 2.5 };
    expect(plateCut(plate({ ...half, fractionalEdgeX: 'start' })).start.x).toBe(42);
    expect(plateCut(plate(half)).start.x).toBe(63);
    expect(plateCut(plate({ ...half, width: 1.5, fractionalEdgeX: 'start' })).start.x).toBe(42);
  });

  it('leaves the middle for a plate without a whole cell', () => {
    expect(plateCut(plate({ width: 0.5 })).start.x).toBeUndefined();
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
  const tower = (over: Partial<StackPreviewTowerLayout>): StackPreviewTowerLayout => ({
    centerX: 0,
    centerY: 0,
    widthMm: 126,
    depthMm: 126,
    heightMm: 20,
    ...over,
  });
  const field = (...towers: StackPreviewTowerLayout[]) => ({
    widthMm: 500,
    depthMm: 500,
    heightMm: 20,
    towers,
  });

  it('measures from the towers, not from the space around them', () => {
    const two = field(tower({ centerX: -84 }), tower({ centerX: 84 }));
    const { body } = stackCut(two, plate());
    expect(body).toEqual({ min: [-147, -63, 0], max: [147, 63, 20] });
  });

  it('starts in the pocket nearest the middle of the field', () => {
    const { body, start } = stackCut(
      field(tower({ centerX: -84 }), tower({ centerX: 84 })),
      plate()
    );
    expect(body.min[0] + (start.x ?? 0)).toBe(-42);
    expect(body.min[1] + (start.y ?? 0)).toBe(0);
  });

  it('starts through magnet holes, and off a wall in an even tower', () => {
    const { body, start } = stackCut(field(tower({ depthMm: 168 })), plate({ magnetHoles: true }));
    expect(body.min[0] + (start.x ?? 0)).toBe(-13);
    expect(Math.abs(body.min[1] + (start.y ?? 0) + 13)).toBe(21);
  });

  it('stays clear of the walls when padding moves the pockets', () => {
    const { body, start } = stackCut(field(tower({ widthMm: 126 + 12 })), plate());
    expect(body.min[0] + (start.x ?? 0)).toBe(-10);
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
