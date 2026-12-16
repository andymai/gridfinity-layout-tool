/** Where a tapered overhang's walls stand at each height, and what that takes off a bin. */

import { taperBandLevels, taperInsetAt, type ResolvedTaper } from '@/shared/utils/overhang';

export interface WallInsets {
  readonly left: number;
  readonly right: number;
  readonly front: number;
  readonly back: number;
}

const UPRIGHT: WallInsets = { left: 0, right: 0, front: 0, back: 0 };
const HEIGHT_STEPS = 16;

export interface TaperedWalls {
  /** At a height above the body bottom. */
  readonly insetsAt: (z: number) => WallInsets;
  /** Integrates a section's area (mm²) from `z0` to `z1` (mm³). */
  readonly overHeight: (z0: number, z1: number, section: (z: number) => number) => number;
  /**
   * What the taper takes off a `w` by `d` column between two heights. Each
   * height is narrowed on both axes before the two are multiplied: two adjacent
   * tapered walls share their corner rather than each taking it.
   */
  readonly relief: (w: number, d: number, z0: number, z1: number) => number;
}

/** The walls run straight between the heights at which the worker lofts a section. */
export function taperedWalls(
  taper: ResolvedTaper | null,
  wallHeight: number,
  wallThickness: number
): TaperedWalls {
  const levels = taper ? taperBandLevels(taper, wallHeight, wallThickness) : [];

  const insetsAt = (z: number): WallInsets => {
    const above = levels.findIndex((level) => level >= z);
    if (!taper || above < 0) return UPRIGHT;
    const high = levels[above];
    const low = levels[Math.max(0, above - 1)];
    const t = high > low ? (z - low) / (high - low) : 1;
    const inset = (side: number): number =>
      taperInsetAt(taper, side, low, wallHeight) * (1 - t) +
      taperInsetAt(taper, side, high, wallHeight) * t;
    return {
      left: inset(taper.left),
      right: inset(taper.right),
      front: inset(taper.front),
      back: inset(taper.back),
    };
  };

  const overHeight: TaperedWalls['overHeight'] = (z0, z1, section) => {
    if (z1 <= z0) return 0;
    const stops = [z0, ...levels.filter((level) => level > z0 && level < z1), z1];
    const steps = Math.ceil(HEIGHT_STEPS / (stops.length - 1));
    let volume = 0;
    for (let i = 1; i < stops.length; i++) {
      const dz = (stops[i] - stops[i - 1]) / steps;
      for (let step = 0; step < steps; step++) {
        const from = stops[i - 1] + step * dz;
        volume += (dz / 6) * (section(from) + 4 * section(from + dz / 2) + section(from + dz));
      }
    }
    return volume;
  };

  return {
    insetsAt,
    overHeight,
    relief: (w, d, z0, z1) => {
      if (!taper) return 0;
      return overHeight(z0, z1, (z) => {
        const { left, right, front, back } = insetsAt(z);
        return w * d - Math.max(0, w - left - right) * Math.max(0, d - front - back);
      });
    },
  };
}
