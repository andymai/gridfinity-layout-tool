import { describe, expect, it } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, Cutout } from '@/shared/types/bin';
import { withStoreSyncs } from './derivedParams';

const NONE = { left: 0, right: 0, front: 0, back: 0 };
const POCKET: Cutout = {
  id: 'pocket',
  shape: 'circle',
  x: 10,
  y: 10,
  width: 12,
  depth: 12,
  cutDepth: 1,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
  depthMode: 'through',
};
const LEANING: BinParams['overhang'] = {
  ...NONE,
  enabled: true,
  taper: { ...NONE, profile: 'draft', bandHeight: 0, angleDeg: { ...NONE, right: 5 } },
};

describe('withStoreSyncs', () => {
  it('returns the same object when nothing follows', () => {
    expect(withStoreSyncs(DEFAULT_BIN_PARAMS)).toBe(DEFAULT_BIN_PARAMS);
  });

  it('derives all four values, and nothing is left to derive after it', () => {
    const params: BinParams = {
      ...DEFAULT_BIN_PARAMS,
      height: 6,
      lid: { ...DEFAULT_BIN_PARAMS.lid, enabled: true, heightUnits: 3 },
      // A disabled overhang does not block the slant, and its lean is still kept in step.
      overhang: { ...NONE, ...LEANING, enabled: false },
      slant: { angleDeg: 20, side: 'back' },
      cutouts: [POCKET],
    };

    const synced = withStoreSyncs(params);

    // The lid was measured before the slant took the lip that it sits on.
    expect(synced.lid.extraHeightMm).toBeGreaterThan(0);
    expect(synced.base.stackingLip).toBe(false);
    // 6u on a 4.75mm socket: 37.25mm of wall and of fill.
    expect(synced.overhang).toMatchObject({ right: 3.26, taper: { right: 3.26 } });
    expect(synced.cutouts[0].cutDepth).toBe(37.25);
    expect(withStoreSyncs(synced)).toBe(synced);
  });

  // The other order keeps a lip that a load has always taken away.
  it('lets a slant read the flare as it was stored, before the lean is derived', () => {
    const synced = withStoreSyncs({
      ...DEFAULT_BIN_PARAMS,
      overhang: LEANING,
      slant: { angleDeg: 20, side: 'back' },
    });
    expect(synced.overhang?.right).toBeGreaterThan(0);
    expect(synced.base.stackingLip).toBe(false);
  });
});
