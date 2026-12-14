import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { DrawerOutline, Layout } from '@/core/types';
import { gridUnits, mm } from '@/core/types';
import { LOW_PROFILE_BAND_CUT_MM } from '@/shared/printSettings/gridfinityGeometry';
import { drawerFrameShiftLimits } from '@/shared/utils/outlineFrame';
import { createTestLayout } from '@/test/testUtils';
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
