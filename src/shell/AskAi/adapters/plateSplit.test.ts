import { describe, expect, it } from 'vitest';
import { formatReadMyBaseplate, readMyBaseplateData } from '@/agent/contract';
import { runDesignReaderTool } from '@/agent/reader/designs';
import type { DesignReaderSource } from '@/agent/reader/designs';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { isOk, ok } from '@/core/result';
import { gridUnits, heightUnits, mm } from '@/core/types';
import type { Layout } from '@/core/types';
import { splitLayoutBaseplate } from '@/features/baseplate/domain';
import { createTestLayout } from '@/test/testUtils';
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
});
