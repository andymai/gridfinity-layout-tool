import { describe, expect, it } from 'vitest';
import {
  axisFits,
  drawerHeightDisplayMm,
  fitAxisUnits,
  fitsDrawer,
  halfUnitUpgrade,
  measuredHeightUnits,
  tightestFit,
} from './drawerFit';

describe('fitAxisUnits', () => {
  it('floors to the largest whole-unit grid that fits', () => {
    expect(fitAxisUnits(450, 42, false)).toEqual({ units: 10, slackMm: 30 });
  });

  it('never rounds up past the measured size', () => {
    expect(fitAxisUnits(419.9, 42, false).units).toBe(9);
  });

  it('is exact at whole-unit boundaries', () => {
    expect(fitAxisUnits(420, 42, false)).toEqual({ units: 10, slackMm: 0 });
  });

  it('fits half units when allowed', () => {
    expect(fitAxisUnits(450, 42, true)).toEqual({ units: 10.5, slackMm: 9 });
  });

  it('keeps whole units when half units are not allowed', () => {
    expect(fitAxisUnits(450, 42, false).units).toBe(10);
  });

  it('clamps tiny measurements to 1 whole unit and reports negative slack', () => {
    const fit = fitAxisUnits(10, 42, false);
    expect(fit.units).toBe(1);
    expect(fit.slackMm).toBe(10 - 42);
  });

  it('clamps tiny measurements to half a unit when half units are allowed', () => {
    expect(fitAxisUnits(10, 42, true).units).toBe(0.5);
  });

  it('clamps to GRID_MAX for oversized measurements', () => {
    expect(fitAxisUnits(4999, 42, false).units).toBe(50);
  });

  it('honors a custom grid pitch', () => {
    expect(fitAxisUnits(100, 25, false)).toEqual({ units: 4, slackMm: 0 });
  });
});

describe('halfUnitUpgrade', () => {
  it('offers the tighter half-unit fit when the remainder covers a half cell', () => {
    expect(halfUnitUpgrade(450, 42, 10)).toEqual({ units: 10.5, slackMm: 9 });
  });

  it('returns null when the whole-unit fit is already as tight as half units get', () => {
    expect(halfUnitUpgrade(430, 42, 10)).toBeNull();
  });

  it('returns null exactly at a whole-unit boundary', () => {
    expect(halfUnitUpgrade(420, 42, 10)).toBeNull();
  });

  it('offers the upgrade exactly at the half-cell threshold', () => {
    expect(halfUnitUpgrade(441, 42, 10)).toEqual({ units: 10.5, slackMm: 0 });
  });

  // Under one pitch the whole-unit fit is clamped UP to 1 and overflows, so the
  // half-unit fit is smaller yet strictly better — the size comparison alone
  // rejected it and handed back a grid wider than the drawer.
  it('offers a SMALLER half-unit fit when the whole unit overflows the drawer', () => {
    expect(halfUnitUpgrade(21, 42, 1)).toEqual({ units: 0.5, slackMm: 0 });
  });

  it('stays null when neither fit fits', () => {
    expect(halfUnitUpgrade(10, 42, 1)).toBeNull();
  });
});

describe('tightestFit', () => {
  it('takes a half unit on each axis where it fits tighter, and keeps the whole-unit fit', () => {
    expect(tightestFit({ width: 400, depth: 300 }, 42, 42, false)).toEqual({
      width: { units: 9.5, slackMm: 1 },
      depth: { units: 7, slackMm: 6 },
      plainWidth: { units: 9, slackMm: 22 },
      plainDepth: { units: 7, slackMm: 6 },
      isHalf: true,
    });
  });

  it('fits half units under one pitch, where the whole unit overflows', () => {
    const fit = tightestFit({ width: 21, depth: 50 }, 42, 42, false);
    expect([fit.width, fit.depth]).toEqual([
      { units: 0.5, slackMm: 0 },
      { units: 1, slackMm: 8 },
    ]);
    expect(fit.plainWidth).toEqual({ units: 1, slackMm: -21 });
    expect(fit.isHalf).toBe(true);
  });

  it('offers no upgrade while half-grid mode is on', () => {
    const fit = tightestFit({ width: 400, depth: 300 }, 42, 42, true);
    expect(fit.width).toEqual({ units: 9.5, slackMm: 1 });
    expect(fit.isHalf).toBe(false);
  });
});

describe('axisFits', () => {
  it('holds while the grid stays inside the drawer', () => {
    expect(axisFits({ units: 0.5, slackMm: 0 })).toBe(true);
    expect(axisFits({ units: 0.5, slackMm: -1 })).toBe(false);
  });
});

describe('fitsDrawer', () => {
  it.each([
    [21, 300, false, true],
    [20.9, 300, false, false],
    [300, 20, false, false],
    [20, 20, true, false],
    [21, 21, true, true],
  ])('gives a %s x %s mm drawer (half-grid %s) a grid: %s', (w, d, half, fits) => {
    expect(fitsDrawer(tightestFit({ width: w, depth: d }, 42, 42, half))).toBe(fits);
  });
});

describe('measuredHeightUnits', () => {
  it('floors to the 0.01-unit step so the grid never exceeds the drawer', () => {
    expect(measuredHeightUnits(88, 7)).toBe(12.57);
    expect(measuredHeightUnits(84, 7)).toBe(12);
  });
});

describe('drawerHeightDisplayMm', () => {
  it('shows the measured height while the grid height is the one recorded from it', () => {
    expect(drawerHeightDisplayMm(12.57, 7, 88)).toBe(88);
  });

  it('shows the grid height once it has been stepped away from the measurement', () => {
    expect(drawerHeightDisplayMm(13, 7, 88)).toBe(91);
  });

  it('shows the grid height when no height was measured', () => {
    expect(drawerHeightDisplayMm(12.57, 7, undefined)).toBeCloseTo(87.99, 5);
  });
});
