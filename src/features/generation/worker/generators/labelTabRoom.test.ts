// @vitest-environment node
import { describe, it, expect, beforeAll } from 'vitest';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { loadTestFonts } from '@/test/loadTestFonts';
import { DEFAULT_TEXT_STYLE_DEFAULTS } from '@/shared/types/bin';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { deriveDimensions } from './pipeline/context';
import { deeperTabDepthsMm, fitsAtMm, textRoomMm, tooShortForLine } from './labelTabRoom';
import type { TextHostOptions } from './textBuilder';

beforeAll(async () => {
  await initBrepjs();
  await loadTestFonts();
}, 30_000);

const host = (over: Partial<TextHostOptions> = {}): TextHostOptions => ({
  text: 'M4 SCREWS',
  style: DEFAULT_TEXT_STYLE_DEFAULTS,
  availW: 40,
  availD: 8,
  ...over,
});

describe('textRoomMm', () => {
  it('finds the size at which the caption stops fitting', () => {
    const room = textRoomMm(host());
    expect(fitsAtMm(host(), room)).toBe(true);
    expect(fitsAtMm(host(), room + 0.05)).toBe(false);
  });

  it('ignores the sizes the style asks for, which the host does not care about', () => {
    const fixed = { ...DEFAULT_TEXT_STYLE_DEFAULTS, sizeMode: 'fixed' as const, fixedSize: 2 };
    expect(textRoomMm(host({ style: fixed }))).toBeCloseTo(textRoomMm(host()), 1);
  });

  it('is zero for a host that holds nothing', () => {
    expect(textRoomMm(host({ availD: 0.2 }))).toBe(0);
  });
});

describe('tooShortForLine', () => {
  const floor9 = { ...DEFAULT_TEXT_STYLE_DEFAULTS, minFontSize: 9 };

  it('is set when no line fits at the smallest size, however short the caption', () => {
    expect(tooShortForLine(host({ text: 'A', style: floor9 }))).toBe(true);
  });

  it('is clear when only the width refuses the caption', () => {
    expect(tooShortForLine(host({ text: 'A VERY LONG CAPTION', availW: 5, availD: 30 }))).toBe(
      false
    );
  });
});

describe('deeperTabDepthsMm', () => {
  it('names no depth for a compartment that has no tab', () => {
    const params = {
      ...DEFAULT_BIN_PARAMS,
      width: 2,
      depth: 2,
      label: { ...DEFAULT_BIN_PARAMS.label, enabled: true, depth: 8 },
    };
    const dim = deriveDimensions(params, false);
    const depths = deeperTabDepthsMm(
      params,
      {
        innerW: dim.innerW,
        innerD: dim.innerD,
        wallHeight: dim.interiorHeight,
        wallThickness: params.wallThickness,
      },
      [99],
      () => true
    );
    expect(depths.size).toBe(0);
  });
});
