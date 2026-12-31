import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '@/features/bin-designer/types';
import { idleSettings } from './idleSettings';
import { paramsWithStyle } from './paramWrite';

const PARTS_BIN: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  depth: 4,
  height: 6,
  wallThickness: 2,
  lowFront: { side: 'front', heightMm: 14, angleDeg: 45, label: { plates: 'wide' } },
  floorTexture: { pattern: 'diamond' },
  wallTexture: { pattern: 'diamond' },
};
const WITH_LID: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  lid: {
    ...DEFAULT_BIN_PARAMS.lid,
    enabled: true,
    topThicknessMm: 2,
    texture: { pattern: 'ribs' },
  },
};

describe('idleSettings', () => {
  it('is empty for a bin that prints all of its settings, and for a plain bin', () => {
    expect(idleSettings(PARTS_BIN)).toEqual([]);
    expect(idleSettings(WITH_LID)).toEqual([]);
    expect(idleSettings(DEFAULT_BIN_PARAMS)).toEqual([]);
  });

  it('names the low front and the floor texture of a solid bin', () => {
    expect(idleSettings(paramsWithStyle(PARTS_BIN, 'solid'))).toEqual(['lowFront', 'floorTexture']);
  });

  it('names the label of a bin that is too low for its plates', () => {
    const low = { ...PARTS_BIN, height: 2, wallTexture: undefined };
    expect(idleSettings(low)).toEqual(['lowFront.label']);
  });

  it('names a wall texture that the wall pattern leaves no room for, and one with no wall', () => {
    const wallPattern = { ...PARTS_BIN.wallPattern, enabled: true };
    expect(idleSettings({ ...PARTS_BIN, wallPattern })).toEqual(['wallTexture']);
    const sides = { left: false, right: false, front: false, back: false };
    expect(idleSettings({ ...PARTS_BIN, wallTexture: { pattern: 'ribs', sides } })).toEqual([
      'wallTexture',
    ]);
  });

  it('names the texture of a lid with a stacking grid on top', () => {
    const lid = { ...WITH_LID.lid, stackableTop: true, stackLipOnly: false };
    expect(idleSettings({ ...WITH_LID, lid })).toEqual(['lid.texture']);
    expect(idleSettings({ ...WITH_LID, lid: { ...lid, enabled: false } })).toEqual([]);
  });
});
