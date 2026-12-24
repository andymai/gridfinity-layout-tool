import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, Cutout } from '@/shared/types/bin';
import { raisedShapesBuild } from './raisedShapes';

const PEG: Cutout = {
  id: 'peg',
  shape: 'circle',
  x: 10,
  y: 10,
  width: 8,
  depth: 8,
  cutDepth: 20,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
};

function bin(over: Partial<BinParams> = {}, base: Partial<BinParams['base']> = {}): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    raisedShapes: [PEG],
    ...over,
    base: { ...DEFAULT_BIN_PARAMS.base, ...base },
  };
}

describe('raisedShapesBuild', () => {
  it('builds on a standard bin with a closed floor', () => {
    expect(raisedShapesBuild(bin())).toBe(true);
    expect(raisedShapesBuild(bin({}, { lightweight: true, lightweightMode: 'underside' }))).toBe(
      true
    );
  });

  it('builds nothing without shapes', () => {
    expect(raisedShapesBuild(bin({ raisedShapes: undefined }))).toBe(false);
    expect(raisedShapesBuild(bin({ raisedShapes: [] }))).toBe(false);
  });

  it('builds only the shapes the worker builds: visible, of a raised kind', () => {
    const hidden = { ...PEG, id: 'h', hidden: true };
    expect(raisedShapesBuild(bin({ raisedShapes: [hidden] }))).toBe(false);
    expect(raisedShapesBuild(bin({ raisedShapes: [{ ...PEG, shape: 'mesh' }] }))).toBe(false);
    expect(raisedShapesBuild(bin({ raisedShapes: [hidden, PEG] }))).toBe(true);
  });

  it('builds nothing where the floor is not there to stand on', () => {
    expect(raisedShapesBuild(bin({ style: 'solid' }, { solid: true }))).toBe(false);
    expect(raisedShapesBuild(bin({ style: 'slotted' }))).toBe(false);
    expect(raisedShapesBuild(bin({}, { tile: true }))).toBe(false);
    expect(raisedShapesBuild(bin({}, { lightweight: true }))).toBe(false);
    expect(raisedShapesBuild(bin({}, { spacer: true }))).toBe(false);
    expect(
      raisedShapesBuild(bin({}, { style: 'lid', trayBottom: { floorAtBed: true } as never }))
    ).toBe(false);
  });
});
