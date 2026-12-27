import { describe, it, expect, afterEach } from 'vitest';
import { clearGeometryCache, getCachedGeometry } from './geometryCache';

afterEach(() => {
  clearGeometryCache();
});

describe('getCachedGeometry', () => {
  it('shares one geometry between alike bins, and builds another for a slanted one', () => {
    const shear = { x: 0, y: 0.5, pivot: 0.1 };
    const upright = getCachedGeometry(2, 1, 1, '#808080');
    expect(getCachedGeometry(2, 1, 1, '#808080')).toBe(upright);
    const slanted = getCachedGeometry(2, 1, 1, '#808080', undefined, shear);
    expect(slanted).not.toBe(upright);
    expect(getCachedGeometry(2, 1, 1, '#808080', undefined, { ...shear })).toBe(slanted);
  });

  it('builds another for a bin with an overhang, shared between bins that extend alike', () => {
    const straight = { left: 0.1, right: 0, front: 0, back: 0 };
    const overhang = {
      bodyZ: 0,
      reaches: [
        { z: 0, ...straight },
        { z: 1, ...straight },
      ],
    };
    const cached = (more?: typeof overhang) =>
      getCachedGeometry(2, 1, 1, '#808080', undefined, undefined, more);
    const extended = cached(overhang);
    expect(extended).not.toBe(cached());
    expect(cached(structuredClone(overhang))).toBe(extended);
    expect(cached({ ...overhang, bodyZ: 0.1 })).not.toBe(extended);
    const wider = overhang.reaches.map((reach) => ({ ...reach, right: 0.1 }));
    expect(cached({ ...overhang, reaches: wider })).not.toBe(extended);
  });
});
