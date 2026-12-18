import { describe, it, expect } from 'vitest';
import type { Cutout, PathPoint } from '@/shared/types/bin';
import { clearedProfile } from './cutoutFit';
import { cutoutCutSize } from './cutoutCutSize';

const FILL = 100;

const pocket = (overrides: Partial<Cutout> = {}): Cutout => ({
  id: 'p',
  shape: 'rectangle',
  x: 10,
  y: 10,
  width: 40,
  depth: 20,
  cutDepth: 50,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  ...overrides,
});

const corner = (x: number, y: number): PathPoint => ({
  x,
  y,
  handleIn: null,
  handleOut: null,
  symmetric: false,
});

describe('cutoutCutSize', () => {
  it('adds the clearance to the wall and two chamfer widths to the rim', () => {
    const size = cutoutCutSize(
      pocket({ shape: 'circle', width: 81, depth: 81, clearance: 0.4, chamferWidth: 1.2 }),
      FILL
    );
    expect(size?.wall.w).toBeCloseTo(81.4, 6);
    expect(size?.wall.d).toBeCloseTo(81.4, 6);
    expect(size?.rim?.w).toBeCloseTo(83.8, 6);
    expect(size?.rim?.d).toBeCloseTo(83.8, 6);
  });

  it('gives a rectangle no clearance, as the builder does', () => {
    const size = cutoutCutSize(pocket({ clearance: 0.4, chamferWidth: 1 }), FILL);
    expect(size?.wall).toEqual({ w: 40, d: 20 });
    expect(size?.rim?.w).toBeCloseTo(42, 6);
    expect(size?.rim?.d).toBeCloseTo(22, 6);
  });

  it('grows a path by the clearance on each side', () => {
    const size = cutoutCutSize(
      pocket({
        shape: 'path',
        width: 20,
        depth: 20,
        clearance: 0.4,
        chamferWidth: 1,
        path: [corner(10, 10), corner(30, 10), corner(30, 30), corner(10, 30)],
      }),
      FILL
    );
    expect(size?.wall.w).toBeCloseTo(20.8, 3);
    expect(size?.rim?.w).toBeCloseTo(22.8, 3);
  });

  it('keeps a trapezoid to its cleared box', () => {
    const c = pocket({ shape: 'trapezoid', width: 30, depth: 20, clearance: 0.4 });
    const size = cutoutCutSize(c, FILL);
    expect(size?.wall.w).toBeCloseTo(clearedProfile(c).w, 6);
    expect(size?.wall.d).toBeCloseTo(clearedProfile(c).d, 6);
  });

  it('caps the chamfer by the depth of the shallower side', () => {
    expect(cutoutCutSize(pocket({ cutDepth: 1, chamferWidth: 2 }), FILL)?.rim?.w).toBeCloseTo(
      41.6,
      6
    );
    const split = pocket({
      chamferWidth: 1,
      split: { a: { x: 0, y: -10 }, b: { x: 0, y: 10 }, cutDepth: 0.6 },
    });
    expect(cutoutCutSize(split, FILL)?.rim?.w).toBeCloseTo(40.8, 6);
  });

  it('caps the cut by the fill, as the worker caps the cutter', () => {
    const shallowFill = cutoutCutSize(pocket({ cutDepth: 5, chamferWidth: 1 }), 1);
    expect(shallowFill?.rim?.w).toBeCloseTo(41.6, 6);
    expect(shallowFill?.rim?.d).toBeCloseTo(21.6, 6);
    expect(cutoutCutSize(pocket({ chamferWidth: 1 }), 0)).toBeNull();
  });

  it('has no rim without an entry edge or on a lean', () => {
    expect(cutoutCutSize(pocket(), FILL)?.rim).toBeNull();
    expect(cutoutCutSize(pocket({ chamferWidth: 0.04 }), FILL)?.rim).toBeNull();
    const leaned = cutoutCutSize(pocket({ chamferWidth: 1, leanDeg: 10 }), FILL);
    expect(leaned?.wall).toEqual({ w: 40, d: 20 });
    expect(leaned?.rim).toBeNull();
  });

  it('gives no size where the outlines do not hold it', () => {
    expect(cutoutCutSize(pocket({ shape: 'mesh' }), FILL)).toBeNull();
    expect(cutoutCutSize(pocket({ shape: 'knifeSlot' }), FILL)).toBeNull();
    expect(cutoutCutSize(pocket({ shape: 'text' }), FILL)).toBeNull();
  });
});
