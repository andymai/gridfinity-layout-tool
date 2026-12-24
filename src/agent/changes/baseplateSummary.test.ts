import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { DrawerOutline, Layout } from '@/core/types';
import { gridUnits, mm } from '@/core/types';
import { LOW_PROFILE_BAND_CUT_MM } from '@/shared/printSettings/gridfinityGeometry';
import { drawerFrameShiftLimits } from '@/shared/utils/outlineFrame';
import { createTestLayout } from '@/test/testUtils';
import { formatReadMyBaseplate, myBaseplateData } from '../contract/designReader';
import { summarizeBaseplate } from './baseplateSummary';

const L_SHAPE: DrawerOutline = {
  vertices: [
    { x: 0, y: 0 },
    { x: 420, y: 0 },
    { x: 420, y: 168 },
    { x: 210, y: 168 },
    { x: 210, y: 336 },
    { x: 0, y: 336 },
  ],
  authoring: { kind: 'pen' },
};

const shaped = (shift: { gridShiftX?: number; gridShiftY?: number } = {}): Layout =>
  createTestLayout({
    drawer: {
      ...createTestLayout().drawer,
      width: gridUnits(10),
      depth: gridUnits(8),
      outline: L_SHAPE,
      ...(shift.gridShiftX === undefined ? {} : { gridShiftX: mm(shift.gridShiftX) }),
      ...(shift.gridShiftY === undefined ? {} : { gridShiftY: mm(shift.gridShiftY) }),
    },
  });

describe('summarizeBaseplate grid shift', () => {
  it('reports the shift of a shaped drawer, its range from the frame, and its sign', () => {
    const layout = shaped({ gridShiftX: 3, gridShiftY: 2 });
    const limits = drawerFrameShiftLimits(
      layout.drawer,
      DEFAULT_BASEPLATE_PARAMS,
      layout.gridUnitMm
    );
    const plate = myBaseplateData.parse(summarizeBaseplate(layout));
    expect(plate.gridShift).toMatchObject({
      gridShiftX: 3,
      gridShiftY: 2,
      limitMm: { x: limits.x, y: limits.y },
    });
    expect(plate.gridShift?.marginsMm).toBeDefined();
    const text = formatReadMyBaseplate({ baseplate: plate });
    expect(text).toContain('gridShiftX +3 mm, gridShiftY +2 mm');
    expect(text).toContain('Room between the grid and the outer edges of the drawer shape');
    expect(text).toContain(`gridShiftY from -${limits.y} to ${limits.y} mm`);
    expect(text).toContain('A positive gridShiftX moves the grid to the right');
    expect(text).toContain('a positive gridShiftY moves it to the back');
  });

  it('reads an absent shift as 0 in a shaped drawer', () => {
    const plate = summarizeBaseplate(shaped());
    expect(plate.gridShift).toMatchObject({
      gridShiftX: 0,
      gridShiftY: 0,
      limitMm: { x: 21, y: 21 },
    });
    expect(formatReadMyBaseplate({ baseplate: plate })).toContain(
      'gridShiftX 0 mm, gridShiftY 0 mm'
    );
  });

  it('says nothing of a shift in a rectangle drawer', () => {
    const plate = summarizeBaseplate(
      createTestLayout({ drawer: { ...createTestLayout().drawer, gridShiftX: mm(3) } })
    );
    expect(plate).not.toHaveProperty('gridShift');
    expect(formatReadMyBaseplate({ baseplate: plate })).not.toContain('gridShift');
  });

  it('says nothing of a shift when the plate does not sync with the layout', () => {
    const plate = summarizeBaseplate({
      ...shaped({ gridShiftX: 3 }),
      baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, syncWithLayout: false },
    });
    expect(plate).not.toHaveProperty('gridShift');
    expect(formatReadMyBaseplate({ baseplate: plate })).not.toContain('gridShift');
  });
});

describe('summarizeBaseplate low-profile base', () => {
  it('reports a low-profile base and what it does', () => {
    const plate = myBaseplateData.parse(
      summarizeBaseplate(createTestLayout({ lowProfileBase: true }))
    );
    expect(plate.lowProfileBase).toBe(true);
    const text = formatReadMyBaseplate({ baseplate: plate });
    expect(text).toContain(
      `Low-profile base: on. The baseplate is ${LOW_PROFILE_BAND_CUT_MM} mm lower, and each bin with Gridfinity feet gains ${LOW_PROFILE_BAND_CUT_MM} mm of room inside at the same height. A bin with a flat or lid base gains nothing.`
    );
    expect(text).toContain('Standard bins still fit');
  });

  it('says nothing of a low-profile base when it is off', () => {
    const plate = summarizeBaseplate(createTestLayout());
    expect(plate).not.toHaveProperty('lowProfileBase');
    expect(formatReadMyBaseplate({ baseplate: plate })).not.toContain('Low-profile');
  });
});
