// @vitest-environment node
import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { spacingRule } from '../spacingLimit';
import { nudgeUpdates } from './nudgeHandler';
import type { BinBounds } from './types';

const BIN: BinParams = {
  ...DEFAULT_BIN_PARAMS,
  style: 'solid',
  base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat', solid: true, stackingLip: false },
  wallThickness: 1.2,
  cutoutConfig: {
    ...DEFAULT_BIN_PARAMS.cutoutConfig,
    spacing: { keepApart: true, gapMm: 2, measureFrom: 'hole' },
  },
};
const PLAIN: BinBounds = { binWidth: 100, binDepth: 100 };
const KEPT: BinBounds = { ...PLAIN, spacing: spacingRule(BIN, { width: 100, depth: 100 }) };

function pocket(id: string, overrides: Partial<Cutout> = {}): Cutout {
  return {
    id,
    shape: 'rectangle',
    x: 20,
    y: 20,
    width: 20,
    depth: 20,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    chamferWidth: 0,
    ...overrides,
  };
}

const A = new Set(['a']);

describe('nudgeUpdates', () => {
  it('moves the selection by the nudge, and stays on the board', () => {
    expect(nudgeUpdates([pocket('a')], A, 1, 0, PLAIN)?.get('a')).toEqual({ x: 21, y: 20 });
    expect(nudgeUpdates([pocket('a', { x: 79.5 })], A, 1, 0, PLAIN)?.get('a')).toEqual({
      x: 80,
      y: 20,
    });
  });

  it('moves nothing with a locked cutout or an empty selection', () => {
    expect(nudgeUpdates([pocket('a', { locked: true })], A, 1, 0, PLAIN)).toBeNull();
    expect(nudgeUpdates([pocket('a')], new Set(), 1, 0, PLAIN)).toBeNull();
  });

  it('stops at the keep-apart gap, and then moves nothing toward the neighbour', () => {
    const cutouts = [pocket('a', { x: 22.5 }), pocket('b', { x: 45 })];
    expect(nudgeUpdates(cutouts, A, 1, 0, KEPT)?.get('a')?.x).toBeCloseTo(23);
    const atGap = [pocket('a', { x: 23 }), pocket('b', { x: 45 })];
    expect(nudgeUpdates(atGap, A, 1, 0, KEPT)).toBeNull();
    expect(nudgeUpdates(atGap, A, -1, 0, KEPT)?.get('a')?.x).toBeCloseTo(22);
  });

  it('ignores the gap where the editor gives no rule, as on a lid', () => {
    const atGap = [pocket('a', { x: 23 }), pocket('b', { x: 45 })];
    expect(nudgeUpdates(atGap, A, 1, 0, PLAIN)?.get('a')?.x).toBe(24);
  });
});
