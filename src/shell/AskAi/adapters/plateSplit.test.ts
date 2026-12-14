import { afterEach, describe, expect, it } from 'vitest';
import { formatReadMyBaseplate, readMyBaseplateData } from '@/agent/contract';
import { runDesignReaderTool } from '@/agent/reader/designs';
import type { DesignReaderSource } from '@/agent/reader/designs';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { isOk, ok } from '@/core/result';
import { gridUnits, heightUnits, mm } from '@/core/types';
import type { Layout } from '@/core/types';
import { splitLayoutBaseplate } from '@/features/baseplate/domain';
import { useSettingsStore } from '@/core/store/settings';
import { stackedPlateHeightMm } from '@/features/baseplate/utils/stackPrint';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { plateSplit } from './plateSplit';

const drawer = (width: number, depth: number, extra: Partial<Layout> = {}): Layout =>
  createTestLayout({
    name: 'Kitchen',
    drawer: { width: gridUnits(width), depth: gridUnits(depth), height: heightUnits(12) },
    ...extra,
  });

const source = (layout: Layout): DesignReaderSource => ({
  designs: () => Promise.resolve(ok([])),
  design: () => Promise.resolve(ok(null)),
  openDesign: () => null,
  openLayout: () => layout,
  openPlan: () => false,
  plateSplit: (open) => Promise.resolve(plateSplit(open)),
});

async function readText(layout: Layout): Promise<string> {
  const run = await runDesignReaderTool(source(layout), 'read_my_baseplate', {});
  if (!isOk(run)) throw new Error('read failed');
  return formatReadMyBaseplate(readMyBaseplateData.parse(run.value));
}

describe('the split in the baseplate read', () => {
  afterEach(() => resetAllStores());

  it('gives the pieces that the baseplate page makes, with the paddings of the plate', async () => {
    const layout = drawer(10, 8.5, {
      baseplateParams: {
        ...DEFAULT_BASEPLATE_PARAMS,
        paddingFront: mm(10),
        paddingBack: mm(10),
      },
    });
    const page = splitLayoutBaseplate(layout);
    const split = plateSplit(layout);
    expect(split).toMatchObject({
      outcome: 'split',
      custom: false,
      pieces: page.pieces.length,
      columns: page.cols,
      rows: page.rows,
      bedLoads: page.bedLoads,
    });
    expect(split.sizes.reduce((sum, s) => sum + s.count, 0)).toBe(page.pieces.length);
    expect(split.sizes.reduce((sum, s) => sum + s.widthUnits * s.depthUnits * s.count, 0)).toBe(
      10 * 8.5
    );
    const text = await readText(layout);
    expect(text).toContain(
      `The baseplate page splits the plate into ${page.pieces.length} pieces, ${page.cols} across and ${page.rows} deep (`
    );
    expect(text).toContain('split_plan plans a plate with the default settings');
    expect(text.indexOf('Print bed: 256 x 256 mm.')).toBeLessThan(text.indexOf('splits the plate'));
  });

  it('says that a plate that fits the bed prints in one piece', async () => {
    const layout = drawer(4, 3);
    expect(plateSplit(layout)).toMatchObject({ outcome: 'one-piece', pieces: 1 });
    expect(await readText(layout)).toContain('On this print bed the plate prints in one piece.');
  });

  it('follows the custom split, and names it', async () => {
    const layout = drawer(10, 8, {
      baseplateParams: {
        ...DEFAULT_BASEPLATE_PARAMS,
        splitOverride: {
          cols: [gridUnits(2), gridUnits(4), gridUnits(4)],
          rows: [gridUnits(4), gridUnits(4)],
        },
      },
    });
    expect(plateSplit(layout)).toMatchObject({
      outcome: 'split',
      custom: true,
      pieces: 6,
      columns: 3,
      rows: 2,
      sizes: [
        { widthUnits: 2, depthUnits: 4, count: 2 },
        { widthUnits: 4, depthUnits: 4, count: 4 },
      ],
    });
    expect(await readText(layout)).toContain(
      'The custom split in splitOverride splits the plate into 6 pieces, 3 across and 2 deep (2 of 2 x 4 units, 4 of 4 x 4 units)'
    );
  });

  it('says which custom pieces do not fit the bed', async () => {
    const layout = drawer(10, 8, {
      baseplateParams: {
        ...DEFAULT_BASEPLATE_PARAMS,
        splitOverride: { cols: [gridUnits(10)], rows: [gridUnits(8)] },
      },
    });
    expect(plateSplit(layout)).toMatchObject({ outcome: 'no-fit', overBed: 1, pieces: 1 });
    expect(await readText(layout)).toContain(
      'The custom split in splitOverride leaves 1 of its 1 piece larger than the print bed, so the page does not export the plate.'
    );
  });

  it('lists the sizes of a long custom split up to the cap, and counts the rest', async () => {
    const steps = [1, 2, 3, 4, 5, 6, 7].map(gridUnits);
    const layout = drawer(28, 28, {
      printBedSize: mm(350),
      baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, splitOverride: { cols: steps, rows: steps } },
    });
    const split = plateSplit(layout);
    expect(split).toMatchObject({ outcome: 'split', pieces: 49 });
    expect(split.sizes).toHaveLength(48);
    expect(await readText(layout)).toContain('and 1 piece of other sizes, not listed here)');
  });

  it('gives the towers of a stacked plate, from the build height', async () => {
    const stack = { enabled: true, gapMm: mm(0.2), copies: 3 };
    const layout = drawer(4, 3, {
      baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, stackPrint: stack },
    });
    expect(plateSplit(layout).stack).toEqual({ sets: 3, plates: 3, towers: 1, tallest: 3 });
    expect(await readText(layout)).toContain(
      'On this print bed the plate prints in one piece. Stack printing is on: an STL or 3MF export prints these 3 plates for 3 sets as 1 tower, one file each, with at most 3 in a tower. A STEP export does not stack.'
    );
    // Two plates and one gap fit under this build height, and three do not.
    const twoHigh = 2 * stackedPlateHeightMm(false) + 0.2 + 0.1;
    const { printSettings } = useSettingsStore.getState().settings;
    useSettingsStore
      .getState()
      .updateSetting('printSettings', { ...printSettings, maxPrintHeightMm: twoHigh });
    expect(plateSplit(layout).stack).toEqual({ sets: 3, plates: 3, towers: 2, tallest: 2 });
  });

  it('gives the towers of a stacked split in place of its bed loads', async () => {
    const layout = drawer(10, 8.5, {
      baseplateParams: {
        ...DEFAULT_BASEPLATE_PARAMS,
        paddingFront: mm(10),
        paddingBack: mm(10),
        stackPrint: { enabled: true, gapMm: mm(0.2), copies: 2 },
      },
    });
    const split = plateSplit(layout);
    expect(split.outcome).toBe('split');
    expect(split.stack?.plates).toBe(split.pieces * 2);
    expect(split.stack?.towers).toBeLessThan(split.stack?.plates ?? 0);
    const text = await readText(layout);
    expect(text).toContain(`prints these ${split.pieces * 2} plates for 2 sets as `);
    expect(text).not.toContain('bed loads');
  });
});
