import { describe, expect, it } from 'vitest';
import { formatMeasuredSizes, measuredSizes } from './measuredSizes';
import type { MeasuredSizes } from './measuredSizes';

const solid: MeasuredSizes = {
  outer: { width: 125.5, depth: 41.5, cornerRadius: null },
  cavity: null,
  tops: { floor: null, dividers: null, tabs: null, wall: 26, lip: null },
  lid: null,
};

describe('formatMeasuredSizes', () => {
  it('names only the parts that the bin has', () => {
    const text = formatMeasuredSizes(solid).join('\n');
    expect(text).toContain('Outside of the body: 125.5 x 41.5, a shaped footprint');
    expect(text).toContain('Inside: no single cavity to measure');
    expect(text).toContain('above the underside of the printed body: walls 26.');
    expect(text).not.toContain('Lid:');
  });

  it('refuses a size that no bin has', () => {
    expect(measuredSizes.safeParse(solid).success).toBe(true);
    expect(measuredSizes.safeParse({ ...solid, tops: { ...solid.tops, wall: -1 } }).success).toBe(
      false
    );
    expect(measuredSizes.safeParse({ ...solid, extra: 1 }).success).toBe(false);
  });
});
