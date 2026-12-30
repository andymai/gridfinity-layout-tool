import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { atLeastMinHeight, resizeLimitBreached } from './resizeLimits';

const plain = DEFAULT_BIN_PARAMS;
const patterned = {
  ...DEFAULT_BIN_PARAMS,
  wallPattern: { ...DEFAULT_BIN_PARAMS.wallPattern, enabled: true },
};

describe('atLeastMinHeight', () => {
  const low = { width: 3, depth: 2, height: 1.5 };
  const spacer = { ...plain, base: { ...plain.base, spacer: true } };

  it('raises a height below the minimum of the design, and keeps any other', () => {
    expect(atLeastMinHeight(plain, low)).toEqual({ ...low, height: 2 });
    expect(atLeastMinHeight(plain, { ...low, height: 2.5 })).toEqual({ ...low, height: 2.5 });
    expect(atLeastMinHeight(spacer, low)).toEqual(low);
  });
});

describe('resizeLimitBreached', () => {
  it.each([
    [50, 20],
    [32, 32],
    [1, 50],
  ])('lets a plain design take %s × %s', (width, depth) => {
    expect(resizeLimitBreached(plain, { width, depth })).toBeNull();
  });

  it.each([
    [33, 32],
    [50, 20.5],
    [51, 1],
  ])('refuses %s × %s as past the size limit', (width, depth) => {
    expect(resizeLimitBreached(plain, { width, depth })).toBe('size');
  });

  it('holds a patterned design to 16 on each axis', () => {
    expect(resizeLimitBreached(patterned, { width: 16, depth: 16 })).toBeNull();
    expect(resizeLimitBreached(patterned, { width: 17, depth: 2 })).toBe('pattern');
  });
});
