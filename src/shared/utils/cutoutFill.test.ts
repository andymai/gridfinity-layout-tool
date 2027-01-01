import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { GRIDFINITY_SPEC } from '@/shared/printSettings/gridfinityGeometry';
import { DEFAULT_LID_HINGE_CONFIG } from '@/shared/types/bin';
import type { BinParams } from '@/shared/types/bin';
import { shouldGenerateLid } from './lidCompatibility';
import {
  MIN_CUTOUT_FILL_MM,
  cutoutFillHeightMm,
  cutoutWallHeightMm,
  maxCutoutTopOffsetMm,
  heldCutoutFill,
  reanchorCutoutFill,
  solidFillOffsetMm,
  topOffsetForFillHeight,
} from '@/shared/utils/cutoutFill';

/** A socketed bin, so `wallHeight` is `height * heightUnitMm - SOCKET_HEIGHT`. */
function params(overrides: Partial<BinParams> = {}): BinParams {
  return { ...DEFAULT_BIN_PARAMS, ...overrides };
}

function withFill(
  height: number,
  topOffset: number,
  fillReference: 'rim' | 'floor' | undefined
): BinParams {
  return params({ height, cutoutConfig: { topOffset, fillReference } });
}

describe('cutoutWallHeightMm', () => {
  it('subtracts the socket from the total height', () => {
    // 3u x 7mm = 21mm total, less the socket.
    expect(cutoutWallHeightMm(params({ height: 3, heightUnitMm: 7 }))).toBeCloseTo(
      21 - GRIDFINITY_SPEC.SOCKET_HEIGHT,
      6
    );
  });

  it('tracks a non-default height unit', () => {
    expect(cutoutWallHeightMm(params({ height: 3, heightUnitMm: 10 }))).toBeCloseTo(
      30 - GRIDFINITY_SPEC.SOCKET_HEIGHT,
      6
    );
  });
});

describe('cutoutFillHeightMm and topOffsetForFillHeight', () => {
  it('round-trips an offset through the fill height', () => {
    expect(topOffsetForFillHeight(16, cutoutFillHeightMm(16, 4))).toBeCloseTo(4, 6);
  });

  it('reports a flush fill as the whole wall height', () => {
    expect(cutoutFillHeightMm(16, 0)).toBeCloseTo(16, 6);
  });

  it('never reports a fill the generator would drop', () => {
    // `buildCutoutCuts` discards every cutout once the surface reaches the
    // floor, so the readout has to stop short rather than reach zero.
    expect(cutoutFillHeightMm(16, 16)).toBe(MIN_CUTOUT_FILL_MM);
    expect(cutoutFillHeightMm(16, 999)).toBe(MIN_CUTOUT_FILL_MM);
  });

  it('clamps a fill taller than the bin back to the wall height', () => {
    expect(topOffsetForFillHeight(16, 40)).toBe(0);
  });

  it('treats a non-finite fill as flush rather than propagating NaN', () => {
    expect(topOffsetForFillHeight(16, Number.NaN)).toBe(0);
  });

  it('leaves room for a fill at the maximum offset', () => {
    expect(maxCutoutTopOffsetMm(16)).toBeCloseTo(16 - MIN_CUTOUT_FILL_MM, 6);
    expect(maxCutoutTopOffsetMm(0)).toBe(0);
  });
});

describe('solidFillOffsetMm', () => {
  const lip = (stackingLip: boolean) => ({ ...DEFAULT_BIN_PARAMS.base, stackingLip });

  it.each([
    ['ends the fill below the feet of a stacked bin', {}, 0.7],
    ['keeps a recess that is deeper than the seat', { cutoutConfig: { topOffset: 3 } }, 3],
    ['fills to the rim with no lip', { base: lip(false) }, 0],
    ['counts the extra wall under the lip', { extraWallHeightMm: 0.5 }, 0.2],
    ['needs no seat where the extra wall gives it', { extraWallHeightMm: 5 }, 0],
  ])('%s', (_name, overrides, offset) => {
    expect(solidFillOffsetMm(params(overrides))).toBeCloseTo(offset, 6);
  });
});

describe('the fill of a bin whose lid holds with magnets', () => {
  const HINGE = { ...DEFAULT_LID_HINGE_CONFIG, catchMode: 'magnets' } as const;
  const lidded = (
    heightUnitMm: number,
    depth: number,
    lid: Partial<BinParams['lid']> = { attachment: 'magnetic' },
    overrides: Partial<BinParams> = {}
  ) => {
    const { retentionMagnet } = DEFAULT_BIN_PARAMS.lid;
    return params({
      width: 2,
      depth: 2,
      height: 8,
      heightUnitMm,
      ...overrides,
      lid: {
        ...DEFAULT_BIN_PARAMS.lid,
        enabled: true,
        retentionMagnet: { ...retentionMagnet, depth },
        ...lid,
      },
    });
  };

  it.each([{ attachment: 'magnetic' }, { attachment: 'hinge', hinge: HINGE }] as const)(
    'ends at the top of the pads for a $attachment lid',
    (lid) => {
      expect(solidFillOffsetMm(lidded(5, 5, lid))).toBeCloseTo(1.507, 3);
      expect(solidFillOffsetMm(lidded(4, 3.5, lid))).toBeCloseTo(1.007, 3);
    }
  );

  it.each([1, 2, 3.5, 5, 6])('does not move at a 7 mm unit with %s mm magnets', (depth) => {
    expect(solidFillOffsetMm(lidded(7, depth))).toBe(GRIDFINITY_SPEC.LIP_SMALL_TAPER);
  });

  it.each([
    ['the lid is off', { attachment: 'magnetic', enabled: false }, {}],
    ['the lid holds with friction', { attachment: 'friction' }, {}],
    ['the hinge has no magnets', { attachment: 'hinge', hinge: DEFAULT_LID_HINGE_CONFIG }, {}],
  ] as const)('does not move when %s', (_name, lid, overrides) => {
    expect(solidFillOffsetMm(lidded(5, 5, lid, overrides))).toBe(GRIDFINITY_SPEC.LIP_SMALL_TAPER);
  });

  it.each([
    ['a bin that is too small', {}, { width: 0.5 }],
    ['a bin that is too low', {}, { height: 1, heightUnitMm: 5 }],
    ['a slant', {}, { slant: { angleDeg: 45, side: 'back' } }],
    ['a low front', {}, { lowFront: { side: 'front', heightMm: 10, angleDeg: 45 } }],
    ['a stackable top on a hinge', { attachment: 'hinge', hinge: HINGE, stackableTop: true }, {}],
  ] as const)('does not move when the lid is blocked by %s', (_name, lid, overrides) => {
    const blocked = lidded(5, 5, { attachment: 'magnetic', ...lid }, overrides);
    expect(shouldGenerateLid(blocked)).toBe(false);
    expect(solidFillOffsetMm(blocked)).toBeLessThanOrEqual(GRIDFINITY_SPEC.LIP_SMALL_TAPER);
  });

  it('ends at the pads when a cutout takes the lip off each wall, as the lid still builds', () => {
    const open = { ...DEFAULT_BIN_PARAMS.walls.left, enabled: true, width: 100 };
    const walls = {
      ...DEFAULT_BIN_PARAMS.walls,
      enabled: true,
      front: open,
      back: open,
      left: open,
      right: open,
    };
    const bin = lidded(5, 5, undefined, { walls });
    expect(shouldGenerateLid(bin)).toBe(true);
    expect(solidFillOffsetMm(bin)).toBeCloseTo(1.507, 3);
  });

  it('keeps a recess that is deeper than the pads', () => {
    const deep = lidded(5, 5, undefined, { cutoutConfig: { topOffset: 4 } });
    expect(solidFillOffsetMm(deep)).toBe(4);
  });

  it('counts the extra wall that lifts the pads', () => {
    expect(solidFillOffsetMm(lidded(5, 5, undefined, { extraWallHeightMm: 1 }))).toBeCloseTo(
      0.507,
      3
    );
  });
});

describe('reanchorCutoutFill', () => {
  it('leaves a rim-anchored design alone when the bin grows', () => {
    // Rim anchoring IS "hold topOffset", which is the pre-existing behaviour
    // and the default every saved design carries.
    const before = withFill(3, 4, 'rim');
    const after = withFill(6, 4, 'rim');
    expect(reanchorCutoutFill(after, heldCutoutFill(before))).toBeUndefined();
  });

  it('treats an absent reference as rim, so old designs do not shift', () => {
    const before = withFill(3, 4, undefined);
    const after = withFill(6, 4, undefined);
    expect(reanchorCutoutFill(after, heldCutoutFill(before))).toBeUndefined();
  });

  it('holds a floor-anchored fill at its height when the bin grows', () => {
    // 3u: wall 16mm, offset 4 → fill 12mm. 6u: wall 37mm, so the fill stays
    // 12mm and the recess absorbs the extra 21mm.
    const before = withFill(3, 4, 'floor');
    const after = withFill(6, 4, 'floor');
    expect(reanchorCutoutFill(after, heldCutoutFill(before))).toBeCloseTo(37 - 12, 6);
  });

  it('holds the fill when the bin shrinks', () => {
    const before = withFill(6, 25, 'floor');
    const after = withFill(3, 25, 'floor');
    // 6u: wall 37, offset 25 → fill 12. 3u: wall 16, so offset becomes 4.
    expect(reanchorCutoutFill(after, heldCutoutFill(before))).toBeCloseTo(4, 6);
  });

  it('reacts to a height-unit change, not just a height change', () => {
    // The reason the helper compares wall heights instead of watching `height`:
    // the same wall height moves for more than one reason.
    const before = withFill(3, 4, 'floor');
    const after = params({
      height: 3,
      heightUnitMm: 10,
      cutoutConfig: { topOffset: 4, fillReference: 'floor' },
    });
    expect(reanchorCutoutFill(after, heldCutoutFill(before))).toBeCloseTo(25 - 12, 6);
  });

  it('reacts to a base-style change, which also moves the wall height', () => {
    const before = withFill(3, 4, 'floor');
    const after = params({
      height: 3,
      base: { ...DEFAULT_BIN_PARAMS.base, style: 'flat' },
      cutoutConfig: { topOffset: 4, fillReference: 'floor' },
    });
    // A flat base reclaims the socket, so the wall grows the full 21mm and the
    // 4mm offset grows by SOCKET_HEIGHT to hold the same fill.
    expect(reanchorCutoutFill(after, heldCutoutFill(before))).toBeCloseTo(
      4 + GRIDFINITY_SPEC.SOCKET_HEIGHT,
      6
    );
  });

  it('does nothing when the wall height is unchanged', () => {
    const before = withFill(3, 4, 'floor');
    const after = params({ ...before, width: 5 });
    expect(reanchorCutoutFill(after, heldCutoutFill(before))).toBeUndefined();
  });

  it('clamps rather than going negative when the bin shrinks below the fill', () => {
    // 6u: wall 37, offset 5 → fill 32. 2u walls only 9mm, which cannot hold it,
    // so the offset floors at 0 rather than going negative and lifting the fill
    // above the rim.
    const before = withFill(6, 5, 'floor');
    const after = withFill(2, 5, 'floor');
    expect(reanchorCutoutFill(after, heldCutoutFill(before))).toBe(0);
  });

  it('leaves the setting of a fill that the seat holds down', () => {
    const before = withFill(3, 0, 'floor');
    expect(reanchorCutoutFill(before, heldCutoutFill(before))).toBeUndefined();
  });

  it('lets a fill that the lip held down rise again when the lip goes', () => {
    const before = withFill(3, 0, 'floor');
    const after = params({
      ...before,
      base: { ...before.base, stackingLip: !before.base.stackingLip },
    });
    expect(solidFillOffsetMm(before)).toBeCloseTo(GRIDFINITY_SPEC.LIP_SMALL_TAPER, 6);
    expect(solidFillOffsetMm(after)).toBe(0);
    expect(reanchorCutoutFill(after, heldCutoutFill(before))).toBeUndefined();
  });

  it('holds the fill as built when the bin grows under a lip', () => {
    const before = withFill(3, 0, 'floor');
    const after = withFill(4, 0, 'floor');
    expect(reanchorCutoutFill(after, heldCutoutFill(before))).toBeCloseTo(
      7 + GRIDFINITY_SPEC.LIP_SMALL_TAPER,
      6
    );
  });

  it('brings an offset past a shorter wall back into range', () => {
    const next = withFill(3, 50, 'floor');
    expect(reanchorCutoutFill(next, { fillMm: MIN_CUTOUT_FILL_MM })).toBeCloseTo(
      maxCutoutTopOffsetMm(cutoutWallHeightMm(next)),
      6
    );
  });

  it('writes nothing when the offset is already where it should land', () => {
    // Returning the value anyway would mark the params dirty and re-run the
    // worker for a change that is not one.
    const before = withFill(6, 0, 'floor');
    const after = withFill(2, 0, 'floor');
    expect(reanchorCutoutFill(after, heldCutoutFill(before))).toBeUndefined();
  });
});
