import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { STAGING_ID } from '@/core/constants';
import type { Bin, DrawerOutline, Layout } from '@/core/types';
import { binId, designId, gridUnits, heightUnits, mm } from '@/core/types';
import { LOW_PROFILE_BAND_CUT_MM } from '@/shared/printSettings/gridfinityGeometry';
import { registerLinkedSlantResolver } from '@/shared/utils/linkedDesignFacts';
import { drawerFrameShiftLimits } from '@/shared/utils/outlineFrame';
import { OUTLINE_POINTS_MAX } from '@/shared/utils/outlinePoints';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { formatGridShift, gridShiftData } from '../contract/gridShift';
import { formatMyLayout, myLayoutData } from '../contract/reader';
import { summarizeLayout } from './layoutSummary';

// An L that is wider than its 4 x 3 cells, so the shift reaches past half a pitch.
const OVERSIZE_L: DrawerOutline = {
  vertices: [
    { x: 0, y: 0 },
    { x: 217, y: 0 },
    { x: 217, y: 63 },
    { x: 100, y: 63 },
    { x: 100, y: 126 },
    { x: 0, y: 126 },
  ],
  authoring: { kind: 'pen' },
};

const shaped = (shift: { gridShiftX?: number; gridShiftY?: number } = {}): Layout =>
  createTestLayout({
    drawer: {
      width: gridUnits(4),
      depth: gridUnits(3),
      height: createTestLayout().drawer.height,
      outline: OVERSIZE_L,
      ...(shift.gridShiftX === undefined ? {} : { gridShiftX: mm(shift.gridShiftX) }),
      ...(shift.gridShiftY === undefined ? {} : { gridShiftY: mm(shift.gridShiftY) }),
    },
  });

describe('summarizeLayout drawer shape', () => {
  const shapeLine = 'Drawer shape, its corners in mm';
  const missingLine = 'This read does not hold the corners';

  it('gives the corners of a shaped drawer', () => {
    const data = myLayoutData.parse(summarizeLayout(shaped()));
    expect(data.outline).toEqual(OVERSIZE_L.vertices);
    const text = formatMyLayout(data);
    expect(text).toContain(`${shapeLine} from the front left`);
    expect(text).toContain('{"x":217,"y":63}');
    expect(text).not.toContain(missingLine);
  });

  it('says that corners are missing when the shape has more than a read carries', () => {
    const sides = OUTLINE_POINTS_MAX + 1;
    const vertices = Array.from({ length: sides }, (_, i) => ({
      x: 80 + 60 * Math.cos((2 * Math.PI * i) / sides),
      y: 62 + 60 * Math.sin((2 * Math.PI * i) / sides),
    }));
    const layout = shaped();
    const data = summarizeLayout({
      ...layout,
      drawer: { ...layout.drawer, outline: { vertices } },
    });
    expect(myLayoutData.parse(data).outline).toBeUndefined();
    expect(formatMyLayout(data)).toContain(missingLine);
    expect(formatMyLayout(data)).not.toContain(shapeLine);
  });

  it('says nothing about the shape of a rectangle', () => {
    const text = formatMyLayout(summarizeLayout(createTestLayout()));
    expect(text).not.toContain(shapeLine);
    expect(text).not.toContain(missingLine);
  });
});

describe('summarizeLayout grid shift', () => {
  it('reports the shift of a shaped drawer, its range from the frame, and its sign', () => {
    const layout = shaped({ gridShiftX: 3, gridShiftY: -1.5 });
    const limits = drawerFrameShiftLimits(layout.drawer, layout.baseplateParams, 42);
    expect(limits.x).toBeGreaterThan(21);
    const data = myLayoutData.parse(summarizeLayout(layout));
    expect(data.gridShift).toMatchObject({
      gridShiftX: 3,
      gridShiftY: -1.5,
      limitMm: { x: limits.x, y: limits.y },
    });
    const text = formatMyLayout(data);
    expect(text).toContain('gridShiftX +3 mm, gridShiftY -1.5 mm');
    expect(text).toContain(`gridShiftX can go from -${limits.x} to ${limits.x} mm`);
    expect(text).toContain('A positive gridShiftX moves the grid to the right');
    expect(text).toContain('a positive gridShiftY moves it to the back');
  });

  it('gives the room between the grid and the shape on each side, and the shift that centers it', () => {
    const at = (gridShiftX: number) => {
      const shift = summarizeLayout(shaped({ gridShiftX })).gridShift;
      if (shift?.marginsMm === undefined || shift.centeredMm === undefined) {
        throw new Error('no margins');
      }
      return { margins: shift.marginsMm, centered: shift.centeredMm };
    };
    const start = at(0);
    // The L is 217 x 126 mm around 4 x 3 cells of 42 mm.
    expect(start.margins.left + start.margins.right).toBeCloseTo(217 - 168, 6);
    expect(start.margins.front + start.margins.back).toBeCloseTo(0, 6);
    expect(at(3).margins.left).toBeCloseTo(start.margins.left + 3, 6);
    expect(at(3).margins.right).toBeCloseTo(start.margins.right - 3, 6);
    const centered = at(start.centered.x).margins;
    expect(centered.left).toBeCloseTo(centered.right, 1);
    expect(centered.left).toBeCloseTo(24.5, 1);

    const text = formatMyLayout(summarizeLayout(shaped()));
    expect(text).toContain(
      `left ${start.margins.left} mm, right ${start.margins.right} mm, front 0 mm and back 0 mm`
    );
    expect(text).toContain(`gridShiftX ${start.centered.x} and gridShiftY 0 center the grid`);
  });

  it('keeps the centering shift within its range when the range is not a tenth of a mm', () => {
    const base = createTestLayout();
    const narrow: DrawerOutline = {
      vertices: [
        { x: 30, y: 0 },
        { x: 157.5, y: 0 },
        { x: 157.5, y: 170 },
        { x: 30, y: 170 },
      ],
      authoring: { kind: 'pen' },
    };
    const shift = summarizeLayout({
      ...base,
      gridUnitMm: mm(42.5),
      drawer: { ...base.drawer, width: gridUnits(4), depth: gridUnits(4), outline: narrow },
    }).gridShift;
    expect(shift?.limitMm.x).toBe(21.25);
    expect(shift?.centeredMm?.x).toBe(21.25);
  });

  it('takes a read without the margins, from a tab that loaded before them', () => {
    const data = gridShiftData.parse({ gridShiftX: 0, gridShiftY: 0, limitMm: { x: 21, y: 21 } });
    expect(formatGridShift(data)).not.toContain('Room between');
  });

  it('reads an absent shift as 0 in a shaped drawer', () => {
    const data = summarizeLayout(shaped());
    expect(data.gridShift).toMatchObject({ gridShiftX: 0, gridShiftY: 0 });
    expect(formatMyLayout(data)).toContain('gridShiftX 0 mm, gridShiftY 0 mm');
  });

  it('says nothing of a shift in a rectangle drawer', () => {
    const layout = createTestLayout({
      drawer: { ...createTestLayout().drawer, gridShiftX: mm(3) },
    });
    const data = summarizeLayout(layout);
    expect(data).not.toHaveProperty('gridShift');
    expect(formatMyLayout(data)).not.toContain('gridShift');
  });

  it('says nothing of a shift when the plate does not sync with the layout', () => {
    const layout: Layout = {
      ...shaped({ gridShiftX: 3 }),
      baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, syncWithLayout: false },
    };
    const data = summarizeLayout(layout);
    expect(data).not.toHaveProperty('gridShift');
    expect(formatMyLayout(data)).not.toContain('gridShift');
  });
});

describe('summarizeLayout low-profile base', () => {
  it('reports a low-profile base and what it does', () => {
    const data = myLayoutData.parse(summarizeLayout(createTestLayout({ lowProfileBase: true })));
    expect(data.lowProfileBase).toBe(true);
    const text = formatMyLayout(data);
    expect(text).toContain(
      `Low-profile base: on. The baseplate is ${LOW_PROFILE_BAND_CUT_MM} mm lower, and each bin with Gridfinity feet gains ${LOW_PROFILE_BAND_CUT_MM} mm of room inside at the same height. A bin with a flat or lid base gains nothing.`
    );
    expect(text).toContain('Standard bins still fit');
  });

  it('says nothing of a low-profile base when it is off', () => {
    const data = summarizeLayout(createTestLayout());
    expect(data).not.toHaveProperty('lowProfileBase');
    expect(formatMyLayout(data)).not.toContain('Low-profile');
  });
});

describe('summarizeLayout half units', () => {
  const grid = (width: number, depth: number, edges: Partial<Layout['drawer']> = {}): Layout =>
    createTestLayout({
      drawer: {
        ...createTestLayout().drawer,
        width: gridUnits(width),
        depth: gridUnits(depth),
        ...edges,
      },
    });

  it('names the side and the span of the half column and the half row, from the front-left corner', () => {
    const right = myLayoutData.parse(summarizeLayout(grid(9.5, 4.5)));
    expect(right.halfUnits).toEqual({ column: 'right', row: 'back' });
    const text = formatMyLayout(right);
    expect(text).toContain('The half column is on the right, from x 9 to 9.5.');
    expect(text).toContain('The half row is at the back, from y 4 to 4.5.');

    const left = summarizeLayout(
      grid(9.5, 4.5, { fractionalEdgeX: 'start', fractionalEdgeY: 'start' })
    );
    expect(left.halfUnits).toEqual({ column: 'left', row: 'front' });
    expect(formatMyLayout(left)).toContain(
      'The half column is on the left, from x 0 to 0.5, so the whole columns start at x 0.5.'
    );
    expect(formatMyLayout(left)).toContain(
      'The half row is at the front, from y 0 to 0.5, so the whole rows start at y 0.5.'
    );
    expect(formatMyLayout(left)).toContain('setHalfUnitEdge');
  });

  it('names only the axis that ends in a half unit, and nothing on a whole grid', () => {
    expect(summarizeLayout(grid(9.5, 4)).halfUnits).toEqual({ column: 'right' });
    const whole = summarizeLayout(grid(9, 4));
    expect(whole).not.toHaveProperty('halfUnits');
    expect(formatMyLayout(whole)).not.toContain('half column');
  });
});

describe('summarizeLayout drawer margin', () => {
  it('names the padding on each edge, and the margin and taper of each bin', () => {
    const layout = createTestLayout({
      baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(0), paddingFront: mm(6) },
      bins: [
        createTestBin({ id: binId('m'), label: 'Wide', extendToMargin: true }),
        createTestBin({
          id: binId('t'),
          label: 'Leaned',
          x: gridUnits(3),
          extendToMargin: true,
          marginTaper: { profile: 'chamfer', bandHeight: 14, enabled: true, flare: 4 },
        }),
        createTestBin({
          id: binId('d'),
          label: 'Draft',
          x: gridUnits(6),
          extendToMargin: true,
          marginTaper: { profile: 'draft', bandHeight: 0, enabled: true, angleDeg: 3 },
        }),
        createTestBin({
          id: binId('i'),
          label: 'Inside',
          x: gridUnits(4),
          y: gridUnits(3),
          extendToMargin: true,
        }),
        createTestBin({
          id: binId('f'),
          label: 'Fitted',
          x: gridUnits(2),
          extendToMargin: true,
          overhang: { left: 0, right: 3, front: 0, back: 0 },
        }),
        createTestBin({
          id: binId('u'),
          label: 'Unpadded',
          y: gridUnits(3),
          extendToMargin: true,
        }),
        createTestBin({
          id: binId('l'),
          label: 'Leans',
          y: gridUnits(5),
          extendToMargin: true,
          marginTaper: { profile: 'chamfer', bandHeight: 14, enabled: true, flare: 4 },
        }),
        createTestBin({
          id: binId('z'),
          label: 'Dormant',
          x: gridUnits(9),
          marginTaper: { profile: 'chamfer', bandHeight: 14, enabled: true, flare: 4 },
        }),
        createTestBin({
          id: binId('o'),
          label: 'Off',
          x: gridUnits(8),
          marginTaper: { profile: 'chamfer', bandHeight: 14, enabled: false },
        }),
      ],
    });
    const data = myLayoutData.parse(summarizeLayout(layout));
    expect(data.marginMm).toEqual({ front: 6 });
    const flared = { extend: true, taper: { profile: 'chamfer', bandHeight: 14, flare: 4 } };
    expect(Object.fromEntries(data.bins.map((bin) => [bin.label, bin.margin]))).toEqual({
      Wide: { extend: true },
      Leaned: flared,
      Draft: { extend: true, taper: { profile: 'draft', angleDeg: 3 } },
      Off: undefined,
      Inside: undefined,
      Fitted: undefined,
      Unpadded: undefined,
      Leans: flared,
      Dormant: undefined,
    });
    const text = formatMyLayout(data);
    expect(text).toContain('Drawer margin, the baseplate padding past the grid: front 6 mm.');
    // The MCP read shares this text, and its ops take no margin fields.
    expect(text).not.toContain('extendToMargin');
    expect(text).toContain(
      ', extends into the drawer margin, outer wall taper: chamfer 14 mm high, flare 4 mm.'
    );
    expect(text).toContain(', outer wall taper: draft at 3 degrees.');
  });

  it('says nothing of a margin with no padding and no bin that extends', () => {
    const data = summarizeLayout(createTestLayout({ bins: [createTestBin()] }));
    expect(data).not.toHaveProperty('marginMm');
    expect(data.bins[0]).not.toHaveProperty('margin');
    expect(formatMyLayout(data)).not.toContain('margin');
  });
});

describe('summarizeLayout outside size', () => {
  const base = createTestLayout();
  const layout = createTestLayout({
    drawer: { ...base.drawer, width: gridUnits(8.5) },
    baseplateParams: {
      ...DEFAULT_BASEPLATE_PARAMS,
      paddingLeft: mm(10.5),
      paddingRight: mm(10.5),
    },
    bins: [
      createTestBin({
        id: binId('wide'),
        label: 'Wide',
        width: gridUnits(8.5),
        depth: gridUnits(3),
        extendToMargin: true,
      }),
      createTestBin({
        id: binId('lean'),
        label: 'Lean',
        x: gridUnits(1),
        y: gridUnits(3),
        width: gridUnits(2),
        depth: gridUnits(1),
        height: heightUnits(3),
        slant: { angleDeg: 20, side: 'back' },
      }),
      createTestBin({ id: binId('plain'), label: 'Plain', x: gridUnits(4), y: gridUnits(3) }),
    ],
  });

  it('gives the size in mm of a bin that reaches past its cells, and of no other', () => {
    const data = myLayoutData.parse(summarizeLayout(layout));
    expect(Object.fromEntries(data.bins.map((bin) => [bin.label, bin.outsideMm]))).toEqual({
      Wide: { width: 378, depth: 126 },
      Lean: { width: 84, depth: 47.9, atTop: true },
      Plain: undefined,
    });
    expect(data.bins.find((bin) => bin.label === 'Plain')).not.toHaveProperty('outsideMm');

    const lines = formatMyLayout(data).split('\n');
    const lineOf = (label: string) => lines.find((line) => line.startsWith(`- "${label}"`));
    expect(lineOf('Wide')).toContain(
      ', outside size 378 x 126 mm, extends into the drawer margin.'
    );
    expect(lineOf('Lean')).toContain(', leans, outside size 84 x 47.9 mm at the top.');
    expect(lineOf('Plain')).not.toContain('mm');
  });

  describe('of a linked bin', () => {
    const [wide] = layout.bins;
    const linked = { ...layout, bins: [{ ...wide, linkedDesignId: designId('d1') }] };
    const outside = () => myLayoutData.parse(summarizeLayout(linked)).bins[0].outsideMm;

    beforeEach(() => {
      resetAllStores();
    });

    afterEach(() => {
      registerLinkedSlantResolver(null);
    });

    it('is left out where no design facts are registered, as on the docs pages', () => {
      expect(outside()).toBeUndefined();
    });

    it('follows the kind of the design, and is there for a design that the app does not know', () => {
      registerLinkedSlantResolver(() => ({ kind: 'importedMesh' }));
      expect(outside()).toBeUndefined();
      registerLinkedSlantResolver(() => ({}));
      expect(outside()).toEqual({ width: 378, depth: 126 });
      registerLinkedSlantResolver(() => undefined);
      expect(outside()).toEqual({ width: 378, depth: 126 });
    });
  });
});

describe('summarizeLayout custom shapes', () => {
  // A 2x2 L, half-turned: the empty 1x1 unit is at its front left.
  const cellMask = {
    cols: 4,
    rows: 4,
    cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] as (0 | 1)[],
  };
  const layout = createTestLayout({
    bins: [
      createTestBin({
        id: binId('l'),
        label: 'L',
        x: gridUnits(2),
        y: gridUnits(1),
        width: gridUnits(2),
        depth: gridUnits(2),
        cellMask,
        halfTurned: true,
      }),
      createTestBin({ id: binId('box'), label: 'Box', x: gridUnits(0), y: gridUnits(0) }),
    ],
  });

  it('names the parts that a shaped bin covers, in drawer units, and nothing for a rectangle', () => {
    const data = myLayoutData.parse(summarizeLayout(layout));
    const shapedBin = data.bins.find((bin) => bin.id === 'l');
    const box = data.bins.find((bin) => bin.id === 'box');
    expect(shapedBin?.shape).toEqual([
      { x: 3, y: 1, width: 1, depth: 1 },
      { x: 2, y: 2, width: 2, depth: 1 },
    ]);
    expect(box).not.toHaveProperty('shape');
    expect(formatMyLayout(data)).toContain(
      'Custom shape: it covers only 1 x 1 at 3,1, 2 x 1 at 2,2. Other bins can stand in the rest of its rectangle.'
    );
  });

  it('reads a bin with a damaged shape as a rectangle', () => {
    const damaged = createTestLayout({
      bins: [
        createTestBin({
          id: binId('bad'),
          width: gridUnits(2),
          depth: gridUnits(2),
          cellMask: 'L' as unknown as Bin['cellMask'],
        }),
      ],
    });
    const data = myLayoutData.parse(summarizeLayout(damaged));
    expect(data.bins[0]).not.toHaveProperty('shape');
  });

  it('lists at most the limit of parts, and counts the rest', () => {
    // A 16x2 comb: eight 1x1 teeth at the back on a 16x1 spine, nine parts.
    const comb = { cols: 32, rows: 4, cells: [] as (0 | 1)[] };
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 32; c++) comb.cells.push(r < 2 || Math.floor(c / 2) % 2 === 0 ? 1 : 0);
    }
    const data = myLayoutData.parse(
      summarizeLayout(
        createTestLayout({
          bins: [
            createTestBin({
              id: binId('comb'),
              width: gridUnits(16),
              depth: gridUnits(2),
              cellMask: comb,
            }),
          ],
        })
      )
    );
    expect(data.bins[0].shape).toHaveLength(8);
    expect(data.bins[0].moreShape).toBe(1);
    const text = formatMyLayout(data);
    expect(text).toContain(
      ', and 1 more part that this read leaves out. Take no cell of its rectangle as free.'
    );
    expect(text).not.toContain('Other bins can stand in the rest of its rectangle');
  });
});

it('marks each bin with a locked size, in the drawer and in the stash', () => {
  const layout = createTestLayout({
    bins: [
      createTestBin({ id: binId('a'), label: 'Pliers', locked: true }),
      createTestBin({ id: binId('b'), label: 'Glue', x: gridUnits(3), locked: false }),
      createTestBin({ id: binId('c'), label: 'Case', layerId: STAGING_ID, locked: true }),
    ],
  });
  const data = myLayoutData.parse(summarizeLayout(layout));
  expect(data.bins.map(({ label, locked }) => [label, locked])).toEqual([
    ['Pliers', true],
    ['Glue', undefined],
  ]);
  const text = formatMyLayout(data);
  expect(text).toMatch(/"Pliers".*u, size locked, layer 1/);
  expect(text).toMatch(/In the stash: "Case" \(.*, size locked\)/);
  expect(text.match(/size locked/g)).toHaveLength(2);
});
