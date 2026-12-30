import { describe, expect, it } from 'vitest';
import type { WallPatternType } from '@/shared/types/bin';
import { stampPatternOpenArea, stampPatternOpening } from './wallPatternMetrics';

const STAMPS: readonly WallPatternType[] = ['honeycomb', 'round', 'diamond', 'triangle', 'slots'];

describe('stampPatternOpening', () => {
  it.each(STAMPS)('gives the area and the edges of the %s holes', (pattern) => {
    const one = stampPatternOpening(pattern, 3, 0.5, 80, 40);
    expect(one.areaMm2).toBe(stampPatternOpenArea(pattern, 3, 0.5, 80, 40));
    expect(one.areaMm2).toBeGreaterThan(0);
    // No shape holds more area inside its edge than a circle does.
    expect(one.edgeMm ** 2).toBeGreaterThanOrEqual(4 * Math.PI * one.areaMm2 * 0.999);
  });

  it('gives more edge for the same area as the holes get finer', () => {
    const [fine, bold] = [0, 1].map((scale) => stampPatternOpening('honeycomb', 3, scale, 80, 40));
    expect(fine.edgeMm / fine.areaMm2).toBeGreaterThan(bold.edgeMm / bold.areaMm2);
  });

  it('is empty where no hole fits', () => {
    expect(stampPatternOpening('honeycomb', 3, 1, 1, 1)).toEqual({ areaMm2: 0, edgeMm: 0 });
    expect(stampPatternOpening('honeycomb', 3, 1, 0, 40)).toEqual({ areaMm2: 0, edgeMm: 0 });
  });
});
