import { describe, expect, it } from 'vitest';
import { isFirstPlateBuild } from './isFirstPlateBuild';

describe('isFirstPlateBuild', () => {
  const building = { hasPlateMesh: false, isGenerating: true, hasError: false };

  it('is true while a plate builds with nothing to show', () => {
    expect(isFirstPlateBuild(building)).toBe(true);
  });

  it.each([
    ['a plate is on screen', { hasPlateMesh: true }],
    ['nothing is being built', { isGenerating: false }],
    ['the build or the engine failed', { hasError: true }],
  ])('is false when %s', (_when, change) => {
    expect(isFirstPlateBuild({ ...building, ...change })).toBe(false);
  });
});
