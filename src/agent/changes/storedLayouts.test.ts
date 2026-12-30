import { describe, expect, it } from 'vitest';
import { STAGING_ID } from '@/core/constants';
import { binId, designId, gridUnits } from '@/core/types';
import { createTestBin, createTestLayout } from '@/test/testUtils';
import { myLayoutsData, readMyLayoutData } from '../contract/reader';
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

  it('names the folder of each layout when the caller read the folders', () => {
    const folders = new Map([['folder_2_b', { id: 'folder_2_b', path: ['Garage', 'Bench'] }]]);
    const output = listStoredLayouts(
      3,
      [
        { id: 'filed', modifiedAt: DAY, layout: { ...layout, folderId: 'folder_2_b' } },
        { id: 'gone', modifiedAt: DAY - 1, layout: { ...layout, folderId: 'folder_9_z' } },
        { id: 'top', modifiedAt: DAY - 2, layout: { ...layout, folderId: null } },
      ],
      folders
    );
    const data = myLayoutsData.parse(output.data);
    expect(data.layouts.map((one) => one.folder)).toEqual([
      { id: 'folder_2_b', path: ['Garage', 'Bench'] },
      null,
      null,
    ]);
    expect(output.content).toContain(', in folder "Garage / Bench" (id "folder_2_b").');
    expect(output.content.match(/in folder/g)).toHaveLength(1);
  });

  it('says nothing of folders when the caller read none', () => {
    const output = listStoredLayouts(1, [
      { id: 'filed', modifiedAt: DAY, layout: { ...layout, folderId: 'folder_2_b' } },
    ]);
    expect(myLayoutsData.parse(output.data).layouts[0]).not.toHaveProperty('folder');
    expect(output.content).not.toContain('folder');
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

  it('gives no date for a layout that a device found again', () => {
    const output = listStoredLayouts(1, [{ id: 'found', modifiedAt: 1, layout }]);
    expect(output.data?.layouts[0].modified).toBeNull();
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

  it('gives an outside size only to a bin with no design, whose facts the server lacks', () => {
    const overhang = { left: 5, right: 0, front: 0, back: 0 };
    const placed = createTestBin({ layerId: layer, label: 'Plain', overhang });
    const bins = [
      placed,
      {
        ...placed,
        id: binId('linked'),
        label: 'Linked',
        x: gridUnits(3),
        linkedDesignId: designId('d1'),
      },
    ];
    const output = readStoredLayout({ id: 'a', modifiedAt: DAY, layout: { ...layout, bins } });
    const read = readMyLayoutData.parse(output.data).layout?.bins ?? [];
    expect(read.map((bin) => [bin.label, bin.outsideMm])).toEqual([
      ['Plain', { width: 47, depth: 42 }],
      ['Linked', undefined],
    ]);
    expect(output.content.match(/outside size/g)).toHaveLength(1);
  });

  it('still gives a layout with a bin whose outside size is past what a read carries', () => {
    const overhang = { left: 1, right: 0, front: 0, back: 0 };
    const bins = [
      createTestBin({ layerId: layer, label: 'Huge', width: gridUnits(2), overhang }),
      createTestBin({ layerId: layer, label: 'Plain', x: gridUnits(3) }),
    ];
    const output = readStoredLayout({
      id: 'a',
      modifiedAt: DAY,
      layout: { ...layout, gridUnitMm: 100_000, bins },
    });
    const read = readMyLayoutData.parse(output.data).layout?.bins;
    expect(read?.map((bin) => bin.label)).toEqual(['Huge', 'Plain']);
    expect(read?.[0]).not.toHaveProperty('outsideMm');
  });

  it('counts no cell outside a shaped drawer as free', () => {
    const plain = readStoredLayout({ id: 'new', modifiedAt: DAY, layout: withBins });
    const w = layout.drawer.width * layout.gridUnitMm;
    const d = layout.drawer.depth * layout.gridUnitMm;
    const cut = 2 * layout.gridUnitMm;
    const outline = {
      vertices: [
        { x: 0, y: 0 },
        { x: w, y: 0 },
        { x: w, y: d - cut },
        { x: w - cut, y: d - cut },
        { x: w - cut, y: d },
        { x: 0, y: d },
      ],
    };
    const shaped = readStoredLayout({
      id: 'new',
      modifiedAt: DAY,
      layout: { ...withBins, drawer: { ...layout.drawer, outline } },
    });
    expect(shaped.data?.layout?.shaped).toBe(true);
    expect(shaped.data?.layout?.freeCells).toBe((plain.data?.layout?.freeCells ?? 0) - 4);
  });

  it('reads a layout whose stash holds more bin area than the drawer', () => {
    const spare = { ...withBins.bins[1], width: 10, depth: 8 };
    const output = readStoredLayout({
      id: 'new',
      modifiedAt: DAY,
      layout: { ...withBins, bins: [...withBins.bins, ...Array.from({ length: 40 }, () => spare)] },
    });
    expect(output.data?.layout?.name).toBe('Bench drawer');
  });

  it('walks no cell past the drawer for a slant support of any length', () => {
    const slanted = {
      ...withBins.bins[0],
      height: 600,
      slant: { angleDeg: 45, side: 'right', endSupport: true },
    };
    const output = readStoredLayout({
      id: 'new',
      modifiedAt: DAY,
      layout: { ...withBins, bins: [slanted] },
    });
    expect(output.data?.layout?.freeCells).toBe(80 - 1 - (10 - 1));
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
    [
      'a drawer outline with more vertices than the app makes',
      {
        id: 'x',
        modifiedAt: DAY,
        layout: {
          ...withBins,
          drawer: {
            ...layout.drawer,
            outline: { vertices: Array.from({ length: 300 }, (_, n) => ({ x: n, y: n % 2 })) },
          },
        },
      },
    ],
  ])('gives null for %s', (_name, stored) => {
    const output = readStoredLayout(stored);
    expect(output.isError).toBe(false);
    expect(output.data).toEqual({ layout: null });
    expect(output.content).toContain('no layout with that id');
  });
});
