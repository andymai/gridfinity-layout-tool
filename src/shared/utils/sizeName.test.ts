import { describe, expect, it } from 'vitest';
import { nameAfterResize, sizeName } from './sizeName';

describe('sizeName', () => {
  it('writes whole sizes plain and half sizes with one decimal', () => {
    expect(sizeName({ width: 2, depth: 3, height: 4 })).toBe('2×3×4 Bin');
    expect(sizeName({ width: 2.5, depth: 3, height: 4 })).toBe('2.5×3×4 Bin');
  });
});

describe('nameAfterResize', () => {
  const from = { width: 2, depth: 2, height: 3 };
  const to = { width: 3.5, depth: 1, height: 6 };

  it('moves a name that states the old size to the new one', () => {
    expect(nameAfterResize('2×2×3 Bin', from, to)).toBe('3.5×1×6 Bin');
  });

  it.each(['Screws', '2×2×3 Bin screws', 'Copy of 2×2×3 Bin', '4×4×3 Bin', 'Untitled Bin'])(
    'keeps %s',
    (name) => {
      expect(nameAfterResize(name, from, to)).toBe(name);
    }
  );
});
