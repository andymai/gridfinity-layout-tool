import { describe, it, expect, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  buildBlockerReason,
  fixableIdsFor,
  lidValueSummary,
  railSummary,
} from './useLidSection.helpers';
import { useLidSection } from './useLidSection';
import { useDesignerStore } from '@/features/bin-designer/store';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants';
import { DEFAULT_LID_SLIDE_CONFIG } from '@/features/bin-designer/types/lid';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { slideLidFillOffsetMm } from '@/shared/utils/slideLidPlanForParams';
import { resolveLidInputs } from '@/shared/utils/lidInputs';
import { DEFAULT_LID_CONFIG } from '@/features/bin-designer/types';
import type { LidCompatibilityId, LidCompatibilityIssue } from '@/shared/utils/lidCompatibility';
import type { useTranslation } from '@/i18n';

// Identity translator: returns the key so assertions can pin the chosen branch.
const t: ReturnType<typeof useTranslation> = (key: string) => key;

describe('railSummary', () => {
  const summaryOf = (
    params: Partial<BinParams>,
    lid: Partial<BinParams['lid']> = {}
  ): ReturnType<typeof railSummary> =>
    railSummary(
      resolveLidInputs({
        ...DEFAULT_BIN_PARAMS,
        height: 6,
        ...params,
        lid: {
          ...DEFAULT_LID_CONFIG,
          enabled: true,
          attachment: 'clickRails',
          clickRails: { front: true, back: true, left: true, right: true },
          clickRailCoverage: 100,
          ...lid,
        },
      })
    );

  it('lists the length of each rail, longest first', () => {
    expect(summaryOf({ width: 2, depth: 3 })).toEqual({ count: 4, lengths: [118, 118, 76, 76] });
  });

  it('counts only the walls whose rail is on', () => {
    const clickRails = { front: true, back: false, left: false, right: false };
    expect(summaryOf({ width: 2, depth: 3 }, { clickRails })).toEqual({ count: 1, lengths: [76] });
  });

  it('is empty when every rail is too short to build', () => {
    expect(summaryOf({ width: 1, depth: 1 }, { clickRailCoverage: 5 })).toEqual({
      count: 0,
      lengths: [],
    });
  });

  it('gives the range of a custom shape', () => {
    const cells = new Array<0 | 1>(16).fill(1);
    for (const index of [10, 11, 14, 15]) cells[index] = 0;
    const { count, lengths, polygonRange } = summaryOf({
      width: 2,
      depth: 2,
      cellMask: { cols: 4, rows: 4, cells },
    });
    expect(count).toBeGreaterThan(4);
    expect(polygonRange).toEqual({ min: lengths[count - 1], max: lengths[0] });
  });
});

describe('lidValueSummary', () => {
  it('maps friction attachment to the friction key', () => {
    expect(lidValueSummary({ ...DEFAULT_LID_CONFIG, attachment: 'friction' }, t)).toBe(
      'binDesigner.lid.summaryFriction'
    );
  });

  it('maps magnetic attachment to the magnetic key', () => {
    expect(lidValueSummary({ ...DEFAULT_LID_CONFIG, attachment: 'magnetic' }, t)).toBe(
      'binDesigner.lid.summaryMagnetic'
    );
  });

  it('names the magnet of a magnetic lid, not its hole, with two decimals', () => {
    const withParams: ReturnType<typeof useTranslation> = (key: string, params) =>
      `${key} ${JSON.stringify(params)}`;
    const lid = {
      ...DEFAULT_LID_CONFIG,
      attachment: 'magnetic' as const,
      retentionMagnet: { ...DEFAULT_LID_CONFIG.retentionMagnet, diameter: 6.85 },
    };
    expect(lidValueSummary(lid, withParams)).toBe(
      'binDesigner.lid.summaryMagnetic {"diameter":"6.35","depth":"2.0"}'
    );
  });

  it('reports no rails when a click-rail lid has every side off', () => {
    const lid = {
      ...DEFAULT_LID_CONFIG,
      attachment: 'clickRails' as const,
      clickRails: { front: false, back: false, left: false, right: false },
    };
    expect(lidValueSummary(lid, t)).toBe('binDesigner.lid.summaryNoRails');
  });

  it('reports partial rails for a click-rail lid with some sides off', () => {
    const lid = {
      ...DEFAULT_LID_CONFIG,
      attachment: 'clickRails' as const,
      clickRails: { front: true, back: true, left: false, right: false },
    };
    expect(lidValueSummary(lid, t)).toBe('binDesigner.lid.summaryPartialRails');
  });

  it('reports full coverage for a click-rail lid with every side on', () => {
    const lid = {
      ...DEFAULT_LID_CONFIG,
      attachment: 'clickRails' as const,
    };
    expect(lidValueSummary(lid, t)).toBe('binDesigner.lid.summary');
  });
});

describe('buildBlockerReason', () => {
  const issue = (id: LidCompatibilityIssue['id']): LidCompatibilityIssue => ({
    id,
    severity: 'blocker',
  });

  it('returns null when there are no blockers', () => {
    expect(buildBlockerReason([], t)).toBeNull();
  });

  it('returns the single-blocker key for exactly one blocker', () => {
    expect(buildBlockerReason([issue('wallCutouts')], t)).toBe(
      'binDesigner.lid.compat.disabledOne'
    );
  });

  it('states the slant rather than a fix for a slanted bin', () => {
    expect(buildBlockerReason([issue('slanted')], t)).toBe('binDesigner.lid.compat.slanted');
  });

  it('returns the many-blockers key for multiple blockers', () => {
    expect(buildBlockerReason([issue('wallCutouts'), issue('handles')], t)).toBe(
      'binDesigner.lid.compat.disabledMany'
    );
  });
});

describe('fixableIdsFor', () => {
  /** A 1x2x5 solid bin filled to the rim, with one pocket `cutDepth` deep. */
  const solidWithPocket = (cutDepth: number, pocket: Partial<Cutout> = {}): BinParams => ({
    ...DEFAULT_BIN_PARAMS,
    width: 1,
    depth: 2,
    height: 5,
    style: 'solid',
    base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
    cutouts: [
      {
        id: 'pocket',
        shape: 'circle',
        x: 5,
        y: 25,
        width: 20,
        depth: 20,
        cutDepth,
        rotation: 0,
        cornerRadius: 0,
        label: '',
        groupId: null,
        ...pocket,
      },
    ],
    lid: {
      ...DEFAULT_BIN_PARAMS.lid,
      enabled: true,
      attachment: 'slide',
      slide: DEFAULT_LID_SLIDE_CONFIG,
    },
  });

  it('offers to lower the fill when every pocket keeps its depth', () => {
    expect(fixableIdsFor(solidWithPocket(10)).has('slideFillTooHigh')).toBe(true);
  });

  it('withholds the fill fix when it would leave a pocket short of its depth', () => {
    const ids = fixableIdsFor(solidWithPocket(25));
    expect(ids.has('slideFillTooHigh')).toBe(false);
    expect(ids.has('slideFlushNeedsNoLip')).toBe(true);
  });

  // The fix lowers the fill to 21.75mm. A mesh imprint sunk past it would
  // reach into the socket, whose feet leave seams open under the body.
  it.each<[string, Partial<Cutout>, number, number]>([
    ['a mesh imprint', { shape: 'mesh' }, 25, 20],
    ['a pocket hanging off the board', { x: -10 }, 25, 10],
    // A 45° lean tips the far end of a 40mm-long floor 14.1mm lower: 20mm
    // drawn reaches 28.3mm, 8mm only 19.8mm.
    ['a leaned pocket', { x: -1, width: 20, depth: 40, leanDeg: 45 }, 20, 8],
    // Clearance grows the profile before the lean: 20.5mm drawn reaches 21.6mm
    // on the nominal 20mm circle, 22.3mm on the cleared 22mm one.
    [
      'a leaned pocket with insertion clearance',
      { shape: 'circle', clearance: 2, leanDeg: 45 },
      20.5,
      18,
    ],
    // A path is offset by its clearance on every edge: 19mm drawn reaches
    // 21.2mm on a 22mm profile, 21.9mm on the 24mm one the worker cuts.
    [
      'a leaned path with insertion clearance',
      {
        shape: 'path',
        clearance: 2,
        leanDeg: 45,
        path: [
          { x: 5, y: 25, handleIn: null, handleOut: null, symmetric: false },
          { x: 25, y: 25, handleIn: null, handleOut: null, symmetric: false },
          { x: 25, y: 45, handleIn: null, handleOut: null, symmetric: false },
          { x: 5, y: 45, handleIn: null, handleOut: null, symmetric: false },
        ],
      },
      19,
      16,
    ],
    // Every copy is clamped to the fill at its drawn depth, whatever the lean:
    // these 10mm copies tip only to 21.2mm, inside the lowered fill, but 25mm
    // drawn still loses 3.25mm.
    [
      'a leaned repeat',
      {
        width: 10,
        depth: 10,
        leanDeg: 45,
        array: {
          mode: 'grid',
          cols: 1,
          rows: 2,
          pitchX: 0,
          pitchY: 55,
          count: 1,
          radius: 0,
          startAngle: 0,
          rotateToCenter: false,
        },
      },
      25,
      15,
    ],
  ])('withholds the fill fix only when it would cut %s short', (_, pocket, deep, kept) => {
    expect(fixableIdsFor(solidWithPocket(deep, pocket)).has('slideFillTooHigh')).toBe(false);
    expect(fixableIdsFor(solidWithPocket(kept, pocket)).has('slideFillTooHigh')).toBe(true);
  });

  it('measures a leaned path by the mitered outline the worker cuts', () => {
    // A 20mm triangle pointing at -Y: its 2mm clearance miters the tip out to
    // 14.5mm from the centre, so 18mm drawn reaches 23mm, past the fill.
    const triangle = (cutDepth: number): BinParams =>
      solidWithPocket(cutDepth, {
        shape: 'path',
        clearance: 2,
        leanDeg: 45,
        path: [
          { x: 15, y: 25, handleIn: null, handleOut: null, symmetric: false },
          { x: 25, y: 45, handleIn: null, handleOut: null, symmetric: false },
          { x: 5, y: 45, handleIn: null, handleOut: null, symmetric: false },
        ],
      });
    expect(fixableIdsFor(triangle(18)).has('slideFillTooHigh')).toBe(false);
    expect(fixableIdsFor(triangle(12)).has('slideFillTooHigh')).toBe(true);
  });

  it('tips the end of a path the lean lowers, not the farther one', () => {
    // Leaned the other way, the triangle's 12mm flat end goes down instead of
    // its 14.5mm tip: 18mm drawn reaches 21.2mm, inside the lowered fill.
    const flipped = solidWithPocket(18, {
      shape: 'path',
      clearance: 2,
      leanDeg: -45,
      path: [
        { x: 15, y: 25, handleIn: null, handleOut: null, symmetric: false },
        { x: 25, y: 45, handleIn: null, handleOut: null, symmetric: false },
        { x: 5, y: 45, handleIn: null, handleOut: null, symmetric: false },
      ],
    });
    expect(fixableIdsFor(flipped).has('slideFillTooHigh')).toBe(true);
  });

  it('tips a leaned chamfer’s wider rim as well as the floor', () => {
    // A 6x24mm triangle's 5mm chamfer miters its tip out, and leaned 45° the
    // rim sinks 22.6mm against the floor's 15.6mm.
    const narrow = (chamferWidth: number): BinParams =>
      solidWithPocket(10, {
        shape: 'path',
        x: 5,
        y: 25,
        width: 6,
        depth: 24,
        leanDeg: 45,
        chamferWidth,
        path: [
          { x: 8, y: 25, handleIn: null, handleOut: null, symmetric: false },
          { x: 11, y: 49, handleIn: null, handleOut: null, symmetric: false },
          { x: 5, y: 49, handleIn: null, handleOut: null, symmetric: false },
        ],
      });
    expect(fixableIdsFor(narrow(5)).has('slideFillTooHigh')).toBe(false);
    expect(fixableIdsFor(narrow(0)).has('slideFillTooHigh')).toBe(true);
  });

  /** `inner` with a level `outerDepth`-deep pocket around its mouth. */
  const withFloor = (inner: BinParams, outerDepth: number): BinParams => {
    const outer: Cutout = {
      id: 'outer',
      shape: 'rectangle',
      x: 0,
      y: 15,
      width: 39,
      depth: 50,
      cutDepth: outerDepth,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
    };
    return { ...inner, cutouts: [outer, ...inner.cutouts] };
  };

  it('counts no flare where the worker has no room for one', () => {
    // 15mm down a 45° axis is 21.2mm, past the 20mm pocket's floor, so the
    // worker cuts no flare there and the floor's 21.2mm is the whole reach.
    const inner = solidWithPocket(20, { leanDeg: 45, chamferWidth: 6 });
    expect(fixableIdsFor(withFloor(inner, 15)).has('slideFillTooHigh')).toBe(true);
  });

  it('tips a path’s flare at a shallower pocket’s floor from that floor', () => {
    // The triangle's 2mm chamfer miters its tip 20mm out. On the surface the
    // rim reaches 14.1mm and the floor 19.8mm, but a flare at an 8mm floor
    // reaches 22.1mm; at a 5mm floor, 19.1mm.
    const inner = solidWithPocket(16, {
      shape: 'path',
      x: 5,
      y: 25,
      width: 6,
      depth: 24,
      leanDeg: 45,
      chamferWidth: 2,
      path: [
        { x: 8, y: 25, handleIn: null, handleOut: null, symmetric: false },
        { x: 11, y: 49, handleIn: null, handleOut: null, symmetric: false },
        { x: 5, y: 49, handleIn: null, handleOut: null, symmetric: false },
      ],
    });
    expect(fixableIdsFor(inner).has('slideFillTooHigh')).toBe(true);
    expect(fixableIdsFor(withFloor(inner, 8)).has('slideFillTooHigh')).toBe(false);
    expect(fixableIdsFor(withFloor(inner, 5)).has('slideFillTooHigh')).toBe(true);
  });

  it('finds a floor a mitered, leaned path flares onto from a distance', () => {
    // A 5mm clearance miters the triangle's tip 32mm out and the 2mm chamfer's
    // rim 40mm; leaned 30°, its flare reaches a 2mm-deep pocket 34mm away and
    // sinks 22mm, where on its own the pocket reaches 20.3mm.
    const flaring = (floorDepth: number): BinParams => {
      const inner = solidWithPocket(5, {
        shape: 'path',
        x: 5,
        y: 25,
        width: 6,
        depth: 24,
        clearance: 5,
        chamferWidth: 2,
        leanDeg: 30,
        path: [
          { x: 8, y: 25, handleIn: null, handleOut: null, symmetric: false },
          { x: 11, y: 49, handleIn: null, handleOut: null, symmetric: false },
          { x: 5, y: 49, handleIn: null, handleOut: null, symmetric: false },
        ],
      });
      const floor: Cutout = {
        ...inner.cutouts[0],
        id: 'floor',
        shape: 'rectangle',
        x: 5,
        y: 0,
        width: 6,
        depth: 6,
        cutDepth: floorDepth,
        clearance: 0,
        chamferWidth: 0,
        leanDeg: 0,
        path: undefined,
      };
      return { ...inner, cutouts: [floor, ...inner.cutouts] };
    };
    expect(fixableIdsFor(flaring(2)).has('slideFillTooHigh')).toBe(false);
    // Deeper than the path, it is no floor for the path to open onto.
    expect(fixableIdsFor(flaring(6)).has('slideFillTooHigh')).toBe(true);
    // Across a 2x2 bin the outlines never meet, so the worker cuts no flare.
    const distant = flaring(2);
    const far: BinParams = {
      ...distant,
      width: 2,
      cutouts: distant.cutouts.map((c) => (c.id === 'floor' ? { ...c, x: 50, y: 34 } : c)),
    };
    expect(fixableIdsFor(far).has('slideFillTooHigh')).toBe(true);
  });

  it('withholds the fill fix when the lowered fill would sit under the floor', () => {
    // A 1U flat bin with no lip lowers its fill to 1mm, under its 1.2mm floor,
    // which would seal even a 0.5mm pocket cut from that plane.
    const shallow = (cutouts: number): BinParams => {
      const params = solidWithPocket(0.5);
      return {
        ...params,
        height: 1,
        base: { ...params.base, style: 'flat', stackingLip: false },
        cutouts: params.cutouts.slice(0, cutouts),
      };
    };
    expect(slideLidFillOffsetMm(shallow(1))).toBe(6);
    expect(fixableIdsFor(shallow(1)).has('slideFillTooHigh')).toBe(false);
    expect(fixableIdsFor(shallow(0)).has('slideFillTooHigh')).toBe(true);
    // A mesh imprint cuts the finished bin, through that floor.
    const mesh: BinParams = {
      ...shallow(1),
      cutouts: shallow(1).cutouts.map((c) => ({ ...c, shape: 'mesh' as const })),
    };
    expect(fixableIdsFor(mesh).has('slideFillTooHigh')).toBe(true);
  });

  it('tips a leaned floor along the tilt axis only', () => {
    // 15mm drawn across a 39mm-wide, 10mm-deep pocket reaches 14.1mm; reading
    // the width as the tilted span would put it at 24.4mm.
    const wide = solidWithPocket(15, { x: 0, width: 39, depth: 10, leanDeg: 45 });
    expect(fixableIdsFor(wide).has('slideFillTooHigh')).toBe(true);
  });

  it('withholds the fill fix on a tapered bin, whose wall narrows with depth', () => {
    const tapered: BinParams = {
      ...solidWithPocket(5),
      overhang: {
        enabled: true,
        left: 10,
        right: 0,
        front: 0,
        back: 0,
        taper: {
          enabled: true,
          profile: 'chamfer',
          bandHeight: 20,
          left: 10,
          right: 0,
          front: 0,
          back: 0,
        },
      },
    };
    expect(fixableIdsFor(tapered).has('slideFillTooHigh')).toBe(false);
  });
});

describe('the Fix button', () => {
  const { base, lid, walls, handles, wallPattern, dividerPieces } = DEFAULT_BIN_PARAMS;
  /** A bin where every fix has something to change. */
  const everyConflict: BinParams = {
    ...DEFAULT_BIN_PARAMS,
    width: 1,
    depth: 2,
    height: 5,
    style: 'solid',
    base: { ...base, solid: true, stackingLip: true },
    walls: { ...walls, enabled: true },
    handles: { ...handles, enabled: true },
    wallPattern: { ...wallPattern, enabled: true },
    dividerPieces: { ...dividerPieces, height: 40 },
    lid: {
      ...lid,
      enabled: true,
      attachment: 'slide',
      stackableTop: true,
      slide: DEFAULT_LID_SLIDE_CONFIG,
    },
  };

  const FIXES: readonly (readonly [LidCompatibilityId, (p: BinParams) => unknown, unknown])[] = [
    ['wallCutouts', (p) => p.walls.enabled, false],
    ['wallCutoutsAllSides', (p) => p.walls.enabled, false],
    ['wallPattern', (p) => p.wallPattern.enabled, false],
    ['handles', (p) => p.handles.enabled, false],
    ['handlesAllSides', (p) => p.handles.enabled, false],
    ['tallDividerPieces', (p) => p.dividerPieces.height, 'auto'],
    ['slideFlushNeedsNoLip', (p) => p.base.stackingLip, false],
    ['slideSlotConflict', (p) => p.style, 'standard'],
    ['slideFillTooHigh', (p) => p.cutoutConfig.topOffset, slideLidFillOffsetMm(everyConflict)],
    ['hingeStackableTop', (p) => p.lid.stackableTop, false],
    ['thickWalls', (p) => p.wallThickness, 2.6],
  ];

  beforeEach(() => {
    useDesignerStore.setState(useDesignerStore.getInitialState());
  });

  const fix = (id: LidCompatibilityId): BinParams => {
    useDesignerStore.setState({ params: everyConflict });
    const { result } = renderHook(() => useLidSection());
    act(() => result.current.handlers.fixIssue(id));
    return useDesignerStore.getState().params;
  };

  it('is offered for exactly the issues that have a fix', () => {
    expect([...fixableIdsFor(DEFAULT_BIN_PARAMS)].sort()).toEqual(FIXES.map(([id]) => id).sort());
  });

  it.each(FIXES)('changes the design for %s', (id, read, fixed) => {
    expect(read(everyConflict)).not.toEqual(fixed);
    expect(read(fix(id))).toEqual(fixed);
  });

  it('changes nothing for an issue that has no fix', () => {
    expect(fix('labelTabs')).toBe(everyConflict);
  });
});
