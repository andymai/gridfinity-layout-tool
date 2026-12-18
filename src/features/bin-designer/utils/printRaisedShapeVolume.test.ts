import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import type { BinParams, Cutout } from '../types';
import { estimatePrint } from './printEstimates';
import { raisedShapesVolume } from './printRaisedShapeVolume';

function peg(over: Partial<Cutout> = {}): Cutout {
  return {
    id: 'peg',
    shape: 'circle',
    x: 20,
    y: 20,
    width: 10,
    depth: 10,
    cutDepth: 20,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    ...over,
  };
}

const BIN: BinParams = { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, height: 6 };
const CYLINDER = Math.PI * 5 * 5 * 20;

describe('raisedShapesVolume', () => {
  it('prices a peg as the prism of its outline', () => {
    expect(raisedShapesVolume({ ...BIN, raisedShapes: [peg()] }, 100)).toBeCloseTo(CYLINDER, 3);
  });

  it('stops a tall peg at the ceiling', () => {
    expect(raisedShapesVolume({ ...BIN, raisedShapes: [peg({ cutDepth: 500 })] }, 30)).toBeCloseTo(
      Math.PI * 25 * 30,
      3
    );
  });

  it('counts every copy of a repeat and leaves out hidden shapes', () => {
    const repeat = peg({
      array: {
        mode: 'grid',
        cols: 3,
        rows: 1,
        pitchX: 20,
        pitchY: 20,
        count: 1,
        radius: 0,
        startAngle: 0,
        rotateToCenter: false,
      },
    });
    const hidden = peg({ id: 'hidden', hidden: true });
    expect(raisedShapesVolume({ ...BIN, raisedShapes: [repeat, hidden] }, 100)).toBeCloseTo(
      3 * CYLINDER,
      3
    );
  });

  it('counts each copy of a repeated group', () => {
    const repeat = {
      mode: 'grid' as const,
      cols: 3,
      rows: 1,
      pitchX: 30,
      pitchY: 30,
      count: 1,
      radius: 0,
      startAngle: 0,
      rotateToCenter: false,
    };
    const outer = peg({ id: 'outer', groupId: 'tube', groupOp: 'subtract', array: repeat });
    const bore = peg({
      id: 'bore',
      x: 22,
      y: 22,
      width: 6,
      depth: 6,
      groupId: 'tube',
      groupOp: 'subtract',
      array: repeat,
    });
    expect(raisedShapesVolume({ ...BIN, raisedShapes: [outer, bore] }, 100)).toBeCloseTo(
      3 * CYLINDER,
      3
    );
  });

  it('adds nothing on a bin the shapes do not build on', () => {
    expect(raisedShapesVolume({ ...BIN, style: 'slotted', raisedShapes: [peg()] }, 100)).toBe(0);
  });

  it('moves the print estimate by the peg', () => {
    const added =
      estimatePrint({ ...BIN, raisedShapes: [peg()] }).volumeMm3 - estimatePrint(BIN).volumeMm3;
    expect(Math.abs(added - CYLINDER)).toBeLessThanOrEqual(1);
  });
});
