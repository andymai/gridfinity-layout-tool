import { describe, expect, it } from 'vitest';
import { sizeStepFits, sizeStepSizes } from './sizeStep';

describe('sizeStepSizes', () => {
  it('grows the smallest size with the type, up to a tenth of a millimetre under the tightest room', () => {
    expect(sizeStepSizes({ minFontSize: 3 }, 9, 12)).toEqual({ fixedSize: 9, minFontSize: 9 });
    expect(sizeStepSizes({ minFontSize: 3 }, 9, 4.86)).toEqual({ fixedSize: 9, minFontSize: 4.8 });
  });

  it('never lowers the smallest size', () => {
    expect(sizeStepSizes({ minFontSize: 5 }, 9, undefined)).toEqual({
      fixedSize: 9,
      minFontSize: 5,
    });
    expect(sizeStepSizes({ minFontSize: 5 }, 9, 5.04)).toEqual({ fixedSize: 9, minFontSize: 5 });
  });
});

describe('sizeStepFits', () => {
  it('fits while every caption room holds the smallest size', () => {
    expect(sizeStepFits(5, undefined)).toBe(true);
    expect(sizeStepFits(5, 5)).toBe(true);
    expect(sizeStepFits(4.8, 4.86)).toBe(true);
  });

  it('does not fit while a caption prints in a room under the smallest size', () => {
    expect(sizeStepFits(5, 4)).toBe(false);
  });
});
