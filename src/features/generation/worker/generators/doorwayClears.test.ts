import { describe, expect, it } from 'vitest';
import { planDoorwayClears } from './doorwayClears';
import type { CompartmentFilletPlan, FilletVertex } from './interiorFilletPlan';
import type { WallCutoutReach } from './wallCutoutBuilder';

const PEN = 0.48;

const corner = (x: number, y: number, convex = true): FilletVertex => ({
  x,
  y,
  convex,
  bodyRadius: 0,
});

/** A compartment from `y0` to `y1` whose left wall is x = 0, rounded 3mm at each corner. */
function compartment(y0: number, y1: number, top?: FilletVertex[]): CompartmentFilletPlan {
  const loop = top ?? [corner(0, y0), corner(20, y0), corner(20, y1), corner(0, y1)];
  return {
    id: 0,
    zFloor: 1,
    zTop: 40,
    radius: 2.9,
    cornerRadius: 3,
    floor: loop,
    top: loop,
    holes: [],
  };
}

/** A left-wall cutter spanning `yMin` to `yMax`, through the wall and 4mm in. */
const leftCutter = (yMin: number, yMax: number, zMin = 20): WallCutoutReach => ({
  xMin: -5,
  xMax: 4,
  yMin,
  yMax,
  zMin,
});

describe('planDoorwayClears', () => {
  it('grows a cutter that ends inside a corner rounding to take it whole', () => {
    const [clear, ...rest] = planDoorwayClears(
      [compartment(0, 10)],
      [leftCutter(1.5, 8.5, 18)],
      PEN
    );
    expect(rest).toEqual([]);
    // Each rounding runs 3mm along each side, and its skin reaches PEN into
    // the wall and the divider; the clear stands 0.05mm past both.
    expect(clear.yMin).toBeCloseTo(-0.53, 6);
    expect(clear.yMax).toBeCloseTo(10.53, 6);
    expect([clear.xMin, clear.xMax, clear.zMin]).toEqual([-5, 4, 18]);
  });

  it('plans nothing for a cutter that takes each rounding whole, or misses them', () => {
    const plans = [compartment(0, 10)];
    expect(planDoorwayClears(plans, [leftCutter(-1, 11)], PEN)).toEqual([]);
    expect(planDoorwayClears(plans, [leftCutter(4, 6)], PEN)).toEqual([]);
    expect(planDoorwayClears(plans, [], PEN)).toEqual([]);
  });

  it('plans nothing for a cutter that ends in a divider, between the two skins', () => {
    const plans = [compartment(0, 10), compartment(11.2, 21.2)];
    expect(planDoorwayClears(plans, [leftCutter(-1, 10.6)], PEN)).toEqual([]);
  });

  it('grows across a divider into each rounding it reaches', () => {
    const plans = [compartment(0, 10), compartment(11.2, 21.2)];
    const [clear] = planDoorwayClears(plans, [leftCutter(-1, 12)], PEN);
    expect(clear.yMin).toBe(-1);
    expect(clear.yMax).toBeCloseTo(14.25, 6);
  });

  it('keeps one clear for each cutter, at its own bottom', () => {
    const clears = planDoorwayClears(
      [compartment(0, 10)],
      [leftCutter(-1, 1.5, 25), leftCutter(8.5, 11, 15)],
      PEN
    );
    expect(clears.map((c) => c.zMin)).toEqual([25, 15]);
  });

  it('never grows to a reflex corner, which keeps the body radius', () => {
    const notched = compartment(0, 10, [
      corner(0, 0, false),
      corner(20, 0),
      corner(20, 10),
      corner(0, 10),
    ]);
    expect(planDoorwayClears([notched], [leftCutter(-1, 1.5)], PEN)).toEqual([]);
  });
});
