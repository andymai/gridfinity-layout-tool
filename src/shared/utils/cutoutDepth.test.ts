import { describe, it, expect } from 'vitest';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import type { BinParams, Cutout } from '@/shared/types/bin';
import { DEFAULT_TRAY_BOTTOM, MAX_LEANED_CUT_DEPTH_MM } from '@/shared/types/bin';
import { createInitialContext } from '@/features/generation/worker/generators/pipeline/context';
import { frameFromDimensions } from '@/features/generation/worker/generators/meshImprintTools';
import {
  cutterDepth,
  cutoutDepthFrame,
  cutoutFloorRange,
  floorUnderCutout,
  isThroughCut,
  maxPocketDepthMm,
  pocketFloorMm,
  resolveCutoutDepth,
  splitSideB,
  throughBlockedReason,
  withResolvedCutoutDepths,
  withSeatedPockets,
} from './cutoutDepth';

// No lip, so the fill reaches the rim.
const SOLID = { ...DEFAULT_BIN_PARAMS.base, solid: true, stackingLip: false };
const LIPPED = { ...SOLID, stackingLip: true };

function bin(overrides: Partial<BinParams> = {}): BinParams {
  return { ...DEFAULT_BIN_PARAMS, base: SOLID, ...overrides };
}

function pocket(overrides: Partial<Cutout> = {}): Cutout {
  return {
    id: 'p',
    shape: 'rectangle',
    x: 10,
    y: 10,
    width: 20,
    depth: 20,
    cutDepth: 5,
    rotation: 0,
    cornerRadius: 0,
    label: '',
    groupId: null,
    ...overrides,
  };
}

// The default bin: 3u (21mm) on a 4.75mm socket, so 16.25mm of fill.
const SOCKETED = cutoutDepthFrame(bin());
const FLAT = cutoutDepthFrame(bin({ base: { ...SOLID, style: 'flat' } }));

describe('cutoutDepthFrame', () => {
  it('counts the socket under a socketed bin toward the floor', () => {
    expect(SOCKETED).toEqual({ fillDepthMm: 16.25, baseMm: 4.75, solidTopMm: 21, seatMm: 0 });
  });

  it('counts nothing under a flat bin', () => {
    expect(FLAT).toEqual({ fillDepthMm: 21, baseMm: 0, solidTopMm: 21, seatMm: 0 });
  });

  it('measures the fill from the lowered fill surface', () => {
    const frame = cutoutDepthFrame(bin({ cutoutConfig: { topOffset: 3 } }));
    expect(frame.fillDepthMm).toBeCloseTo(13.25, 6);
  });

  it('measures the fill from below the feet of a stacked bin', () => {
    const frame = cutoutDepthFrame(bin({ base: LIPPED }));
    expect(frame.fillDepthMm).toBeCloseTo(15.55, 6);
    expect(frame.solidTopMm).toBeCloseTo(20.3, 6);
    expect(frame.seatMm).toBeCloseTo(0.7, 6);
  });

  it.each([
    ['a lightweight base', { lightweight: true }],
    ['a tray bottom', { style: 'lid' as const }],
  ])('counts nothing under %s', (_name, base) => {
    expect(cutoutDepthFrame(bin({ base: { ...SOLID, ...base } })).baseMm).toBe(0);
  });

  it('counts a low-profile socket at its own height', () => {
    expect(cutoutDepthFrame(bin({ base: { ...SOLID, lowProfile: true } })).baseMm).toBe(3.65);
  });

  // The generator builds from its own dimensions, so the two frames have to
  // agree or the editor's floor readout describes a pocket the bin does not have.
  it.each([
    ['socketed', bin()],
    ['flat', bin({ base: { ...SOLID, style: 'flat' } })],
    ['low profile', bin({ base: { ...SOLID, lowProfile: true } })],
    ['lowered fill', bin({ cutoutConfig: { topOffset: 4 } })],
    ['tall', bin({ height: 9 })],
  ])('matches the generator for a %s bin', (_name, params) => {
    const dim = createInitialContext(params).dimensions;
    const frame = cutoutDepthFrame(params);
    expect(frame.fillDepthMm).toBeCloseTo(dim.wallHeight - params.cutoutConfig.topOffset, 6);
    expect(frame.baseMm).toBeCloseTo(dim.baseOffsetZ, 6);
  });

  // A mesh imprint cuts down from the same top through any base, a shelled or
  // tray one included, so it is the one depth that ignores `baseMm`.
  it.each([
    ['socketed', bin()],
    ['flat', bin({ base: { ...SOLID, style: 'flat' } })],
    ['lipped', bin({ base: LIPPED })],
    ['lipped and lowered', bin({ base: LIPPED, cutoutConfig: { topOffset: 4 } })],
    ['lightweight', bin({ base: { ...SOLID, lightweight: true } })],
    ['tray bottom', bin({ base: { ...SOLID, style: 'lid' } })],
    ['lowered fill', bin({ cutoutConfig: { topOffset: 4 } })],
  ])('puts the mesh cut top where the generator does for a %s bin', (_name, params) => {
    const dim = createInitialContext(params).dimensions;
    expect(cutoutDepthFrame(params).solidTopMm).toBeCloseTo(
      frameFromDimensions(params, dim).solidTopZ,
      6
    );
  });
});

describe('cutoutFloorRange', () => {
  // The feet of neighbouring cells stand apart, so a floor flush with their
  // tops would leave a slit over every seam between them.
  it('starts a socketed bin on the thinnest floor that bridges the feet', () => {
    expect(cutoutFloorRange(SOCKETED)).toEqual({ min: 5.35, max: 20.5, initial: 5.35 });
  });

  it('keeps a floor on a flat bin rather than opening onto the bed', () => {
    expect(cutoutFloorRange(FLAT)).toEqual({ min: 0.6, max: 20.5, initial: 2 });
  });

  it('never offers a floor a design cannot store', () => {
    expect(
      cutoutFloorRange({ fillDepthMm: 395, baseMm: 4.75, solidTopMm: 399.75, seatMm: 0 }).max
    ).toBe(350);
  });
});

describe('pocketFloorMm', () => {
  it('keeps a pocket off the feet of a socketed bin', () => {
    expect(pocketFloorMm(SOCKETED)).toBe(0.6);
    expect(maxPocketDepthMm(bin())).toBeCloseTo(SOCKETED.fillDepthMm - 0.6, 6);
  });

  it('lets a pocket reach the body floor of a flat bin', () => {
    expect(pocketFloorMm(FLAT)).toBe(0);
    expect(maxPocketDepthMm(bin({ base: { ...SOLID, style: 'flat' } }))).toBe(FLAT.fillDepthMm);
  });

  it('reads the floor a fixed pocket deeper than the fill leaves', () => {
    const deep = pocket({ cutDepth: 40 });
    expect(floorUnderCutout(deep, SOCKETED)).toBe(5.35);
    expect(floorUnderCutout(deep, FLAT)).toBe(0);
    expect(floorUnderCutout({ ...deep, leanDeg: 30 }, SOCKETED)).toBe(5.35);
  });
});

describe('resolveCutoutDepth', () => {
  it('leaves a fixed depth as typed', () => {
    expect(resolveCutoutDepth(pocket({ cutDepth: 7.5 }), SOCKETED)).toBe(7.5);
  });

  it('cuts all the fill for a through cut', () => {
    expect(resolveCutoutDepth(pocket({ depthMode: 'through' }), SOCKETED)).toBe(16.25);
  });

  it('leaves the thinnest floor over the socket by default in floor mode', () => {
    expect(resolveCutoutDepth(pocket({ depthMode: 'floor' }), SOCKETED)).toBe(15.65);
  });

  it('leaves the requested floor above the underside', () => {
    const floored = pocket({ depthMode: 'floor', floorMm: 8 });
    const cut = resolveCutoutDepth(floored, SOCKETED);
    expect(cut).toBe(13);
    expect(floorUnderCutout({ ...floored, cutDepth: cut }, SOCKETED)).toBe(8);
  });

  it('keeps the default floor on a flat bin', () => {
    expect(resolveCutoutDepth(pocket({ depthMode: 'floor' }), FLAT)).toBe(19);
  });

  it('keeps the thinnest floor over the socket, however low the floor is set', () => {
    expect(resolveCutoutDepth(pocket({ depthMode: 'floor', floorMm: 4.75 }), SOCKETED)).toBe(15.65);
    expect(resolveCutoutDepth(pocket({ depthMode: 'floor', floorMm: 1 }), SOCKETED)).toBe(15.65);
  });

  it('keeps a shallow pocket when the floor is set above the fill', () => {
    expect(resolveCutoutDepth(pocket({ depthMode: 'floor', floorMm: 40 }), SOCKETED)).toBe(0.5);
  });

  // A 20mm-deep pocket leaned 30° about its mouth drops its low floor edge
  // (20/2)·sin 30° = 5mm below the axis end, so an 8mm floor in 21mm of fill
  // leaves (13 - 5) / cos 30° along the axis.
  it('holds the low edge of a leaning pocket to the floor', () => {
    const leaning = pocket({ depth: 20, leanDeg: 30, depthMode: 'floor', floorMm: 8 });
    const cut = resolveCutoutDepth(leaning, FLAT);
    expect(cut).toBeCloseTo(8 / Math.cos(Math.PI / 6), 2);
    expect(floorUnderCutout({ ...leaning, cutDepth: cut }, FLAT)).toBeCloseTo(8, 1);
  });

  // A path offsets each edge by its clearance: a 20mm-deep path with 2mm of
  // clearance is 24mm deep, so a 30° lean drops its low edge 12·sin 30° = 6mm.
  it('reads a leaning path from its cleared outline', () => {
    const corner = (x: number, y: number) => ({
      x,
      y,
      handleIn: null,
      handleOut: null,
      symmetric: false,
    });
    const path = pocket({
      shape: 'path',
      x: 0,
      y: 0,
      width: 20,
      depth: 20,
      clearance: 2,
      leanDeg: 30,
      depthMode: 'floor',
      floorMm: 8,
      path: [corner(0, 0), corner(20, 0), corner(20, 20), corner(0, 20)],
    });
    const cut = resolveCutoutDepth(path, FLAT);
    expect(cut).toBeCloseTo((13 - 6) / Math.cos(Math.PI / 6), 2);
    expect(floorUnderCutout({ ...path, cutDepth: cut }, FLAT)).toBeCloseTo(8, 1);
  });

  // 70° on a 4mm-deep pocket: (20 - 2·sin 70°) / cos 70° ≈ 53mm along the lean,
  // past the 21mm of fill, and the low edge still lands on the 1mm floor.
  it('runs a steep floor-mode pocket past the fill along its lean', () => {
    const steep = pocket({ depth: 4, leanDeg: 70, depthMode: 'floor', floorMm: 1 });
    const cut = resolveCutoutDepth(steep, FLAT);
    expect(cut).toBeGreaterThan(FLAT.fillDepthMm);
    expect(floorUnderCutout({ ...steep, cutDepth: cut }, FLAT)).toBeCloseTo(1, 1);
  });

  // 80° in 300mm of fill would reach the floor about 1.7m along the lean.
  it('holds a steep floor-mode pocket in a deep bin to the longest leaning depth', () => {
    const steep = pocket({ depth: 4, leanDeg: 80, depthMode: 'floor', floorMm: 1 });
    const deep = { fillDepthMm: 300, baseMm: 0, solidTopMm: 300, seatMm: 0 };
    expect(resolveCutoutDepth(steep, deep)).toBe(MAX_LEANED_CUT_DEPTH_MM);
  });

  it('reads the floor under a leaning pocket from its low edge', () => {
    const leaning = pocket({ depth: 20, leanDeg: -30, cutDepth: 10 });
    expect(floorUnderCutout(leaning, FLAT)).toBeCloseTo(21 - (10 * Math.cos(Math.PI / 6) + 5), 2);
  });

  it.each(['mesh', 'knifeSlot', 'text'] as const)('ignores a mode on a %s cutout', (shape) => {
    expect(resolveCutoutDepth(pocket({ shape, depthMode: 'through' }), SOCKETED)).toBe(5);
    expect(isThroughCut(pocket({ shape, depthMode: 'through' }), bin())).toBe(false);
  });
});

describe('cutterDepth', () => {
  it('holds an upright cutter to the fill', () => {
    expect(cutterDepth(pocket(), 30, 21)).toBe(21);
    expect(cutterDepth(pocket(), 8, 21)).toBe(8);
  });

  it('keeps a leaning cutter at its full length, for the floor to clip', () => {
    expect(cutterDepth(pocket({ leanDeg: 45 }), 30, 21)).toBe(30);
  });

  it('holds a lean the builder never tilts to the fill', () => {
    expect(cutterDepth(pocket({ shape: 'knifeSlot', leanDeg: 45 }), 30, 21)).toBe(21);
  });
});

/** Splits a pocket down its middle. */
const line = { a: { x: 0, y: -10 }, b: { x: 0, y: 10 } };

describe('withSeatedPockets', () => {
  const flat = (cutouts: Cutout[], overrides: Partial<BinParams> = {}) =>
    bin({ base: { ...LIPPED, style: 'flat' }, cutouts, ...overrides });
  const builtDepth = (params: BinParams) => withSeatedPockets(params).cutouts[0].cutDepth;

  // 21mm of wall on a flat base, and the fill ends 0.7mm below it.
  it.each([
    ['leaves a pocket with floor to spare', 15, 15],
    ['leaves a pocket on the thinnest floor', 19.7, 19.7],
    ['raises a pocket whose floor would get too thin', 20, 19.7],
    ['keeps a floor where the lower fill would leave none', 20.9, 19.7],
    ['leaves a pocket as deep as the walls open', 21, 21],
  ])('%s', (_name, set, built) => {
    expect(builtDepth(flat([pocket({ cutDepth: set })]))).toBeCloseTo(built, 6);
  });

  // 16.25mm of wall over closed feet, and the fill ends 0.7mm below it.
  it.each([
    ['holds an imported shape that ends on the feet off them', 16.25, 14.95],
    ['leaves an imported shape that reaches into the feet', 17, 17],
  ])('%s', (_name, set, built) => {
    const params = bin({ base: LIPPED, cutouts: [pocket({ shape: 'mesh', cutDepth: set })] });
    const seated = withSeatedPockets(params);
    expect(seated.cutouts[0].cutDepth).toBeCloseTo(built, 6);
    expect(withSeatedPockets(seated)).toBe(seated);
  });

  it('measures a leaning pocket at its low edge', () => {
    const params = flat([pocket({ depth: 10, leanDeg: 20, cutDepth: 19.5 })]);
    const seated = withSeatedPockets(params);
    expect(seated.cutouts[0].cutDepth).toBeLessThan(19.5);
    expect(floorUnderCutout(seated.cutouts[0], cutoutDepthFrame(params))).toBeCloseTo(0.6, 6);
  });

  it('holds each half of a split pocket to its own floor', () => {
    const [seated] = withSeatedPockets(
      flat([pocket({ cutDepth: 12, split: { ...line, cutDepth: 20.5 } })])
    ).cutouts;
    expect(seated.cutDepth).toBe(12);
    expect(seated.split?.cutDepth).toBeCloseTo(19.7, 6);
  });

  it('moves nothing the second time', () => {
    const once = withSeatedPockets(flat([pocket({ cutDepth: 20.5 })]));
    expect(withSeatedPockets(once)).toBe(once);
  });

  it.each([
    ['no lip', { base: { ...SOLID, style: 'flat' as const } }],
    ['a recess that gives the seat', { cutoutConfig: { topOffset: 0.7 } }],
  ])('returns the same object with %s', (_name, overrides) => {
    const params = flat([pocket({ cutDepth: 20 })], overrides);
    expect(withSeatedPockets(params)).toBe(params);
  });
});

describe('withResolvedCutoutDepths', () => {
  it('returns the same object when every depth already matches', () => {
    const params = bin({ cutouts: [pocket(), pocket({ id: 'q', depthMode: 'through' })] });
    const settled = withResolvedCutoutDepths(params);
    expect(withResolvedCutoutDepths(settled)).toBe(settled);
    expect(withResolvedCutoutDepths(bin({ cutouts: [pocket()] }))).toEqual(
      bin({ cutouts: [pocket()] })
    );
  });

  it('holds a floored pocket to its floor when the bin grows', () => {
    const floored = pocket({ depthMode: 'floor', floorMm: 8 });
    const fixed = pocket({ id: 'q', cutDepth: 6 });
    const short = withResolvedCutoutDepths(bin({ cutouts: [floored, fixed] }));
    const tall = withResolvedCutoutDepths({ ...short, height: 5 });
    expect(short.cutouts.map((c) => c.cutDepth)).toEqual([13, 6]);
    expect(tall.cutouts.map((c) => c.cutDepth)).toEqual([27, 6]);
  });
});

describe('split side B depth', () => {
  it('reads side B as a pocket of its own', () => {
    const split = pocket({
      depthMode: 'floor',
      floorMm: 3,
      split: { ...line, cutDepth: 2 },
    });
    const b = splitSideB(split);
    expect(b.cutDepth).toBe(2);
    expect(b.depthMode).toBeUndefined();
    expect(b.floorMm).toBeUndefined();
  });

  it('holds side B to its own floor while side A keeps a fixed depth', () => {
    const split = pocket({
      cutDepth: 4,
      split: { ...line, cutDepth: 1, depthMode: 'floor', floorMm: 8 },
    });
    const short = withResolvedCutoutDepths(bin({ cutouts: [split] }));
    const tall = withResolvedCutoutDepths({ ...short, height: 5 });
    expect(short.cutouts[0].split?.cutDepth).toBe(13);
    expect(tall.cutouts[0].split?.cutDepth).toBe(27);
    expect(tall.cutouts[0].cutDepth).toBe(4);
  });

  it('leaves a settled split by reference', () => {
    const settled = withResolvedCutoutDepths(
      bin({
        cutouts: [pocket({ split: { ...line, cutDepth: 1, depthMode: 'floor', floorMm: 8 } })],
      })
    );
    expect(withResolvedCutoutDepths(settled)).toBe(settled);
  });
});

describe('throughBlockedReason', () => {
  const taper = { enabled: true, profile: 'chamfer' as const, bandHeight: 8 };
  const blocked: readonly [string, Partial<Cutout>, Partial<BinParams>, string][] = [
    ['a group member', { groupId: 'g' }, {}, 'group'],
    ['a leaning pocket', { leanDeg: 20 }, {}, 'tilt'],
    [
      'a pocket beside a tapered wall',
      {},
      {
        overhang: {
          left: 6,
          right: 6,
          front: 0,
          back: 0,
          taper: { ...taper, left: 6, right: 6, front: 0, back: 0 },
        },
      },
      'taper',
    ],
    ['a pocket over detachable feet', {}, { base: { ...SOLID, feet: 'detachable' } }, 'feet'],
    [
      'a Nesting body',
      {},
      {
        base: { ...SOLID, style: 'lid', trayBottom: { ...DEFAULT_TRAY_BOTTOM, floorAtBed: true } },
      },
      'nesting',
    ],
    [
      'a Nesting body with a raised floor',
      {},
      {
        base: { ...SOLID, style: 'lid', trayBottom: { ...DEFAULT_TRAY_BOTTOM, floorAtBed: false } },
      },
      'nesting',
    ],
  ];

  it('allows a plain pocket', () => {
    expect(throughBlockedReason(pocket(), bin())).toBeNull();
    expect(isThroughCut(pocket({ depthMode: 'through' }), bin())).toBe(true);
  });

  it.each(blocked)('refuses %s, and the generator does not cut it through', (_n, c, p, reason) => {
    expect(throughBlockedReason(pocket(c), bin(p))).toBe(reason);
    expect(isThroughCut(pocket({ ...c, depthMode: 'through' }), bin(p))).toBe(false);
  });

  it('is not a through cut unless the mode says so', () => {
    expect(isThroughCut(pocket(), bin())).toBe(false);
  });
});
