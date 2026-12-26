import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { newlyClippedCutouts } from './newlyClippedCutouts';
import { paramsAtSize } from './paramWrite';

const pocket = (id: string, x: number, more: Partial<Cutout> = {}): Cutout => ({
  id,
  shape: 'rectangle',
  x,
  y: 10,
  width: 15,
  depth: 15,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  groupId: null,
  label: '',
  ...more,
});

const SIZE = { width: 2, depth: 2, height: 3 };
const NARROW = { ...SIZE, width: 1 };
const bin = (more: Partial<BinParams>): BinParams => ({ ...DEFAULT_BIN_PARAMS, ...SIZE, ...more });
const clippedAt = (params: BinParams, size: typeof SIZE): number =>
  newlyClippedCutouts(params, paramsAtSize(params, size));

describe('newlyClippedCutouts', () => {
  it('counts the cutouts that the smaller size clips', () => {
    const params = bin({ cutouts: [pocket('left', 5), pocket('right', 60)] });
    expect(clippedAt(params, NARROW)).toBe(1);
    expect(clippedAt(params, { ...SIZE, width: 3 })).toBe(0);
  });

  it('leaves out a hidden cutout, and one that the old size clipped too', () => {
    const params = bin({ cutouts: [pocket('hidden', 60, { hidden: true }), pocket('past', 78)] });
    expect(clippedAt(params, NARROW)).toBe(0);
  });

  it('counts the cutouts of the lid', () => {
    const lid = { ...DEFAULT_BIN_PARAMS.lid, enabled: true, cutouts: [pocket('slot', 50)] };
    expect(clippedAt(bin({ lid }), NARROW)).toBe(1);
  });
});
