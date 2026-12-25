import { describe, expect, it } from 'vitest';
import { isMagnetHolePath, loneClearance } from './magnetClearance';

const plate = { magnetDiameter: 6.5, mountMagnets: { diameter: 6.2, clearance: 0.2 } };

describe('loneClearance', () => {
  it('refuses a clearance without its hole, and names the hole to set', () => {
    const lone = loneClearance([{ path: 'magnetClearance', value: 0.3 }], plate);
    expect(lone?.path).toBe('magnetClearance');
    expect(lone?.reason).toContain('magnetDiameter in the same change: 6.3 for the 6 mm magnet');
    expect(
      loneClearance([{ path: 'mountMagnets.clearance', value: 0.4 }], plate)?.reason
    ).toContain('6.4');
  });

  it('passes a clearance with its hole, one that is already so, and one that goes away', () => {
    const hole = { path: 'magnetDiameter', value: 6.3 };
    expect(loneClearance([{ path: 'magnetClearance', value: 0.3 }, hole], plate)).toBeNull();
    expect(loneClearance([{ path: 'magnetClearance', value: 0.5 }], plate)).toBeNull();
    expect(loneClearance([{ path: 'magnetClearance', value: null }], plate)).toBeNull();
    const twice = [0.3, 0.5].map((value) => ({ path: 'magnetClearance', value }));
    expect(loneClearance(twice, plate)).toBeNull();
    const whole = { path: 'mountMagnets', value: { diameter: 6 } };
    expect(loneClearance([whole, { path: 'mountMagnets.clearance', value: 0 }], plate)).toBeNull();
  });
});

describe('isMagnetHolePath', () => {
  it('knows the holes of bins, lids and baseplates', () => {
    expect(isMagnetHolePath('lid.retentionMagnet.diameter')).toBe(true);
    expect(isMagnetHolePath('screwHoles.diameter')).toBe(false);
  });
});
