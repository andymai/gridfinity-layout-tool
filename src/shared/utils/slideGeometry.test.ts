import { describe, it, expect } from 'vitest';
import {
  resolveSlideGeometry,
  interiorRailCeiling,
  rimTrackBaseZ,
  sectionBounds,
  slideInputFromDims,
} from './slideGeometry';
import type { SlideGeometryInput } from './slideGeometry';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';

const DEFAULT_SLIDE_CONFIG = DEFAULT_BIN_PARAMS.slide;
import { GRIDFINITY_SPEC } from '@/shared/printSettings';

const LIP_HEIGHT = GRIDFINITY_SPEC.LIP_HEIGHT;
const LIP_TAPER_WIDTH = GRIDFINITY_SPEC.LIP_SMALL_TAPER + GRIDFINITY_SPEC.LIP_BIG_TAPER;
import { DEFAULT_TRAY_BOTTOM } from '@/shared/types/bin';
import type { BinParams, SlideConfig } from '@/shared/types/bin';
import type { ResolvedTaper } from '@/shared/utils/overhang';

const NOT_THICKENED = { front: 0, back: 0, left: 0, right: 0 };

/** A 3x2x6 bin at stock wall thickness. */
function input(slide: Partial<SlideConfig> = {}, over: Partial<SlideGeometryInput> = {}) {
  const wallThickness = 1.2;
  const outerW = 3 * 42 - 0.5;
  const outerD = 2 * 42 - 0.5;
  return {
    slide: { ...DEFAULT_SLIDE_CONFIG, enabled: true, ...slide },
    innerW: outerW - 2 * wallThickness,
    innerD: outerD - 2 * wallThickness,
    wallThickness,
    thickenedMm: NOT_THICKENED,
    floorMm: 1.2,
    floorCutMm: 0,
    trayRoom: {
      dividers: [],
      wallCornerMm: 2.55,
      dividerCornerMm: 0,
      cornerBehindDividerMm: 2.55,
    },
    taper: null,
    wallHeight: 42,
    collarHeight: 0,
    hasLip: true,
    gridUnitMmX: 42,
    ...over,
  } satisfies SlideGeometryInput;
}

function chamferOf(
  bandHeight: number,
  sides: Partial<Pick<ResolvedTaper, 'front' | 'back' | 'left' | 'right'>>
): ResolvedTaper {
  return { profile: 'chamfer', bandHeight, front: 0, back: 0, left: 0, right: 0, ...sides };
}

describe('slideInputFromDims', () => {
  const of = (over: Partial<BinParams>, innerD = 81.1) =>
    slideInputFromDims(
      { ...DEFAULT_BIN_PARAMS, ...over },
      {
        innerW: 81.1,
        innerD,
        wallHeight: 37,
        collarHeight: 0,
        hasLip: true,
        gridUnitMmX: 42,
      },
      false
    );
  const trayBottom = { ...DEFAULT_TRAY_BOTTOM, floorAtBed: true };
  const nesting = { ...DEFAULT_BIN_PARAMS.base, style: 'lid' as const, trayBottom };

  it('finds the dividers that stand above the rails, and not the lower ones', () => {
    const divided = (dividerHeight: number) =>
      of({
        slide: { ...DEFAULT_SLIDE_CONFIG, enabled: true, railDropMm: 21 },
        compartments: {
          ...DEFAULT_BIN_PARAMS.compartments,
          cols: 2,
          rows: 1,
          cells: [0, 1],
          dividerHeight,
        },
      }).trayRoom?.dividers;
    // The rails are 16 mm up the 37 mm walls.
    expect(divided(16)).toEqual([]);
    expect(divided(17)).toHaveLength(1);
  });

  it('looks beside the tray only when one slides inside the bin', () => {
    const room = (over: Partial<typeof DEFAULT_SLIDE_CONFIG>) =>
      of({ slide: { ...DEFAULT_SLIDE_CONFIG, ...over } }).trayRoom;
    expect(room({ enabled: true, railMount: 'interior' })).not.toBeNull();
    expect(room({ enabled: true, railMount: 'rim' })).toBeNull();
    expect(room({ enabled: false, railMount: 'interior' })).toBeNull();
  });

  it('finds no slots in a nesting base, which takes none whatever its style', () => {
    expect(of({ style: 'slotted' }).isSlotted).toBe(true);
    expect(of({ style: 'slotted', base: nesting }).isSlotted).toBe(false);
  });

  it('counts a base-only bin as solid, while it has feet to stand on', () => {
    const tile = { ...DEFAULT_BIN_PARAMS.base, tile: true };
    expect(of({}).isSolid).toBe(false);
    expect(of({ base: tile }).isSolid).toBe(true);
    expect(of({ base: { ...tile, style: 'flat' } }).isSolid).toBe(false);
  });
});

describe('interiorRailCeiling', () => {
  it('keeps a rail clear of the lip taper on a lipped bin', () => {
    // The lip reaches LIP_TAPER_WIDTH below its own base plane; a rail above
    // this either back-fills the taper or is silently thinned by it.
    expect(interiorRailCeiling(42, true)).toBe(42 - LIP_TAPER_WIDTH);
  });

  it('allows the full wall height when there is no lip', () => {
    expect(interiorRailCeiling(42, false)).toBe(42);
  });
});

describe('rimTrackBaseZ', () => {
  it('stands on the wall top when there is no lip', () => {
    expect(rimTrackBaseZ(42, 0, false)).toBe(42);
  });

  it('stands on the lip when there is one', () => {
    expect(rimTrackBaseZ(42, 0, true)).toBe(42 + LIP_HEIGHT);
  });

  it('rides the collar up', () => {
    expect(rimTrackBaseZ(42, 5, false)).toBe(47);
  });
});

describe('resolveSlideGeometry', () => {
  it('produces nothing when disabled', () => {
    const g = resolveSlideGeometry(input({ enabled: false }));
    expect(g.rails).toEqual([]);
    expect(g.tray).toBeNull();
    expect(g.rejection).toBe('disabled');
  });

  it('rejects a wall thick enough to collapse the tray in X', () => {
    // Depth alone was checked at first, so a fat wall on a narrow tray closed
    // the cavity in X and the builder returned the un-hollowed outer solid: a
    // printable block the resolver still called a tray.
    const g = resolveSlideGeometry(
      input({ trayWidthUnits: 0.5, trayWallMm: 2.4 }, { gridUnitMmX: 12 })
    );
    expect(g.rejection).toBe('tray-too-thin');
    expect(g.tray).toBeNull();
  });

  describe('interior mount', () => {
    const interior = (slide: Partial<SlideConfig> = {}) =>
      resolveSlideGeometry(input({ railMount: 'interior', ...slide }));

    it('builds one ledge on each of the front and back walls', () => {
      const g = interior();
      expect(g.rejection).toBeNull();
      expect(g.rails).toHaveLength(2);
      const [front, back] = g.rails.map(sectionBounds);
      expect(front.yMin).toBeLessThan(0);
      expect(back.yMax).toBeGreaterThan(0);
      // Mirrored about Y=0, so the tray sits level.
      expect(front.yMax - front.yMin).toBeCloseTo(back.yMax - back.yMin, 9);
      expect(front.zMin).toBeCloseTo(back.zMin, 9);
    });

    it('clamps the rail top under the lip taper even at zero drop', () => {
      const g = interior({ railDropMm: 0 });
      expect(sectionBounds(g.rails[0]).zMax).toBe(interiorRailCeiling(42, true));
    });

    it('honours a drop below that ceiling', () => {
      const g = interior({ railDropMm: 10 });
      expect(sectionBounds(g.rails[0]).zMax).toBe(32);
    });

    it('leaves the tray narrower than its track by the clearance', () => {
      // THE fit invariant. Getting this backwards binds the tray solid, and
      // no bounding-box or watertight assertion would notice.
      const slide = { railMount: 'interior' as const, clearanceMm: 0.45 };
      const g = resolveSlideGeometry(input(slide));
      const inp = input(slide);
      expect(g.tray?.depthMm).toBeCloseTo(inp.innerD - 2 * 0.45, 9);
      expect(inp.innerD - (g.tray?.depthMm ?? 0)).toBeCloseTo(2 * 0.45, 9);
    });

    it('rests the tray on the ledge', () => {
      // Clearance is a SIDE gap; vertically the tray settles onto its shelf.
      const g = interior({ clearanceMm: 0.3 });
      expect(g.tray?.restZ).toBeCloseTo(sectionBounds(g.rails[0]).zMax, 9);
    });

    it('refuses a wall that stands in at the ledge or in the way of the tray', () => {
      const atLedge = chamferOf(42, { left: 20 });
      const atTray = chamferOf(42, { front: 1 });
      expect(
        resolveSlideGeometry(input({ railMount: 'interior' }, { taper: atLedge })).rejection
      ).toBe('wall-tapers');
      expect(
        resolveSlideGeometry(input({ railMount: 'interior' }, { taper: atTray })).rejection
      ).toBe('wall-tapers');
      expect(
        resolveSlideGeometry(
          input({ railMount: 'interior' }, { taper: chamferOf(10, { front: 5, left: 5 }) })
        ).rejection
      ).toBeNull();
    });

    it('rejects a rail that would sit in the floor slab', () => {
      // A 2u-high bin with a big drop puts the ledge below the floor, which is
      // a solid block filling the cavity rather than a track.
      const g = resolveSlideGeometry(
        input({ railMount: 'interior', railDropMm: 20 }, { wallHeight: 14 })
      );
      expect(g.rejection).toBe('rail-below-floor');
      expect(g.tray).toBeNull();
    });

    it('measures the room under the rail from the floor, not from the wall thickness', () => {
      const low = { wallHeight: 14, hasLip: false };
      const slide = { railMount: 'interior' as const, railDropMm: 7 };
      expect(
        resolveSlideGeometry(input(slide, { ...low, wallThickness: 6, floorMm: 0.4 })).rejection
      ).toBeNull();
      expect(resolveSlideGeometry(input(slide, { ...low, floorMm: 3.2 })).rejection).toBe(
        'rail-below-floor'
      );
    });

    it('rejects a tray wider than the space between the side walls', () => {
      const wide = (trayWidthUnits: number, over: Partial<SlideGeometryInput> = {}) =>
        resolveSlideGeometry(input({ railMount: 'interior', trayWidthUnits }, over)).rejection;
      expect(wide(2.5)).toBeNull();
      expect(wide(3)).toBe('tray-too-wide');
      // 83.75 mm of tray in the middle of walls 84.6 mm apart, which lean in by half a millimetre.
      const square = {
        dividers: [],
        wallCornerMm: 0,
        dividerCornerMm: 0,
        cornerBehindDividerMm: 0,
      };
      const snug = { innerW: 84.6, hasLip: false, trayRoom: square };
      expect(wide(2, snug)).toBeNull();
      expect(wide(2, { ...snug, taper: chamferOf(42, { left: 1 }) })).toBe('tray-too-wide');
    });

    it('rejects a tray whose corners meet the round corners of the cavity', () => {
      const beside = (gapMm: number) =>
        resolveSlideGeometry(
          input({ railMount: 'interior', trayWidthUnits: 2 }, { innerW: 83.75 + 2 * gapMm })
        ).rejection;
      // 0.25 mm in front of the tray leaves a corner of 2.55 mm radius 1.45 mm wide there.
      expect(beside(1.4)).toBe('tray-too-wide');
      expect(beside(1.5)).toBeNull();
    });

    it('rejects a tray that a divider stands in the way of, on either side', () => {
      const slide = { railMount: 'interior' as const, trayWidthUnits: 2 };
      const between = (from: number, to: number, dividerCornerMm = 0) =>
        resolveSlideGeometry(
          input(slide, {
            trayRoom: {
              dividers: [{ from, to }],
              wallCornerMm: 2.55,
              dividerCornerMm,
              cornerBehindDividerMm: 0,
            },
          })
        ).rejection;
      // The tray reaches 41.875 mm to each side, 0.25 mm behind the front wall.
      expect(between(-0.6, 0.6)).toBe('tray-meets-divider');
      expect(between(41.8, 43)).toBe('tray-meets-divider');
      expect(between(-43, -41.8)).toBe('tray-meets-divider');
      expect(between(41.9, 43.1)).toBeNull();
      expect(between(-43.1, -41.9)).toBeNull();
      // Corners of 8 mm radius need 6.02 mm beside the tray.
      expect(between(47.6, 48.8, 8)).toBe('tray-meets-divider');
      expect(between(47.9, 49.1, 8)).toBeNull();
    });

    it('rejects a tray that meets a round corner behind a divider added beside it', () => {
      // 1.3 mm beside the tray, where a corner of 2.55 mm radius takes 1.45 mm.
      const beside = (cornerBehindDividerMm: number) =>
        resolveSlideGeometry(
          input(
            { railMount: 'interior', trayWidthUnits: 2 },
            {
              innerW: 83.75 + 2.6,
              trayRoom: {
                dividers: [
                  { from: -43.175, to: -41.975 },
                  { from: 41.975, to: 43.175 },
                ],
                wallCornerMm: 2.55,
                dividerCornerMm: 0,
                cornerBehindDividerMm,
              },
            }
          )
        ).rejection;
      expect(beside(2.55)).toBe('tray-too-wide');
      expect(beside(0)).toBeNull();
    });

    it('rejects a bin too shallow for the ledges to leave a floor', () => {
      const g = resolveSlideGeometry(
        input({ railMount: 'interior', railProtrusionMm: 6 }, { innerD: 10 })
      );
      expect(g.rejection).toBe('bin-too-shallow');
    });
  });

  describe('rim mount', () => {
    const rim = (slide: Partial<SlideConfig> = {}, over: Partial<SlideGeometryInput> = {}) =>
      resolveSlideGeometry(input({ railMount: 'rim', ...slide }, over));

    it('builds one track on each side, plus end stops', () => {
      const g = rim();
      expect(g.rejection).toBeNull();
      expect(g.rails).toHaveLength(6);
    });

    it('rests the tray on the shelf, above the lip', () => {
      const g = rim();
      const shelfTop = rimTrackBaseZ(42, 0, true) + DEFAULT_SLIDE_CONFIG.railThicknessMm;
      expect(g.tray?.restZ).toBe(shelfTop);
      // Above every wall, which is what lets it cross to a neighbouring bin.
      expect(g.tray?.restZ).toBeGreaterThan(42);
    });

    it('sinks the shelf below the nominal lip top so it welds', () => {
      // The lip's peak is filleted a little below `wallHeight + LIP_HEIGHT`, so
      // a bar starting exactly at the nominal height can float clear of it.
      const g = rim();
      expect(Math.min(...g.rails.map((r) => sectionBounds(r).zMin))).toBeLessThan(
        rimTrackBaseZ(42, 0, true)
      );
    });

    it('keeps the guide off the opening so it never overhangs', () => {
      const g = rim();
      const inp = input({ railMount: 'rim' });
      const shelfTop = rimTrackBaseZ(42, 0, true) + DEFAULT_SLIDE_CONFIG.railThicknessMm;
      const guideTop = shelfTop + DEFAULT_SLIDE_CONFIG.railThicknessMm;
      const guideEdges = g.rails
        .flatMap((rail) => rail.section)
        .filter(([, z]) => Math.abs(z - guideTop) < 1e-9)
        .map(([y]) => y)
        .sort((a, b) => a - b);
      const inner = inp.innerD / 2;
      const outer = inner + inp.wallThickness;
      expect(guideEdges).toEqual([-outer, -inner, inner, outer]);
    });

    it('reaches the outer face of a wall that a pull tab thickens inward', () => {
      const g = rim({}, { thickenedMm: { ...NOT_THICKENED, front: 2.8 } });
      const inp = input({ railMount: 'rim' });
      const outer = inp.innerD / 2 + inp.wallThickness;
      const [front, back] = g.rails.map(sectionBounds);
      expect(front.yMin).toBeCloseTo(-outer - 2.8, 9);
      expect(back.yMax).toBeCloseTo(outer, 9);
    });

    it('leaves the outer face just below the rim, whatever the wall and protrusion', () => {
      const bottomAtOuterFace = (over: Partial<SlideGeometryInput>, protrusion: number) => {
        const { section } = rim({ railProtrusionMm: protrusion }, over).rails[0];
        const outer = Math.min(...section.map(([y]) => y));
        return Math.min(...section.filter(([y]) => y === outer).map(([, z]) => z));
      };
      expect(bottomAtOuterFace({ wallThickness: 1.2 }, 2)).toBeCloseTo(
        rimTrackBaseZ(42, 0, true) - 0.5,
        9
      );
      expect(bottomAtOuterFace({ wallThickness: 2.4 }, 5)).toBeCloseTo(
        bottomAtOuterFace({ wallThickness: 1.2 }, 2),
        9
      );
    });

    it.each([2, 5, 8])(
      'stays above the underside of a short bin at a %s mm protrusion',
      (reach) => {
        const g = rim({ railProtrusionMm: reach }, { wallHeight: 3, hasLip: false });
        expect(g.rejection).toBeNull();
        expect(Math.min(...g.rails.map((r) => sectionBounds(r).zMin))).toBeGreaterThan(0);
      }
    );

    it.each([
      [2, 1.6],
      [2, 2.2],
      [1.8, 1.2],
      [4.1, 1.6],
    ])('repeats no point where a %s mm chamfer just fits', (reach, thickness) => {
      const g = rim(
        { railProtrusionMm: reach, railThicknessMm: thickness },
        { wallHeight: reach + 1, hasLip: false }
      );
      expect(g.rails).toHaveLength(6);
      for (const { section } of g.rails) {
        section.forEach(([y, z], i) => {
          const [nextY, nextZ] = section[(i + 1) % section.length];
          expect(Math.hypot(nextY - y, nextZ - z)).toBeGreaterThan(0.01);
        });
      }
    });

    it('slopes the whole shelf back to the wall over an open floor', () => {
      const g = rim({ railProtrusionMm: 2 }, { wallHeight: 2, hasLip: false, floorMm: 0 });
      expect(g.rejection).toBeNull();
      const { section } = g.rails[0];
      const wallY = -input().innerD / 2;
      const underside = section.filter(([y, z]) => y >= wallY && z <= 2 + 1e-9);
      expect(underside).toEqual([
        [wallY + 2, 2],
        [wallY, 0.5],
      ]);
    });

    it('slopes the whole shelf where the floor ends below its foot', () => {
      const thin = { wallHeight: 5.3, hasLip: false };
      const lowest = (floorMm: number) => {
        const { section } = rim({ railProtrusionMm: 6 }, { ...thin, floorMm }).rails[0];
        const foot = Math.min(...section.map(([, z]) => z));
        return section.filter(([, z]) => z === foot);
      };
      expect(lowest(0.4)).toHaveLength(1);
      expect(lowest(1.2)).toHaveLength(2);
    });

    it('refuses a shelf that would hang flat over an open floor', () => {
      const short = { wallHeight: 2, hasLip: false };
      const g = rim({ railProtrusionMm: 6 }, { ...short, floorMm: 0 });
      expect(g.rejection).toBe('rim-too-low');
      expect(g.rails).toEqual([]);
      expect(rim({ railProtrusionMm: 6 }, short).rejection).toBeNull();
      expect(rim({ railProtrusionMm: 6 }, { floorMm: 0 }).rejection).toBeNull();
    });

    it('ends the shelf above the floor that a nesting base is cut open through', () => {
      const thin = { wallHeight: 6, hasLip: false, floorMm: 2.4, floorCutMm: 2.4 };
      const { section } = rim({ railProtrusionMm: 4 }, thin).rails[0];
      const zs = section.map(([, z]) => z);
      expect(Math.min(...zs)).toBeCloseTo(2.9, 9);
      expect(zs.filter((z) => z === Math.min(...zs))).toHaveLength(1);
      expect(rim({ railProtrusionMm: 6 }, thin).rejection).toBe('rim-too-low');
      expect(rim({ railProtrusionMm: 6 }, { ...thin, floorCutMm: 0 }).rejection).toBeNull();
    });

    it('refuses a bin with no wall to weld the shelf to', () => {
      expect(rim({}, { wallHeight: 0, hasLip: false }).rejection).toBe('rim-too-low');
    });

    it('refuses a wall that stands in at the foot of the shelf', () => {
      const wall = { wallHeight: 21, hasLip: false };
      const onFront = { ...wall, taper: chamferOf(21, { front: 10 }) };
      const onLeft = { ...wall, taper: chamferOf(21, { left: 10 }) };
      expect(rim({}, onFront).rejection).toBe('wall-tapers');
      expect(rim({}, onLeft).rejection).toBe('wall-tapers');
    });

    it('keeps the rails over a taper that ends below the shelf', () => {
      const taper = chamferOf(15, { front: 10, left: 10 });
      const g = rim({}, { wallHeight: 21, hasLip: false, taper });
      expect(g.rejection).toBeNull();
    });

    it.each([
      ['both side walls', { left: 2.8, right: 2.8 }],
      ['the left wall', { left: 2.8, right: 0 }],
      ['the right wall', { left: 0, right: 2.8 }],
    ])('runs as far along the bin where a pull tab thickens %s', (_name, sides) => {
      const plain = rim();
      const { innerW } = input();
      const g = rim(
        {},
        {
          innerW: innerW - sides.left - sides.right,
          thickenedMm: { ...NOT_THICKENED, ...sides },
        }
      );
      const cavityCenter = (sides.left - sides.right) / 2;
      expect(g.rails).toHaveLength(plain.rails.length);
      g.rails.forEach((rail, i) => {
        expect(rail.xMin + cavityCenter).toBeCloseTo(plain.rails[i].xMin, 9);
        expect(rail.xMax + cavityCenter).toBeCloseTo(plain.rails[i].xMax, 9);
      });
    });

    it('stops the bars short of the corner arcs', () => {
      const g = rim();
      const inp = input({ railMount: 'rim' });
      expect(g.rails[0].xMax).toBeCloseTo(inp.innerW / 2 + inp.wallThickness - 3.75, 9);
    });

    it('sizes the tray from grid units, not from the host bin', () => {
      // This is what makes the multi-bin case work: a tray wider than its host
      // is the whole point, so nothing may clamp it to the bin.
      const wide = rim({ trayWidthUnits: 6 });
      const inp = input({ railMount: 'rim' });
      expect(wide.tray?.widthMm).toBeGreaterThan(inp.innerW + 2 * inp.wallThickness);
      expect(wide.tray?.widthMm).toBeCloseTo(6 * 42 - DEFAULT_SLIDE_CONFIG.clearanceMm, 9);
    });

    it('rejects a tray width that collapses to nothing', () => {
      const g = rim({ trayWidthUnits: 0.5 }, { gridUnitMmX: 2 });
      expect(g.rejection).toBe('bin-too-narrow');
    });
  });

  describe('clearance default', () => {
    it('matches the per-side gap Gridfinity itself uses', () => {
      // 41.5mm foot in a 42mm cell is 0.5mm total, so 0.25mm per side. A
      // printer calibrated to seat bins in a baseplate needs no retuning, and
      // the earlier 0.45 was nearly double this and would have rattled.
      expect(DEFAULT_SLIDE_CONFIG.clearanceMm).toBe(0.25);
    });

    it('holds the gap on each side, not across the pair', () => {
      // The total is TWICE the parameter. Reading it as a total is how the
      // shared CLEARANCE (0.5mm, measured across a whole cell) would double if
      // it were borrowed here.
      const g = resolveSlideGeometry(input({ railMount: 'interior', clearanceMm: 0.25 }));
      const inp = input({ railMount: 'interior' });
      expect(g.tray).not.toBeNull();
      if (!g.tray) return;
      expect(inp.innerD - g.tray.depthMm).toBeCloseTo(0.5, 9);
    });
  });

  describe('style and shape gates', () => {
    it('rejects a solid bin: no cavity for a tray', () => {
      const g = resolveSlideGeometry({ ...input(), isSolid: true });
      expect(g.rejection).toBe('no-cavity');
      expect(g.rails).toEqual([]);
    });

    it('rejects a slotted bin: divider slots share the rail walls', () => {
      const g = resolveSlideGeometry({ ...input(), isSlotted: true });
      expect(g.rejection).toBe('slot-conflict');
    });

    it('rejects a custom-shape bin explicitly rather than silently', () => {
      // The pipeline already filters builders without supportsCellMask, so this
      // exists so the panel can SAY why nothing appeared.
      const g = resolveSlideGeometry({ ...input(), isPolygon: true });
      expect(g.rejection).toBe('unsupported-shape');
    });
  });

  describe('end stops', () => {
    it('caps a rim track at both ends', () => {
      // Rim rails deliberately run the bin's full length so a neighbour's track
      // continues them, which is also what lets a tray keep going past the last
      // bin. Interior needs none: the bin's own side walls bound the travel.
      const g = resolveSlideGeometry(input({ railMount: 'rim' }));
      const shelfTop = rimTrackBaseZ(42, 0, true) + DEFAULT_SLIDE_CONFIG.railThicknessMm;
      const guideTop = shelfTop + DEFAULT_SLIDE_CONFIG.railThicknessMm;
      // Stops rise above the shelf but stop short of the guides, and they bite
      // down into the shelf so the fuse has a volume to merge rather than a
      // coplanar face.
      const stops = g.rails
        .map(sectionBounds)
        .filter((b) => b.zMax > shelfTop + 1e-9 && b.zMax < guideTop - 1e-9);
      expect(stops).toHaveLength(4);
      for (const stop of stops) expect(stop.zMin).toBeLessThan(shelfTop);
    });

    it('leaves an interior track uncapped', () => {
      const g = resolveSlideGeometry(input({ railMount: 'interior' }));
      expect(g.rails).toHaveLength(2);
    });

    it('never lets a stop outgrow the track it sits on', () => {
      // A tiny bin would otherwise get stops longer than the rail.
      const g = resolveSlideGeometry(input({ railMount: 'rim' }, { innerW: 39.6 }));
      for (const rail of g.rails) {
        expect(rail.xMax - rail.xMin).toBeGreaterThan(0);
        expect(rail.xMax).toBeLessThanOrEqual(42 / 2 - 3.75 + 1e-9);
      }
    });
  });

  describe('bearing (both mounts)', () => {
    // The invariant that the first `rim` design violated: its strips sat
    // OUTBOARD of the tray, so the tray was narrower than the opening, rested
    // on nothing and dropped onto the lip's taper. Every structural assertion
    // passed. This is the check that catches it, and it is deliberately
    // written against both mounts so neither can drift.
    for (const railMount of ['interior', 'rim'] as const) {
      it(`carries the tray on real material (${railMount})`, () => {
        const slide = { railMount, railProtrusionMm: 2, clearanceMm: 0.25 };
        const g = resolveSlideGeometry(input(slide));
        const tray = g.tray;
        expect(tray).not.toBeNull();
        if (!tray) return;
        const trayHalf = tray.depthMm / 2;
        const shelfEdges = g.rails
          .flatMap((rail) => rail.section)
          .filter(([, z]) => Math.abs(z - tray.restZ) < 1e-6)
          .map(([y]) => Math.abs(y));
        expect(shelfEdges.length).toBeGreaterThan(0);
        const reach = Math.min(...shelfEdges);
        expect(trayHalf - reach).toBeCloseTo(2 - 0.25, 9);
        expect(trayHalf).toBeGreaterThan(reach);
      });
    }

    it('rejects a shelf that reaches in less than the clearance', () => {
      // Held back by the clearance, the tray would pass straight by such a
      // shelf and fall through.
      const g = resolveSlideGeometry(input({ railProtrusionMm: 0.8, clearanceMm: 1.5 }));
      expect(g.rejection).toBe('no-bearing');
      expect(g.tray).toBeNull();
    });
  });

  describe('tray vertical extent', () => {
    it('rejects rather than half-building on a bin too short for the default drop', () => {
      // The default sinks the tray ~21mm, which a 3u bin (21mm of wall) cannot
      // give. Rejecting is the safe outcome, but it is SILENT: the panel has to
      // surface `rejection`, or the user enables the feature and nothing
      // appears. Pinned so that stays a known behaviour rather than a surprise.
      const g = resolveSlideGeometry(input({ railMount: 'interior' }, { wallHeight: 21 }));
      expect(g.rejection).toBe('rail-below-floor');
      expect(g.rails).toEqual([]);
      expect(g.tray).toBeNull();
    });

    it('keeps the default interior tray inside the bin', () => {
      // The shipped default used to leave the tray standing ~18mm proud of the
      // rim, which breaks stacking and looks like a bug.
      const g = resolveSlideGeometry(input({ railMount: 'interior' }));
      const top = (g.tray?.restZ ?? 0) + (g.tray?.heightMm ?? 0);
      expect(top).toBeLessThanOrEqual(42);
    });
  });
});
