import { describe, it, expect } from 'vitest';
import type { ResolvedBaseplateParams } from '@/shared/types/bin';
import { baseplatePocketDecider, plateCornerRadii } from './baseplateFrame';

function plate(overrides: Partial<ResolvedBaseplateParams> = {}): ResolvedBaseplateParams {
  return {
    width: 6,
    depth: 8,
    gridUnitMm: 42,
    magnetHoles: false,
    magnetDiameter: 6.5,
    magnetDepth: 2,
    paddingLeft: 13,
    paddingRight: 13,
    paddingFront: 25.5,
    paddingBack: 25.5,
    fractionalEdgeX: 'end',
    fractionalEdgeY: 'end',
    ...overrides,
  };
}

describe('plateCornerRadii', () => {
  it('keeps a radius that stops before the corner cell centre', () => {
    expect(plateCornerRadii(plate({ cornerRadius: 33 }))).toEqual({
      tl: 33,
      tr: 33,
      bl: 33,
      br: 33,
    });
  });

  it('stops each arc at the centre of its own corner cell', () => {
    expect(plateCornerRadii(plate({ cornerRadius: 50 }))).toEqual({
      tl: 34,
      tr: 34,
      bl: 34,
      br: 34,
    });
  });

  it('limits a corner by the padding of the two sides that meet there', () => {
    expect(plateCornerRadii(plate({ cornerRadius: 33, paddingRight: 0, paddingFront: 0 }))).toEqual(
      { tl: 33, tr: 21, bl: 21, br: 21 }
    );
  });

  it('takes the half pitch of each axis on a non-square grid', () => {
    expect(
      plateCornerRadii(
        plate({ gridUnitMmY: 22, paddingFront: 13, paddingBack: 13, cornerRadius: 33 })
      )
    ).toEqual({ tl: 24, tr: 24, bl: 24, br: 24 });
    expect(plateCornerRadii(plate({ gridUnitMmY: 22, paddingBack: 13, cornerRadius: 33 }))).toEqual(
      { tl: 24, tr: 24, bl: 33, br: 33 }
    );
  });

  it('keeps a corner of a small plate under half its short side', () => {
    const radii = plateCornerRadii(
      plate({ width: 1, depth: 1, paddingLeft: 30, paddingRight: 30, cornerRadius: 80 })
    );
    expect(radii.tl).toBeCloseTo(46.4, 6);
  });
});

describe('baseplatePocketDecider', () => {
  const cellAt = (centerX: number) => ({ centerX, centerY: 0, widthUnits: 1, depthUnits: 1 });
  /** Keeps the plate up to `end` mm from its left edge. */
  const upTo = (end: number): ResolvedBaseplateParams =>
    plate({
      width: 2,
      depth: 1,
      paddingLeft: 0,
      paddingRight: 0,
      paddingFront: 0,
      paddingBack: 0,
      outline: {
        vertices: [
          { x: 0, y: 0 },
          { x: end, y: 0 },
          { x: end, y: 42 },
          { x: 0, y: 42 },
        ],
      },
    });

  it('keeps a sliced pocket while a quarter of its cell is left', () => {
    const [left, right] = [cellAt(-21), cellAt(21)];
    expect(baseplatePocketDecider(upTo(42 + 13))(left)).toBe('full');
    expect(baseplatePocketDecider(upTo(42 + 13))(right)).toBe('clipped');
    expect(baseplatePocketDecider(upTo(42 + 5))(right)).toBe('none');
    expect(baseplatePocketDecider({ ...upTo(42 + 13), wholeCellsOnly: true })(right)).toBe('none');
    expect(baseplatePocketDecider(plate())(right)).toBe('full');
  });
});
