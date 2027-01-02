// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { measureVolume, unwrap } from 'brepjs';
import { DEFAULT_BIN_PARAMS } from '@/shared/constants/bin';
import { DEFAULT_TRAY_BOTTOM } from '@/shared/types/bin';
import type { BaseConfig, BinParams, OverhangConfig, PullTabWall } from '@/shared/types/bin';
import { DEFAULT_PULL_TAB } from '@/shared/utils/pullTabPlan';
import { estimatePrint } from '@/features/bin-designer/utils/printEstimates';
import { initBrepjs } from './__kernel-tests__/wasmInit';
import { clearAllCaches, getLastSolid } from './shapeCache';
import type * as BinExporterModule from './binExporter';
import type * as FeetModule from './detachableFeetOrchestrator';

let exportBin: typeof BinExporterModule.exportBin;
let buildAssembledFeetSolids: typeof FeetModule.buildAssembledFeetSolids;

beforeAll(async () => {
  await initBrepjs();
  exportBin = (await import('./binExporter')).exportBin;
  buildAssembledFeetSolids = (await import('./detachableFeetOrchestrator'))
    .buildAssembledFeetSolids;
}, 30000);

const MAX_RESIDUAL = 0.005;
/** For a part that the estimate prices by a fitted or simplified term. */
const MAX_SIMPLIFIED_RESIDUAL = 0.015;

const P = DEFAULT_BIN_PARAMS;
const SPREAD = { left: 21, right: 10, front: 5, back: 0, feet: false };
const WITH_FEET = { ...SPREAD, feet: true };
const TAPER = { enabled: true, profile: 'chamfer' as const, bandHeight: 12 };
const L_SHAPE: BinParams['cellMask'] = {
  cols: 4,
  rows: 4,
  cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0],
};

const on = (base: Partial<BaseConfig>, rest: Partial<BinParams> = {}): BinParams => ({
  ...P,
  width: 2,
  depth: 2,
  height: 4,
  ...rest,
  base: { ...P.base, ...base },
});

const grid = (
  cols: number,
  rows: number,
  rest: Partial<BinParams['compartments']> = {}
): Pick<BinParams, 'compartments'> => ({
  compartments: {
    cols,
    rows,
    thickness: 1.2,
    cells: Array.from({ length: cols * rows }, (_, i) => i),
    ...rest,
  },
});

/** Every wall runs from the grid's footprint out to a rim `flare` wider, over the band's height. */
const flared = (
  flare: number,
  band: Pick<NonNullable<OverhangConfig['taper']>, 'profile' | 'bandHeight'>
): Partial<BinParams> => {
  const sides = { left: flare, right: flare, front: flare, back: flare };
  return { overhang: { ...sides, taper: { enabled: true, ...band, ...sides } } };
};

/** A tray that stands in the lip of the bin below. Deep magnets, or a short unit, take its floor below the skirt. */
const nesting = (
  heightUnitMm: number,
  magnetDepth: number | null,
  rest: Partial<BinParams> = {}
): BinParams =>
  on(
    {
      style: 'lid',
      solid: rest.style === 'solid',
      trayBottom: {
        ...DEFAULT_TRAY_BOTTOM,
        attachment: magnetDepth === null ? 'friction' : 'magnetic',
        floorAtBed: true,
      },
    },
    {
      height: 12,
      heightUnitMm,
      lid: { ...P.lid, retentionMagnet: { ...P.lid.retentionMagnet, depth: magnetDepth ?? 2 } },
      ...rest,
    }
  );

const leaning = (flare: number): Partial<BinParams> =>
  flared(flare, { profile: 'draft', bandHeight: 200 });

async function printedVolume(params: BinParams): Promise<number> {
  clearAllCaches();
  await exportBin(params, 'stl');
  const body = getLastSolid();
  if (!body) throw new Error('export left no solid');
  const feet = buildAssembledFeetSolids(params) ?? [];
  try {
    return [body, ...feet].reduce((sum, solid) => sum + unwrap(measureVolume(solid)), 0);
  } finally {
    for (const foot of feet) foot.delete();
  }
}

async function residual(params: BinParams): Promise<number> {
  const actual = await printedVolume(params);
  return Math.abs(estimatePrint(params).volumeMm3 - actual) / actual;
}

describe('print estimate against the exported solid', () => {
  const underside = { lightweight: true, lightweightMode: 'underside' } as const;
  const honeycomb = { enabled: true, pattern: 'honeycomb' } as const;
  const magnets = { style: 'magnet' } as const;
  const both = { style: 'magnet_and_screw' } as const;
  const moved = { compartmentA: 0, compartmentB: 1, offsetStart: -15, offsetEnd: 15 };
  const level = { compartmentA: 0, compartmentB: 1, offsetStart: 0, offsetEnd: 0 };
  const angled = { ...level, offsetStart: -30, offsetEnd: 30 };
  const bothAngled = (offset: number): Pick<BinParams, 'compartments'> =>
    grid(2, 2, {
      dividerOverrides: [1, 2].map((compartmentB) => ({
        compartmentA: 0,
        compartmentB,
        offsetStart: -offset,
        offsetEnd: offset,
      })),
    });
  const turned = [
    { compartmentA: 0, compartmentB: 1, offsetStart: -30, offsetEnd: 0 },
    { compartmentA: 2, compartmentB: 3, offsetStart: 0, offsetEnd: 30 },
    { compartmentA: 0, compartmentB: 2, offsetStart: -30, offsetEnd: 0 },
    { compartmentA: 1, compartmentB: 3, offsetStart: 0, offsetEnd: 30 },
  ];
  const apart = [
    { compartmentA: 0, compartmentB: 2, offsetStart: 20, offsetEnd: 20 },
    { compartmentA: 2, compartmentB: 3, offsetStart: 20, offsetEnd: 20 },
  ];
  // The cavity of a 2x2 bin is 81.1 mm across, so dividers at this offset never meet.
  const parallel = 81.1 / 4;
  it.each<[string, BinParams]>([
    ['a standard base', on({})],
    ['half sockets', on({ halfSockets: true })],
    ['half a foot at both ends', on({ footLatticeX: 'half' })],
    ['a fractional size', on({}, { width: 1.5, depth: 0.5 })],
    ['another pitch on each axis', on({}, { gridUnitMm: 30, gridUnitMmY: 55 })],
    ['a low-profile base', on({ lowProfile: true })],
    [
      'feet smaller than their taper',
      on({}, { width: 4, depth: 4, gridUnitMm: 8, gridUnitMmY: 8 }),
    ],
    ['a custom shape', on({}, { cellMask: L_SHAPE })],
    [
      'a custom shape with an overhang',
      on({}, { cellMask: L_SHAPE, overhang: { ...SPREAD, customShape: true } }),
    ],
    ['a custom shape with a collar', on({}, { cellMask: L_SHAPE, extraWallHeightMm: 10 })],
    ['a lightweight base', on({ lightweight: true })],
    ['a lightweight base under a 0.6mm wall', on({ lightweight: true }, { wallThickness: 0.6 })],
    ['a lightweight base on half sockets', on({ lightweight: true, halfSockets: true })],
    ['a lightweight base under a custom shape', on({ lightweight: true }, { cellMask: L_SHAPE })],
    ['a lightweight base under a solid bin', on({ lightweight: true, solid: true })],
    ['an underside relief', on(underside)],
    ['an underside relief in 1.2 mm feet', on({ ...underside, footWallThickness: 1.2 })],
    ['an underside relief in 2 mm feet', on({ ...underside, footWallThickness: 2 })],
    ['an underside relief under half feet', on(underside, { width: 2.5, depth: 4.5 })],
    [
      'an underside relief under thin-walled half feet',
      on({ ...underside, footWallThickness: 1.2 }, { width: 2.5, depth: 4.5 }),
    ],
    ['an underside relief on half sockets', on({ ...underside, halfSockets: true })],
    [
      'an underside relief in feet too small for its ribs',
      on({ ...underside, halfSockets: true }, { gridUnitMm: 22, gridUnitMmY: 22 }),
    ],
    ['a spacer', on({ lightweight: true, spacer: true })],
    ['dividers', on({}, grid(4, 4, { thickness: 3 }))],
    ['dividers shorter than the bin', on({}, grid(2, 2, { dividerHeight: 10 }))],
    ['an angled divider', on({}, grid(2, 1, { thickness: 4, dividerOverrides: [angled] }))],
    [
      'an angled divider shorter than the bin',
      on({}, grid(2, 1, { thickness: 4, dividerHeight: 15, dividerOverrides: [angled] })),
    ],
    [
      'a divider that leans',
      on({}, grid(2, 1, { thickness: 4, dividerOverrides: [{ ...level, rakeDeg: 35 }] })),
    ],
    [
      'an angled divider that leans',
      on({}, grid(2, 1, { thickness: 4, dividerOverrides: [{ ...angled, rakeDeg: 20 }] })),
    ],
    [
      'dividers that lean into each other',
      on(
        {},
        {
          width: 3,
          height: 8,
          ...grid(3, 1, {
            thickness: 4,
            dividerOverrides: [
              { ...level, rakeDeg: 24 },
              { ...level, compartmentA: 1, compartmentB: 2, rakeDeg: -24 },
            ],
          }),
        }
      ),
    ],
    ['dividers across lightweight feet', on({ lightweight: true }, grid(3, 3))],
    [
      'dividers across lightweight half feet',
      on({ lightweight: true, halfSockets: true }, grid(3, 3)),
    ],
    ['magnet holes', on(magnets)],
    ['magnet and screw holes', on(both)],
    ['magnet holes in the corners', on({ ...magnets, cornerHolesOnly: true })],
    ['magnet pads in a lightweight base', on({ ...magnets, lightweight: true })],
    ['screw pads in a lightweight base', on({ style: 'screw', lightweight: true })],
    ['pads in an underside relief', on({ ...both, ...underside })],
    ['pads in a relief in 1.2 mm feet', on({ ...both, ...underside, footWallThickness: 1.2 })],
    ['pads in half feet with a relief', on({ ...magnets, ...underside, halfSockets: true })],
    ['pads under a solid bin', on({ ...magnets, lightweight: true, solid: true })],
    ['a spacer of one unit', on({ spacer: true }, { height: 1 })],
    [
      'a spacer whose lip support starts in its floor',
      on({ spacer: true }, { width: 1, depth: 1, height: 1, heightUnitMm: 8 }),
    ],
    ['a spacer lower than its floor', on({ spacer: true }, { height: 1, heightUnitMm: 6 })],
    [
      'a spacer lower than its floor without a lip',
      on({ spacer: true, stackingLip: false }, { height: 1, heightUnitMm: 6 }),
    ],
    ['a wall lower than the floor', on({}, { height: 2, heightUnitMm: 3 })],
    ['a base alone', on({ tile: true })],
    ['a base alone without a lip', on({ tile: true, stackingLip: false })],
    ['a base alone in a custom shape', on({ tile: true }, { cellMask: L_SHAPE })],
    ['detachable feet', on({ feet: 'detachable' }, { width: 2, depth: 4 })],
    ['detachable feet in one row', on({ feet: 'detachable' }, { width: 1, depth: 4 })],
    ['low-profile detachable feet', on({ feet: 'detachable', lowProfile: true })],
    ['a floor pattern', on({}, { floorPattern: honeycomb })],
    ['an overhang', on({}, { overhang: SPREAD })],
    ['an overhang on feet', on({}, { overhang: WITH_FEET })],
    ['an overhang on half feet', on({ halfSockets: true }, { overhang: WITH_FEET })],
    ['an overhang over a low-profile base', on({ lowProfile: true }, { overhang: WITH_FEET })],
    ['an overhang beside low-profile feet', on({ lowProfile: true }, { overhang: SPREAD })],
    [
      'an overhang beside a low-profile base alone',
      on({ lowProfile: true, tile: true }, { overhang: SPREAD }),
    ],
    [
      'a tapered overhang',
      on(
        {},
        { overhang: { ...SPREAD, taper: { ...TAPER, left: 21, right: 10, front: 5, back: 0 } } }
      ),
    ],
    [
      'a short taper band under a tall wall',
      on(
        { style: 'flat' },
        { width: 1, depth: 1, height: 20, ...flared(21, { profile: 'chamfer', bandHeight: 2 }) }
      ),
    ],
    [
      'thin walls that curve out in a short band',
      on(
        { style: 'flat', stackingLip: false },
        {
          width: 1,
          depth: 1,
          height: 2,
          wallThickness: 0.4,
          ...flared(21, { profile: 'fillet', bandHeight: 2 }),
        }
      ),
    ],
    [
      'a dense grid that the leaning walls cut into',
      on({ style: 'flat' }, { width: 1, depth: 1, height: 10, ...leaning(21), ...grid(8, 8) }),
    ],
    [
      'a spacer whose cups are smaller than their taper',
      on({ spacer: true }, { width: 4, depth: 1, gridUnitMm: 8, wallThickness: 2.2 }),
    ],
    ['a tall bin with leaning walls', on({}, { width: 1, depth: 1, height: 10, ...leaning(21) })],
    ['leaning walls under a collar', on({}, { height: 8, extraWallHeightMm: 10, ...leaning(15) })],
    ['leaning walls around dividers', on({}, { height: 10, ...leaning(21), ...grid(3, 3) })],
    ['an overhang over a base alone', on({ tile: true }, { overhang: WITH_FEET })],
    [
      'an overhang over a flat floor pattern',
      on({ style: 'flat' }, { overhang: SPREAD, floorPattern: honeycomb }),
    ],
    [
      'an overhang around scoops',
      on({}, { overhang: SPREAD, scoop: { ...P.scoop, enabled: true } }),
    ],
    [
      'an overhang around a label tab',
      on({}, { overhang: SPREAD, label: { ...P.label, enabled: true } }),
    ],
    [
      'a moved divider across lightweight feet',
      on({ lightweight: true }, { depth: 1, ...grid(2, 1, { dividerOverrides: [moved] }) }),
    ],
    [
      'dividers that cross at an angle',
      on({}, { height: 10, ...grid(2, 2, { thickness: 4, dividerOverrides: turned }) }),
    ],
    [
      'low dividers across lightweight feet',
      on({ lightweight: true }, grid(3, 3, { dividerHeight: 8 })),
    ],
    [
      'a leaning divider across lightweight feet',
      on(
        { lightweight: true },
        { depth: 1, ...grid(3, 1, { dividerOverrides: [{ ...level, rakeDeg: 20 }] }) }
      ),
    ],
    [
      'dividers round a corner over lightweight feet',
      on({ lightweight: true }, { width: 1, depth: 1, ...grid(2, 2, { cells: [0, 0, 0, 1] }) }),
    ],
    ['parallel dividers across lightweight feet', on({ lightweight: true }, bothAngled(parallel))],
    [
      'dividers across lightweight feet that meet outside the bin',
      on({ lightweight: true }, bothAngled(19)),
    ],
    [
      'the walls that close the gaps between moved dividers',
      on(
        {},
        { height: 10, ...grid(2, 2, { thickness: 4, dividerHeight: 50, dividerOverrides: apart }) }
      ),
    ],
    ['magnet and screw pads in a lightweight base', on({ ...both, lightweight: true })],
    ['a nesting base', nesting(7, null)],
    ['a nesting base with magnets', nesting(7, 2)],
    ['a nesting base whose magnets reach below its skirt', nesting(5, 6)],
    ['a nesting base far below its skirt', nesting(3, 6)],
    [
      'a nesting base with magnets that meet in half a cell',
      nesting(7, 2, { width: 0.5, depth: 0.5, gridUnitMm: 35, height: 3 }),
    ],
    ['magnets as deep as a low-profile foot', on({ ...magnets, magnetDepth: 5, lowProfile: true })],
  ])('prices %s', async (_name, params) => {
    expect(await residual(params)).toBeLessThan(MAX_RESIDUAL);
  });

  // Its bosses are lost in the limit above, which counts the whole bin.
  it.each<[string, number, Partial<BinParams['lid']['retentionMagnet']>, Partial<BinParams>]>([
    ['the default magnets', 7, {}, {}],
    ['deep magnets', 3, { depth: 6 }, {}],
    ['wide magnets', 5, { diameter: 15 }, {}],
    ['magnets along the walls', 7, { edgeMagnets: 2 }, { width: 4, depth: 3 }],
    [
      'a wall magnet that only an overhang makes room for',
      7,
      { edgeMagnets: 1 },
      { width: 2, depth: 2, overhang: { left: 9, right: 9, front: 0, back: 0 } },
    ],
    ['bosses that meet in half a cell', 7, {}, { width: 0.5, depth: 0.5 }],
    ['bosses that nearly coincide', 7, {}, { width: 0.5, depth: 0.5, gridUnitMm: 32 }],
    ['corner magnets that cross over', 7, {}, { width: 0.5, depth: 0.5, gridUnitMm: 28.5 }],
    ['wall magnets that meet', 7, { edgeMagnets: 2 }, { width: 4, depth: 0.5 }],
  ])('prices a raised tray with %s to a few mm³', async (_name, heightUnitMm, magnet, rest) => {
    const retentionMagnet = { ...DEFAULT_TRAY_BOTTOM.retentionMagnet, ...magnet };
    const trayBottom = { ...DEFAULT_TRAY_BOTTOM, attachment: 'magnetic', retentionMagnet } as const;
    const params = on({ style: 'lid', trayBottom }, { heightUnitMm, ...rest });
    const error = estimatePrint(params).volumeMm3 - (await printedVolume(params));
    expect(Math.abs(error)).toBeLessThan(10);
  });

  it('takes only the pockets out of a solid nesting base', async () => {
    const [magnetic, plain] = [2, null].map((depth) => nesting(7, depth, { style: 'solid' }));
    const error =
      estimatePrint(magnetic).volumeMm3 -
      estimatePrint(plain).volumeMm3 -
      ((await printedVolume(magnetic)) - (await printedVolume(plain)));
    expect(Math.abs(error)).toBeLessThan(5);
  });

  it.each<[string, BinParams]>([
    ['a solid nesting base far below its skirt', nesting(3, 6, { style: 'solid' })],
    ['a floor pattern over a relief', on(underside, { floorPattern: honeycomb })],
    [
      'a solid bin with leaning walls under a collar',
      on({ solid: true }, { style: 'solid', height: 6, extraWallHeightMm: 15, ...leaning(15) }),
    ],
    [
      'an overhang around raised compartments',
      on(
        {},
        {
          overhang: SPREAD,
          compartments: {
            cols: 2,
            rows: 2,
            thickness: 1.2,
            cells: [0, 1, 2, 3],
            floorRaises: [8, 8, 8, 8],
          },
        }
      ),
    ],
  ])('prices %s nearly', async (_name, params) => {
    expect(await residual(params)).toBeLessThan(MAX_SIMPLIFIED_RESIDUAL);
  });

  const lowered = (
    rest: Partial<BinParams> = {},
    lowFront: Partial<NonNullable<BinParams['lowFront']>> = {},
    base: Partial<BaseConfig> = {}
  ): BinParams =>
    on(base, {
      depth: 3,
      height: 6,
      ...rest,
      lowFront: { side: 'front', heightMm: 13, angleDeg: 45, ...lowFront },
    });

  it.each<[string, BinParams]>([
    ['a low front', lowered()],
    ['a low front without a lip', lowered({}, {}, { stackingLip: false })],
    ['a low front with a gentle slope', lowered({}, { side: 'right', angleDeg: 30 })],
    ['a low front on a flat base', lowered({}, { side: 'left', heightMm: 5 }, { style: 'flat' })],
    ['a low front under a collar', lowered({ extraWallHeightMm: 10 }, { side: 'back' })],
    ['a low front beside an overhang', lowered({ overhang: SPREAD })],
    ['a low front with lanes', lowered(grid(4, 1, { thickness: 2 }))],
    ['a low front with lanes and rows', lowered(grid(3, 3), { side: 'left' })],
    [
      'a low front that shortens label tabs',
      lowered({ label: { ...P.label, enabled: true }, ...grid(2, 2) }, { side: 'right' }),
    ],
    ['a low front with scoops', lowered({ scoop: { ...P.scoop, enabled: true }, ...grid(2, 1) })],
  ])('prices %s', async (_name, params) => {
    expect(await residual(params)).toBeLessThan(MAX_RESIDUAL);
  });

  // The estimate prices a tab's fillet and a pattern's holes by a simpler shape,
  // so these are held to the same bin with four full walls.
  it.each<[string, Partial<BinParams>]>([
    [
      'the label tabs that it takes',
      { label: { ...P.label, enabled: true, edges: 'both' }, ...grid(1, 3) },
    ],
    ['a wall pattern', { wallPattern: { ...P.wallPattern, ...honeycomb }, ...grid(3, 1) }],
    [
      'a wall pattern on the dividers too',
      { wallPattern: { ...P.wallPattern, ...honeycomb, dividers: true }, ...grid(3, 1) },
    ],
  ])('prices a low front as well as full walls with %s', async (_name, rest) => {
    const params = lowered(rest);
    const full = await residual({ ...params, lowFront: undefined });
    expect(await residual(params)).toBeLessThan(Math.max(full, MAX_RESIDUAL));
  });

  it('prices dividers in the interior that a thick pull tab wall leaves', async () => {
    const pullTab = { ...DEFAULT_PULL_TAB, enabled: true, thickness: 10 };
    const bin = (cols: number): BinParams =>
      on({ lightweight: true }, { height: 8, pullTab, ...grid(cols, 1, { thickness: 4 }) });
    const added = (await printedVolume(bin(4))) - (await printedVolume(bin(1)));
    const priced = estimatePrint(bin(4)).volumeMm3 - estimatePrint(bin(1)).volumeMm3;
    expect(Math.abs(priced - added) / added).toBeLessThan(MAX_SIMPLIFIED_RESIDUAL);
  });

  it.each<[string, Pick<BinParams, 'compartments'>, PullTabWall]>([
    ['no dividers', grid(1, 1), 'front'],
    ['low dividers', grid(3, 1, { dividerHeight: 8 }), 'front'],
    ['a divider between pockets', grid(3, 1), 'center'],
    [
      'a divider beside a moved one',
      grid(2, 2, {
        cells: [0, 0, 1, 2],
        dividerOverrides: [{ compartmentA: 1, compartmentB: 2, offsetStart: 3, offsetEnd: 3 }],
      }),
      'center',
    ],
  ])('prices the ground under a thick pull tab wall: %s', async (_name, compartments, wall) => {
    const pullTab = { ...DEFAULT_PULL_TAB, enabled: true, walls: [wall], thickness: 4 };
    const bin = (lightweight: boolean): BinParams =>
      on({ lightweight }, { height: 8, pullTab, ...compartments });
    const saved = (await printedVolume(bin(false))) - (await printedVolume(bin(true)));
    const priced = estimatePrint(bin(false)).volumeMm3 - estimatePrint(bin(true)).volumeMm3;
    expect(Math.abs(priced - saved) / saved).toBeLessThan(MAX_RESIDUAL);
  });
});
