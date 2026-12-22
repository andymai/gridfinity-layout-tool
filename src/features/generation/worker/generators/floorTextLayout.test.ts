import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams } from '@/shared/types/bin';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { makeInsert } from './__kernel-tests__/scenarioTypes';
import { floorTextHosts } from './floorTextLayout';
import { deriveDimensions } from './pipeline/context';

const captioned: BinParams = { ...DEFAULT_BIN_PARAMS, surfaceText: { floorText: 'SCREWS' } };

const widestStretch = (x: number): number => {
  const tray = { width: 30, depth: 300 };
  const params = { ...captioned, inserts: [makeInsert({ shape: 'rectangle', x, y: 0, ...tray })] };
  const hosts = floorTextHosts(params, deriveDimensions(params, false));
  return Math.max(...hosts.map(({ availW }) => availW));
};

describe('floorTextHosts', () => {
  it('keeps the caption clear of an insert at its left and front edges', () => {
    const { innerW } = cutoutInterior(captioned);
    // A 30 mm insert at the left wall leaves one stretch of floor to its right.
    expect(widestStretch(0)).toBeGreaterThan(innerW - 30 - 2);
    expect(widestStretch(0)).toBeLessThanOrEqual(innerW - 30);
    // The same insert in the middle leaves a narrower stretch on each side.
    expect(widestStretch((innerW - 30) / 2)).toBeLessThan((innerW - 30) / 2);
  });
});
