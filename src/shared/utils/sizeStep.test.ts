import { describe, expect, it } from 'vitest';
import { sizeStepMinFontSize } from './sizeStep';

describe('sizeStepMinFontSize', () => {
  it('follows the growth up to the tightest room, to a tenth of a millimetre below it', () => {
    expect(sizeStepMinFontSize({ fixedSize: 6, minFontSize: 3 }, 9, 12)).toBe(9);
    expect(sizeStepMinFontSize({ fixedSize: 6, minFontSize: 3 }, 9, 4.86)).toBe(4.8);
  });

  it('keeps the smallest size with no room to read, or one that holds the captions', () => {
    expect(sizeStepMinFontSize({ fixedSize: 6, minFontSize: 5 }, 9, undefined)).toBe(5);
    expect(sizeStepMinFontSize({ fixedSize: 6, minFontSize: 5 }, 9, 4)).toBe(5);
  });

  it('lowers a smallest size over the fixed size to the tightest room, where the caption printed', () => {
    expect(sizeStepMinFontSize({ fixedSize: 3, minFontSize: 5 }, 7.5, 4)).toBe(4);
    expect(sizeStepMinFontSize({ fixedSize: 3, minFontSize: 5 }, 7.5, 6)).toBe(6);
  });
});
