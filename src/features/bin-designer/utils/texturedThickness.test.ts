import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '@/features/bin-designer/types';
import { withTexturedThickness } from './texturedThickness';

const BIN: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  wallThickness: 1.2,
  lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, topThicknessMm: 0.8 },
};
const WALL: BinParams = { ...BIN, wallTexture: { pattern: 'ribs' } };
const LID: BinParams = { ...BIN, lid: { ...BIN.lid, texture: { pattern: 'ribs' } } };

describe('withTexturedThickness', () => {
  it('makes a thin wall 2 mm thick with its texture, and leaves the lid', () => {
    expect(withTexturedThickness(BIN, WALL)).toEqual({ ...WALL, wallThickness: 2 });
  });

  it('makes a thin lid top 2 mm thick with its texture, and leaves the wall', () => {
    const { lid, wallThickness } = withTexturedThickness(BIN, LID);
    expect(lid).toEqual({ ...LID.lid, topThicknessMm: 2 });
    expect(wallThickness).toBe(1.2);
  });

  it('keeps a part that is thick enough', () => {
    const wall = { ...WALL, wallThickness: 3 };
    expect(withTexturedThickness(BIN, wall)).toBe(wall);
    const lid = { ...LID, lid: { ...LID.lid, topThicknessMm: 3 } };
    expect(withTexturedThickness(BIN, lid)).toBe(lid);
  });

  it('keeps a thickness that the change names', () => {
    expect(withTexturedThickness(BIN, WALL, ['wallTexture', 'wallThickness'])).toBe(WALL);
    expect(withTexturedThickness(BIN, LID, ['lid.texture', 'lid.topThicknessMm'])).toBe(LID);
    expect(withTexturedThickness(BIN, LID, ['lid'])).toBe(LID);
  });

  it('keeps the thickness of a part that had its texture before', () => {
    expect(withTexturedThickness(WALL, { ...WALL, height: 6 })).toEqual({ ...WALL, height: 6 });
    expect(withTexturedThickness(LID, { ...LID, height: 6 })).toEqual({ ...LID, height: 6 });
  });
});
