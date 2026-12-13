import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { DrawerOutline, Layout } from '@/core/types';
import { gridUnits, mm } from '@/core/types';
import { LOW_PROFILE_BAND_CUT_MM } from '@/shared/printSettings/gridfinityGeometry';
import { drawerFrameShiftLimits } from '@/shared/utils/outlineFrame';
import { createTestLayout } from '@/test/testUtils';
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
    expect(data.gridShift).toEqual({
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
