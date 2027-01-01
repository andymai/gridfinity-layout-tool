import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { buildFullMask } from './cellMask';
import { lidMagnetIssue, lidMagnetPadDropMm, lidRimBlocker } from './lidMagnetPads';

function magneticBin(depth: number, overrides: Partial<BinParams> = {}): BinParams {
  const { lid } = DEFAULT_BIN_PARAMS;
  return {
    ...DEFAULT_BIN_PARAMS,
    width: 2,
    depth: 2,
    height: 8,
    heightUnitMm: 5,
    lid: {
      ...lid,
      enabled: true,
      attachment: 'magnetic',
      retentionMagnet: { ...lid.retentionMagnet, depth },
    },
    ...overrides,
  };
}

describe('lidRimBlocker', () => {
  it('names what keeps every lid off the rim', () => {
    expect(lidRimBlocker(magneticBin(2))).toBeNull();
    expect(lidRimBlocker(magneticBin(2, { slant: { angleDeg: 45, side: 'back' } }))?.id).toBe(
      'slanted'
    );
    expect(lidRimBlocker(magneticBin(2, { wallThickness: 50 }))?.id).toBe('thickWalls');
  });
});

describe('lidMagnetIssue', () => {
  it.each([
    [10, null],
    [5.5, 'warning'],
    [5, 'blocker'],
  ] as const)('gives a 5 mm magnet in a %s mm interior the severity %s', (interior, severity) => {
    expect(lidMagnetIssue(magneticBin(5), interior)?.severity ?? null).toBe(severity);
  });

  it('blocks a bin whose corner pads would merge', () => {
    expect(lidMagnetIssue(magneticBin(2, { width: 0.5 }), 30)?.id).toBe('magnetBinTooSmall');
  });
});

describe('lidMagnetPadDropMm', () => {
  it('grows with the magnet and shrinks with the extra wall', () => {
    expect(lidMagnetPadDropMm(magneticBin(5))).toBeCloseTo(1.507, 3);
    expect(lidMagnetPadDropMm(magneticBin(6))).toBeCloseTo(2.507, 3);
    expect(lidMagnetPadDropMm(magneticBin(5, { extraWallHeightMm: 1 }))).toBeCloseTo(0.507, 3);
  });

  it('is zero without a lip, on a tile, and on a custom shape', () => {
    const { base } = DEFAULT_BIN_PARAMS;
    const full = buildFullMask(2, 2);
    const cellMask = { ...full, cells: full.cells.with(-1, 0) };
    expect(lidMagnetPadDropMm(magneticBin(5, { base: { ...base, stackingLip: false } }))).toBe(0);
    expect(lidMagnetPadDropMm(magneticBin(5, { base: { ...base, tile: true } }))).toBe(0);
    expect(lidMagnetPadDropMm(magneticBin(5, { cellMask }))).toBe(0);
  });
});
