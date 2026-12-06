import { describe, expect, it } from 'vitest';
import { outlineKey } from './outlineKey';

describe('outlineKey', () => {
  it('gives one outline the same key each time, and each outline its own', () => {
    const a = [{ x: 0, y: 0 }];
    const sameValues = [{ x: 0, y: 0 }];
    expect(outlineKey(a)).toBe(outlineKey(a));
    expect(outlineKey(sameValues)).not.toBe(outlineKey(a));
  });
});
