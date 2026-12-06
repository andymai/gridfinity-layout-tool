import { describe, expect, it } from 'vitest';
import { normalizeDrawerOutline } from '@/shared/utils/drawerOutline';
import { createTestLayout } from '@/test/testUtils';
import { readMyBaseplateData } from '../contract/designReader';
import { summarizeBaseplate } from './baseplateSummary';
import { readStoredBaseplate } from './storedBaseplate';

const DAY = Date.UTC(2026, 10, 3, 12);
const layout = createTestLayout({ name: 'Bench drawer' });

describe('readStoredBaseplate', () => {
  it('gives the baseplate that the app shows for the layout', () => {
    const output = readStoredBaseplate({ id: 'a', modifiedAt: DAY, layout });
    const data = readMyBaseplateData.parse(output.data);
    expect(data.baseplate).toEqual(summarizeBaseplate(layout));
    expect(data.baseplate).toMatchObject({
      layout: 'Bench drawer',
      grid: { width: layout.drawer.width, depth: layout.drawer.depth },
    });
    expect(output.content).toContain('Baseplate of the layout "Bench drawer"');
  });

  it('clips an outline that reaches past the drawer, as the app does on load', () => {
    const w = layout.drawer.width * layout.gridUnitMm;
    const d = layout.drawer.depth * layout.gridUnitMm;
    const past = {
      ...layout,
      drawer: {
        ...layout.drawer,
        outline: {
          vertices: [
            { x: 0, y: 0 },
            { x: w + 400, y: 0 },
            { x: w + 400, y: d / 2 },
            { x: w / 2, y: d / 2 },
            { x: w / 2, y: d },
            { x: 0, y: d },
          ],
        },
      },
    };
    const plate = readStoredBaseplate({ id: 'a', modifiedAt: DAY, layout: past }).data?.baseplate;
    expect(plate).toEqual(summarizeBaseplate(normalizeDrawerOutline(past)));
    expect(plate?.plateMm).not.toEqual(summarizeBaseplate(past).plateMm);
  });

  it('holds stored baseplate settings to the limits of the app', () => {
    const output = readStoredBaseplate({
      id: 'a',
      modifiedAt: DAY,
      layout: { ...layout, baseplateParams: { paddingLeft: 1e12, magnetDiameter: -4 } },
    });
    const plate = readMyBaseplateData.parse(output.data).baseplate;
    expect(plate?.plateMm.width).toBeLessThan(100_000);
    expect(plate?.settings.magnetDiameter).toBeGreaterThan(0);
  });

  it.each([
    ['an id that the account does not have', null],
    ['a value that is no layout', { id: 'x', modifiedAt: DAY, layout: 'text' }],
    [
      'a layout outside the limits of the app',
      { id: 'x', modifiedAt: DAY, layout: { ...layout, drawer: { ...layout.drawer, width: 1e9 } } },
    ],
    [
      'a pitch over the limits of the result',
      { id: 'x', modifiedAt: DAY, layout: { ...layout, gridUnitMm: 1e9 } },
    ],
  ])('gives null for %s', (_name, stored) => {
    const output = readStoredBaseplate(stored);
    expect(output.data).toEqual({ baseplate: null });
    expect(output.content).toContain('list_my_layouts');
    expect(output.content).not.toContain('open');
  });
});
