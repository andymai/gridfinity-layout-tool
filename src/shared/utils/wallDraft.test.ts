import { describe, expect, it } from 'vitest';
import { createInitialContext } from '@/features/generation/worker/generators/pipeline/context';
import { DEFAULT_BIN_PARAMS, DESIGNER_CONSTRAINTS } from '@/shared/constants/bin';
import type { BaseConfig, BinParams, OverhangConfig } from '@/shared/types/bin';
import { resolveOverhang } from './overhang';
import {
  draftAnglesFromFlare,
  draftFlareSides,
  maxDraftAngleDeg,
  taperWallHeightMm,
  withClampedDraftAngles,
  withSyncedWallDraft,
} from './wallDraft';

const DEG = Math.PI / 180;

function withBase(base: Partial<BaseConfig>, rest: Partial<BinParams> = {}): BinParams {
  return { ...DEFAULT_BIN_PARAMS, ...rest, base: { ...DEFAULT_BIN_PARAMS.base, ...base } };
}

function drafted(
  angles: Partial<Record<'left' | 'right' | 'front' | 'back', number>>,
  rest: Partial<BinParams> = {},
  base: Partial<OverhangConfig> = {}
): BinParams {
  return {
    ...DEFAULT_BIN_PARAMS,
    ...rest,
    overhang: {
      enabled: true,
      left: 0,
      right: 0,
      front: 0,
      back: 0,
      feet: false,
      ...base,
      taper: {
        enabled: true,
        profile: 'draft',
        bandHeight: 10,
        left: 0,
        right: 0,
        front: 0,
        back: 0,
        angleDeg: { left: 0, right: 0, front: 0, back: 0, ...angles },
      },
    },
  };
}

describe('taperWallHeightMm matches the wall the worker tapers', () => {
  const cases: Array<[string, BinParams]> = [
    ['default socketed bin', DEFAULT_BIN_PARAMS],
    ['low-profile feet', withBase({ lowProfile: true })],
    ['flat base', withBase({ style: 'flat' })],
    ['tray base', withBase({ style: 'lid' })],
    ['detachable feet', withBase({ feet: 'detachable' })],
    ['exterior-wall collar', { ...DEFAULT_BIN_PARAMS, extraWallHeightMm: 8 }],
    ['taller height unit', { ...DEFAULT_BIN_PARAMS, heightUnitMm: 10, height: 5 }],
    ['tall bin', { ...DEFAULT_BIN_PARAMS, height: 20 }],
  ];

  it.each(cases)('%s', (_name, params) => {
    const dim = createInitialContext(params).dimensions;
    expect(taperWallHeightMm(params)).toBeCloseTo(dim.wallHeight + dim.collarHeight, 9);
  });
});

describe('withSyncedWallDraft', () => {
  it('derives each side’s flare from its angle over the full wall', () => {
    const params = drafted({ right: 2 });
    const wall = taperWallHeightMm(params);
    const synced = withSyncedWallDraft(params);
    const expected = Math.round(wall * Math.tan(2 * DEG) * 100) / 100;
    expect(synced.overhang?.taper?.right).toBe(expected);
    expect(synced.overhang?.right).toBe(expected);
    expect(synced.overhang?.left).toBe(0);
    expect(synced.overhang?.taper?.angleDeg?.right).toBe(2);
  });

  it('keeps the base overhang under the flare', () => {
    const synced = withSyncedWallDraft(drafted({ right: 2 }, {}, { right: 1.5, left: 3 }));
    const flare = synced.overhang?.taper?.right ?? 0;
    expect(flare).toBeGreaterThan(0);
    expect(synced.overhang?.right).toBeCloseTo(1.5 + flare, 9);
    expect(synced.overhang?.left).toBe(3);
  });

  it('keeps the angle when the height changes', () => {
    const short = withSyncedWallDraft(drafted({ front: 3 }, { height: 4 }));
    const tall = withSyncedWallDraft({ ...short, height: 12 });
    const slope = (p: BinParams): number => (p.overhang?.taper?.front ?? 0) / taperWallHeightMm(p);
    expect(tall.overhang?.taper?.front).toBeGreaterThan(short.overhang?.taper?.front ?? 0);
    expect(slope(short)).toBeCloseTo(Math.tan(3 * DEG), 3);
    expect(slope(tall)).toBeCloseTo(Math.tan(3 * DEG), 3);
    expect(tall.overhang?.front).toBe(tall.overhang?.taper?.front);
  });

  it('returns the same params once synced', () => {
    const once = withSyncedWallDraft(drafted({ left: 1.7, back: 4.2 }, {}, { left: 0.5 }));
    expect(withSyncedWallDraft(once)).toBe(once);
  });

  it('holds a steep draft on a tall wall to the flare cap', () => {
    const synced = withSyncedWallDraft(drafted({ right: 45 }, { height: 20 }));
    expect(synced.overhang?.taper?.right).toBe(DESIGNER_CONSTRAINTS.MAX_TAPER);
    expect(maxDraftAngleDeg(taperWallHeightMm(synced))).toBeLessThan(45);
  });

  it('leaves a chamfer, a disabled draft and a bin without a taper alone', () => {
    const draft = drafted({ right: 2 });
    const taper = draft.overhang?.taper;
    if (!draft.overhang || !taper) throw new Error('fixture');
    const chamfer = {
      ...draft,
      overhang: { ...draft.overhang, taper: { ...taper, profile: 'chamfer' as const } },
    };
    const off = { ...draft, overhang: { ...draft.overhang, taper: { ...taper, enabled: false } } };
    expect(withSyncedWallDraft(chamfer)).toBe(chamfer);
    expect(withSyncedWallDraft(off)).toBe(off);
    expect(withSyncedWallDraft(DEFAULT_BIN_PARAMS)).toBe(DEFAULT_BIN_PARAMS);
  });

  it('builds as a chamfer that spans the whole wall', () => {
    const synced = withSyncedWallDraft(drafted({ right: 2 }));
    const taper = resolveOverhang(synced.overhang).taper;
    expect(taper?.profile).toBe('chamfer');
    expect(taper?.bandHeight).toBeGreaterThanOrEqual(taperWallHeightMm(synced));
  });
});

describe('withClampedDraftAngles', () => {
  it('holds each stored lean to 0 through 45 degrees', () => {
    const clamped = withClampedDraftAngles(drafted({ left: 50, right: -3, front: NaN, back: 12 }));
    expect(clamped.overhang?.taper?.angleDeg).toEqual({ left: 45, right: 0, front: 0, back: 12 });
  });

  it('returns the same params when every lean is in range', () => {
    const params = drafted({ right: 2.5 });
    expect(withClampedDraftAngles(params)).toBe(params);
    expect(withClampedDraftAngles(DEFAULT_BIN_PARAMS)).toBe(DEFAULT_BIN_PARAMS);
  });
});

describe('draftAnglesFromFlare', () => {
  it('gives back the lean a flare came from, to 0.1°', () => {
    const wall = 37.25;
    const angles = { left: 0, right: 2, front: 12.5, back: 30 };
    expect(draftAnglesFromFlare(draftFlareSides(angles, wall), wall)).toEqual(angles);
  });

  it('reads a flat wall as no lean', () => {
    expect(draftAnglesFromFlare({ left: 3, right: 0, front: 0, back: 0 }, 0).left).toBe(0);
  });
});
