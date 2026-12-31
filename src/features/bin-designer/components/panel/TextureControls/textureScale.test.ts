import { describe, expect, it } from 'vitest';
import { textureScale } from './textureScale';

describe('textureScale', () => {
  it('keeps the size inside its range, and ignores a size that is no number', () => {
    expect(textureScale(50)).toBe(0.5);
    expect(textureScale(140)).toBe(1);
    expect(textureScale(-5)).toBe(0);
    expect(textureScale(Number.NaN)).toBeNull();
  });
});
