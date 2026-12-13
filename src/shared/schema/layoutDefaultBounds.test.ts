import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@/core/store/settings.types';
import { clampLayoutDefault, LAYOUT_DEFAULT_BOUNDS } from './layoutDefaultBounds';
import type { LayoutDefaultSetting } from './layoutDefaultBounds';

const KEYS = Object.keys(LAYOUT_DEFAULT_BOUNDS) as LayoutDefaultSetting[];

describe('LAYOUT_DEFAULT_BOUNDS', () => {
  it('holds the bounds of each new-layout default', () => {
    expect(LAYOUT_DEFAULT_BOUNDS).toEqual({
      defaultDrawerWidth: { min: 0.5, max: 50, step: 0.5 },
      defaultDrawerDepth: { min: 0.5, max: 50, step: 0.5 },
      defaultDrawerHeight: { min: 1, max: 50, step: 1 },
      defaultLayerHeight: { min: 2, max: 50, step: 1 },
      defaultGridUnitMm: { min: 20, max: 60, step: 0.1 },
      defaultPrintBedSize: { min: 42, max: 3000, step: 1 },
      defaultPrintBedDepth: { min: 42, max: 3000, step: 1 },
    });
  });

  it.each(KEYS.filter((key) => key !== 'defaultPrintBedDepth'))(
    'holds the default value of %s',
    (key) => {
      const value = DEFAULT_SETTINGS[key];
      const { min, max } = LAYOUT_DEFAULT_BOUNDS[key];
      expect(value).toBeGreaterThanOrEqual(min);
      expect(value).toBeLessThanOrEqual(max);
    }
  );
});

describe('clampLayoutDefault', () => {
  it.each(KEYS)('clamps %s to its bounds', (key) => {
    const { min, max } = LAYOUT_DEFAULT_BOUNDS[key];
    expect(clampLayoutDefault(key, min - 100)).toBe(min);
    expect(clampLayoutDefault(key, max + 100)).toBe(max);
  });

  it('keeps a value inside the bounds that is off the step', () => {
    expect(clampLayoutDefault('defaultGridUnitMm', 41.85)).toBe(41.85);
    expect(clampLayoutDefault('defaultDrawerWidth', 3.3)).toBe(3.3);
  });
});
