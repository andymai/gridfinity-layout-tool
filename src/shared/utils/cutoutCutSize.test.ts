import { describe, it, expect } from 'vitest';
import type { BinParams, Cutout, CutoutArrayConfig, PathPoint } from '@/shared/types/bin';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { clearedProfile } from './cutoutFit';
import { cutoutCutSize } from './cutoutCutSize';
import type { CutSize } from './cutoutCutSize';
import { cutoutDepthFrame } from './cutoutDepth';
import { planNestedOpenings } from './nestedCutoutOpenings';

const pocket = (overrides: Partial<Cutout> = {}): Cutout => ({
  id: 'p',
  shape: 'rectangle',
  x: 10,
  y: 10,
  width: 40,
  depth: 20,
  cutDepth: 20,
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

function bin(cutouts: Cutout[], height = 6): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 3,
    depth: 3,
    height,
    style: 'solid',
    base: { ...DEFAULT_BIN_PARAMS.base, solid: true, stackingLip: false },
    cutouts,
  };
}

/** The size of `cutout` in a bin with `others`, with the worker's nesting plan. */
function sizeOf(cutout: Cutout, others: Cutout[] = [], height = 6): CutSize | null {
  const params = bin([...others, cutout], height);
  const fill = cutoutDepthFrame(params).fillDepthMm;
  return cutoutCutSize(cutout, params, planNestedOpenings(params.cutouts, fill));
}

/** A 1-unit bin's fill, shallower than the 3 mm chamfers below. */
const LOW = 1;
const lowFill = cutoutDepthFrame(bin([], LOW)).fillDepthMm;

const TRAY = pocket({ id: 'tray', x: 10, y: 10, width: 60, depth: 40, cutDepth: 6 });
const SLOT = pocket({
  id: 'slot',
  shape: 'slot',
  x: 25,
  y: 25,
  width: 30,
  depth: 10,
  cutDepth: 6.6,
  chamferWidth: 0.8,
});
const ROWS: CutoutArrayConfig = {
  mode: 'grid',
  cols: 1,
  rows: 2,
  pitchX: 1,
  pitchY: 20,
  count: 1,
  radius: 1,
  startAngle: 0,
  rotateToCenter: false,
};

describe('cutoutCutSize', () => {
  it('adds the clearance to the wall and two chamfer widths to the rim', () => {
    const size = sizeOf(
      pocket({ shape: 'circle', width: 81, depth: 81, clearance: 0.4, chamferWidth: 1.2 })
    );
    expect(size?.wall.w).toBeCloseTo(81.4, 6);
    expect(size?.wall.d).toBeCloseTo(81.4, 6);
    expect(size?.rim?.w).toBeCloseTo(83.8, 6);
    expect(size?.rim?.d).toBeCloseTo(83.8, 6);
  });

  it('gives a rectangle no clearance, as the builder does', () => {
    const size = sizeOf(pocket({ clearance: 0.4, chamferWidth: 1 }));
    expect(size?.wall).toEqual({ w: 40, d: 20 });
    expect(size?.rim?.w).toBeCloseTo(42, 6);
    expect(size?.rim?.d).toBeCloseTo(22, 6);
  });

  it('grows a path by the clearance on each side', () => {
    const size = sizeOf(
      pocket({
        shape: 'path',
        width: 20,
        depth: 20,
        clearance: 0.4,
        chamferWidth: 1,
        path: [corner(10, 10), corner(30, 10), corner(30, 30), corner(10, 30)],
      })
    );
    expect(size?.wall.w).toBeCloseTo(20.8, 3);
    expect(size?.rim?.w).toBeCloseTo(22.8, 3);
  });

  it('keeps a trapezoid to its cleared box', () => {
    const c = pocket({ shape: 'trapezoid', width: 30, depth: 20, clearance: 0.4 });
    const size = sizeOf(c);
    expect(size?.wall.w).toBeCloseTo(clearedProfile(c).w, 6);
    expect(size?.wall.d).toBeCloseTo(clearedProfile(c).d, 6);
  });

  it('caps the chamfer by the depth of the shallower side', () => {
    expect(sizeOf(pocket({ cutDepth: 1, chamferWidth: 2 }))?.rim?.w).toBeCloseTo(41.6, 6);
    const split = pocket({
      chamferWidth: 1,
      split: { a: { x: 0, y: -10 }, b: { x: 0, y: 10 }, cutDepth: 0.6 },
    });
    expect(sizeOf(split)?.rim?.w).toBeCloseTo(40.8, 6);
  });

  it('caps the cut by the fill, as the worker caps the cutter', () => {
    const size = sizeOf(pocket({ cutDepth: 5, chamferWidth: 3 }), [], LOW);
    expect(lowFill).toBeLessThan(3);
    expect(size?.rim?.w).toBeCloseTo(40 + 2 * (lowFill - 0.2), 6);
  });

  it('gives a through cut the chamfer that its deeper tool keeps', () => {
    const through = (chamferWidth: number) =>
      sizeOf(pocket({ cutDepth: 5, chamferWidth, depthMode: 'through' }), [], LOW);
    expect(through(3)?.rim?.w).toBeCloseTo(46, 6);
    // Past the shallowest tool a through cut can have, the base under the body sets the cap.
    expect(through(lowFill + 1)?.wall).toEqual({ w: 40, d: 20 });
    expect(through(lowFill + 1)?.rim).toBeNull();
  });

  it('has no rim without an entry edge or on a lean', () => {
    expect(sizeOf(pocket())?.rim).toBeNull();
    expect(sizeOf(pocket({ chamferWidth: 0.04 }))?.rim).toBeNull();
    const leaned = sizeOf(pocket({ chamferWidth: 1, leanDeg: 10 }));
    expect(leaned?.wall).toEqual({ w: 40, d: 20 });
    expect(leaned?.rim).toBeNull();
  });

  it('has no surface rim for a pocket that opens onto a tray floor', () => {
    expect(sizeOf(SLOT)?.rim?.w).toBeCloseTo(31.6, 6);
    const nested = sizeOf(SLOT, [TRAY]);
    expect(nested?.wall.w).toBeCloseTo(30, 6);
    expect(nested?.wall.d).toBeCloseTo(10, 6);
    expect(nested?.rim).toBeNull();
  });

  it('finds the repeat copies of a nested pocket', () => {
    const repeated = { ...SLOT, y: 14, depth: 8, array: ROWS };
    expect(sizeOf(repeated)?.rim).not.toBeNull();
    expect(sizeOf(repeated, [TRAY])?.rim).toBeNull();
  });

  it('sizes a union member, but not a member that a group op shapes', () => {
    const first = (groupOp: Cutout['groupOp']) =>
      pocket({ id: 'a', x: 60, groupId: 'g', groupOp, chamferWidth: 1 });
    const member = pocket({ id: 'b', groupId: 'g', chamferWidth: 1 });
    expect(sizeOf(member, [first('union')])?.rim?.w).toBeCloseTo(42, 6);
    expect(sizeOf(member, [first('subtract')])).toBeNull();
    expect(sizeOf(member, [first('intersect')])).toBeNull();
    expect(sizeOf(member, [first('exclude')])).toBeNull();
  });

  it('gives no size where the outlines do not hold it', () => {
    expect(sizeOf(pocket({ shape: 'mesh' }))).toBeNull();
    expect(sizeOf(pocket({ shape: 'knifeSlot' }))).toBeNull();
    expect(sizeOf(pocket({ shape: 'text' }))).toBeNull();
    expect(sizeOf(pocket({ chamferWidth: 1, hidden: true }))).toBeNull();
  });

  it('gives no size for a path that crosses itself, which cuts a plain box', () => {
    const bowtie = pocket({
      shape: 'path',
      width: 20,
      depth: 20,
      clearance: 0.4,
      chamferWidth: 1,
      path: [corner(10, 10), corner(30, 30), corner(30, 10), corner(10, 30)],
    });
    expect(sizeOf(bowtie)).toBeNull();
  });
});
