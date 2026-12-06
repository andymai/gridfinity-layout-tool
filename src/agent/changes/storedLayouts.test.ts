import { describe, expect, it } from 'vitest';
import { STAGING_ID } from '@/core/constants';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { myLayoutsData, readMyLayoutData } from '../contract/reader';
import { summarizeLayout } from './layoutSummary';
import { listStoredLayouts, readStoredLayout } from './storedLayouts';

const DAY = Date.UTC(2026, 10, 3, 12);
const layout = createTestLayout({ name: 'Bench drawer' });
const layer = layout.layers[0].id;
const withBins = {
  ...layout,
  bins: [
    createTestBin({ layerId: layer, label: 'Screws' }),
    createTestBin({ layerId: STAGING_ID, label: 'Spare' }),
  ],
};

describe('listStoredLayouts', () => {
  it('lists the newest first, with the bins that are on a layer', () => {
    const output = listStoredLayouts(7, [
      { id: 'old', modifiedAt: DAY - 1000, layout },
      { id: 'new', modifiedAt: DAY, layout: withBins },
    ]);
    const data = myLayoutsData.parse(output.data);
    expect(data.total).toBe(7);
    expect(data.layouts.map((one) => one.id)).toEqual(['new', 'old']);
    expect(data.layouts[0]).toMatchObject({
      name: 'Bench drawer',
      active: false,
      grid: { width: 10, depth: 8, height: 12 },
      bins: 1,
      layers: layout.layers.length,
      modified: '2026-11-03',
    });
    expect(output.content).toContain('"Bench drawer"');
  });

  it('leaves out a stored value that is not a layout, and still counts it', () => {
    const output = listStoredLayouts(3, [
      { id: 'good', modifiedAt: DAY, layout },
      { id: 'text', modifiedAt: DAY, layout: 'not a layout' },
      {
        id: 'huge',
        modifiedAt: DAY,
        layout: { ...layout, drawer: { width: 1e9, depth: 1, height: 1 } },
      },
    ]);
    expect(output.data?.layouts.map((one) => one.id)).toEqual(['good']);
    expect(output.data?.total).toBe(3);
  });

  it('holds 50 layouts at most', () => {
    const many = Array.from({ length: 60 }, (_, at) => ({ id: `l${at}`, modifiedAt: at, layout }));
    expect(listStoredLayouts(60, many).data?.layouts).toHaveLength(50);
  });
});

describe('readStoredLayout', () => {
  it('gives the layout with its bins and its stash', () => {
    const output = readStoredLayout({ id: 'new', modifiedAt: DAY, layout: withBins });
    const data = readMyLayoutData.parse(output.data);
    expect(data.layout).toMatchObject({ name: 'Bench drawer', modified: '2026-11-03' });
    expect(data.layout?.bins.map((bin) => bin.label)).toEqual(['Screws']);
    expect(data.layout?.stashed.map((bin) => bin.label)).toEqual(['Spare']);
  });

  it('counts the free cells of the first layer as the app does', () => {
    const elsewhere = { ...withBins.bins[0], layerId: STAGING_ID, x: 5, y: 5 };
    const output = readStoredLayout({
      id: 'new',
      modifiedAt: DAY,
      layout: { ...withBins, bins: [...withBins.bins, elsewhere] },
    });
    expect(output.data?.layout?.freeCells).toBe(summarizeLayout(withBins).freeCells);
    expect(output.data?.layout?.freeCells).toBeLessThan(80);
  });

  it('does no walk past the drawer for a bin that hangs over its edge', () => {
    const over = { ...withBins.bins[0], x: 9.5, y: 7.5, width: 2, depth: 2 };
    const output = readStoredLayout({
      id: 'x',
      modifiedAt: DAY,
      layout: { ...withBins, bins: [over] },
    });
    expect(output.data?.layout?.freeCells).toBe(79.75);
  });

  it('reads a layout that an older app saved, with no unit sizes', () => {
    const { gridUnitMm: _grid, heightUnitMm: _height, ...old } = withBins;
    const output = readStoredLayout({ id: 'old', modifiedAt: DAY, layout: old });
    expect(output.data?.layout?.pitchMm).toEqual({ x: 42, y: 42, height: 7 });
  });

  it.each([
    ['no layout', null],
    ['a value that is not a layout', { id: 'x', modifiedAt: DAY, layout: 'text' }],
    ['a layout with no layers', { id: 'x', modifiedAt: DAY, layout: { ...layout, layers: 3 } }],
    [
      'a layout over the limits of the result',
      {
        id: 'x',
        modifiedAt: DAY,
        layout: { ...layout, drawer: { width: 1e9, depth: 1, height: 1 } },
      },
    ],
    [
      'a bin at a place where a half step adds nothing',
      {
        id: 'x',
        modifiedAt: DAY,
        layout: { ...withBins, bins: [{ ...withBins.bins[0], x: 9007199254740992, width: 2 }] },
      },
    ],
    [
      'a bin that is larger than any drawer',
      {
        id: 'x',
        modifiedAt: DAY,
        layout: { ...withBins, bins: [{ ...withBins.bins[0], width: 1e7, depth: 1e7 }] },
      },
    ],
    [
      'more bin area than four times the drawer',
      {
        id: 'x',
        modifiedAt: DAY,
        layout: {
          ...withBins,
          bins: Array.from({ length: 40 }, () => ({ ...withBins.bins[0], width: 10, depth: 8 })),
        },
      },
    ],
    [
      'a bin with a size that is no number',
      {
        id: 'x',
        modifiedAt: DAY,
        layout: { ...withBins, bins: [{ ...withBins.bins[0], width: '2' }] },
      },
    ],
  ])('gives null for %s', (_name, stored) => {
    const output = readStoredLayout(stored);
    expect(output.isError).toBe(false);
    expect(output.data).toEqual({ layout: null });
    expect(output.content).toContain('no layout with that id');
  });
});
