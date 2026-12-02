import { describe, expect, it } from 'vitest';
import { chooseSeamRows } from './flatPartSplit';

describe('chooseSeamRows', () => {
  it('spaces the tongues evenly along a solid seam', () => {
    expect(chooseSeamRows({ lo: 0, hi: 90 }, 3, () => true)).toEqual([15, 45, 75]);
  });

  it('gives a short seam one tongue at its middle', () => {
    expect(chooseSeamRows({ lo: 10, hi: 30 }, 3, () => true)).toEqual([20]);
  });

  it('moves a tongue off a hole to the nearest solid spot of its share', () => {
    const rows = chooseSeamRows({ lo: 0, hi: 90 }, 3, (y) => y < 40 || y > 48);
    expect(rows).toEqual([15, 49, 75]);
  });

  it('drops a tongue whose share of the seam has no solid plate', () => {
    expect(chooseSeamRows({ lo: 0, hi: 90 }, 3, (y) => y < 30 || y > 60)).toEqual([15, 75]);
  });

  it('gives no tongue to a seam shorter than one tongue', () => {
    expect(chooseSeamRows({ lo: 0, hi: 5 }, 3, () => true)).toEqual([]);
  });
});
