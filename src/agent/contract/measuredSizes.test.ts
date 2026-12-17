import { describe, expect, it } from 'vitest';
import { formatMeasuredSizes, measuredSizes } from './measuredSizes';
import type { MeasuredSizes } from './measuredSizes';

const solid: MeasuredSizes = {
  outer: { width: 125.5, depth: 41.5, cornerRadius: null, lean: null },
  cavity: null,
  tops: {
    floor: null,
    raisedFloors: null,
    dividers: null,
    tabs: null,
    tabRims: null,
    wall: 26,
    lip: null,
  },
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

  it('names raised floors, tab rims, a lean and the corners that a fillet or a shape sets', () => {
    const text = formatMeasuredSizes({
      outer: { width: 99.75, depth: 83.5, cornerRadius: 3.75, lean: 16.25 },
      cavity: { width: 81.1, depth: 81.1, height: 18.4, cornerRadius: null },
      tops: {
        floor: 7,
        raisedFloors: { lowest: 9, highest: 12 },
        dividers: null,
        tabs: 20.3,
        tabRims: 21.3,
        wall: 25.4,
        lip: 29.1,
      },
      lid: { width: 83.5, depth: 41.5, cornerRadius: null, plateThickness: 1.6, aboveLip: 2 },
    }).join('\n');
    expect(text).toContain('its top stands 16.25 past its footprint, and the size counts that');
    expect(text).toContain('the interior fillet rounds the upright corners');
    expect(text).toContain('the whole cavity before dividers split it');
    expect(text).not.toContain('narrowest');
    expect(text).toContain(
      'An overhang counts in the width and depth, and a tapered wall counts where it meets the floor.'
    );
    expect(text).toContain(
      'When every compartment is raised, the height starts at the lowest raised floor.'
    );
    expect(text).toContain('base floor 7, raised compartment floors 9 to 12');
    expect(text).toContain('label tab shelves 20.3, the retaining rims on the tabs 21.3');
    expect(text).toContain('Lid: 83.5 x 41.5 outside, a shaped outline');
  });

  it('refuses a size that no bin has', () => {
    expect(measuredSizes.safeParse(solid).success).toBe(true);
    expect(measuredSizes.safeParse({ ...solid, tops: { ...solid.tops, wall: -1 } }).success).toBe(
      false
    );
    expect(measuredSizes.safeParse({ ...solid, extra: 1 }).success).toBe(false);
  });
});
