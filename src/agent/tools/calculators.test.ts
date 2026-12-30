import { describe, expect, it } from 'vitest';
import {
  binSizeForInput,
  printEstimateInput,
  printerBedInput,
  splitPlanInput,
} from '@/agent/contract';
import type { SplitPlanInput } from '@/agent/contract';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits, heightUnits, mm } from '@/core/types';
import { splitLayoutBaseplate } from '@/features/baseplate/domain';
import { estimateStandardBin } from '@/features/bin-designer/domain';
import { createTestLayout } from '@/test/testUtils';
import { runBinSizeFor, runPrintEstimate, runPrinterBed, runSplitPlan } from './calculators';

describe('split_plan', () => {
  it('prints a plate that fits in one piece, and splits one that does not', () => {
    const fits = runSplitPlan(
      splitPlanInput.parse({ grid: { width: 5, depth: 5 }, bed: { width: 25.6, unit: 'cm' } })
    );
    expect(fits.content).toContain('on a 256 x 256 mm bed');
    expect(fits.content).toContain('It prints in one piece.');
    const split = runSplitPlan(
      splitPlanInput.parse({
        grid: { width: 10, depth: 8 },
        bed: { width: 256, depth: 256, unit: 'mm' },
      })
    );
    expect(split.content).toContain(
      'It splits into 4 pieces, 2 across and 2 deep: 4 of 5 x 4 units.'
    );
  });

  it('says when the planner finds no split that fits the bed', () => {
    const run = runSplitPlan(
      splitPlanInput.parse({ grid: { width: 1.5, depth: 1 }, bed: { width: 42, unit: 'mm' } })
    );
    expect(run.content).toContain(
      'The baseplate generator found no split that fits this bed: piece'
    );
    expect(run.content).not.toContain('It prints in one piece.');
  });

  it('refuses a bed smaller than one grid unit', () => {
    const run = runSplitPlan(
      splitPlanInput.parse({ grid: { width: 2, depth: 2 }, bed: { width: 1, unit: 'in' } })
    );
    expect(run.isError).toBe(true);
  });

  it('keeps the text and the data of a plate with no padding', () => {
    const plain = { grid: { width: 6, depth: 6 }, bed: { width: 256, unit: 'mm' } };
    const run = runSplitPlan(splitPlanInput.parse(plain));
    expect(run.content).toBe(
      'A 6 x 6 unit baseplate (252 x 252 mm) on a 256 x 256 mm bed, with the default plate: no padding, magnets or connectors.\nIt prints in one piece.'
    );
    expect(run.data).toEqual({
      plateMm: { width: 252, depth: 252 },
      bedMm: { width: 256, depth: 256 },
      outcome: 'one-piece',
      pieces: [],
      columns: 1,
      rows: 1,
      bedLoads: 1,
      overBed: [],
    });
    for (const paddingMm of [{}, { left: 0, right: 0, front: 0, back: 0 }])
      expect(runSplitPlan(splitPlanInput.parse({ ...plain, paddingMm }))).toEqual(run);
  });

  const sides = { left: 10, right: 10 };
  const rows: {
    width: number;
    depth: number;
    bed: number;
    paddingMm: NonNullable<SplitPlanInput['paddingMm']>;
    pieces: number;
    bedLoads: number;
  }[] = [
    { width: 6, depth: 6, bed: 256, paddingMm: sides, pieces: 2, bedLoads: 2 },
    { width: 12, depth: 6, bed: 256, paddingMm: sides, pieces: 3, bedLoads: 3 },
    {
      width: 7,
      depth: 12,
      bed: 256,
      paddingMm: { left: 5.5, right: 5.5, front: 1.5, back: 1.5 },
      pieces: 6,
      bedLoads: 3,
    },
    { width: 1, depth: 1, bed: 60, paddingMm: { left: 30, back: 25 }, pieces: 1, bedLoads: 1 },
  ];
  it.each(rows)(
    'splits a padded $width x $depth plate on a $bed mm bed as the baseplate page does',
    ({ width, depth, bed, paddingMm, pieces, bedLoads }) => {
      const page = splitLayoutBaseplate(
        createTestLayout({
          drawer: { width: gridUnits(width), depth: gridUnits(depth), height: heightUnits(12) },
          printBedSize: mm(bed),
          baseplateParams: {
            ...DEFAULT_BASEPLATE_PARAMS,
            paddingLeft: mm(paddingMm.left ?? 0),
            paddingRight: mm(paddingMm.right ?? 0),
            paddingFront: mm(paddingMm.front ?? 0),
            paddingBack: mm(paddingMm.back ?? 0),
          },
        })
      );
      expect([page.pieces.length, page.bedLoads]).toEqual([pieces, bedLoads]);
      const { data } = runSplitPlan(
        splitPlanInput.parse({ grid: { width, depth }, bed: { width: bed, unit: 'mm' }, paddingMm })
      );
      expect(data).toMatchObject({
        pieces: page.pieces.map(({ label, widthUnits, depthUnits }) => ({
          label,
          widthUnits,
          depthUnits,
        })),
        columns: page.cols,
        rows: page.rows,
        bedLoads: page.bedLoads,
        overBed: page.bedOverages.map(({ label, overWidthMm, overDepthMm }) => ({
          label,
          overWidthMm: Math.max(0, overWidthMm),
          overDepthMm: Math.max(0, overDepthMm),
        })),
      });
    }
  );

  it('counts the padding in the plate size, and names each side that has some', () => {
    const run = runSplitPlan(
      splitPlanInput.parse({
        grid: { width: 6, depth: 6 },
        bed: { width: 256, unit: 'mm' },
        paddingMm: { left: 0.1, right: 0.2, front: 0, back: 1.5 },
      })
    );
    expect(run.data?.plateMm).toEqual({ width: 252.3, depth: 253.5 });
    expect(run.content).toContain(
      'A 6 x 6 unit baseplate (252.3 x 253.5 mm) on a 256 x 256 mm bed, with padding (left 0.1 mm, right 0.2 mm, back 1.5 mm) and no magnets or connectors.'
    );
    expect(run.content).not.toContain('no padding');
    expect(run.content).not.toContain('front');
  });

  it('takes a padding from 0 to 100 mm on the four sides only', () => {
    const accepts = (paddingMm: unknown): boolean =>
      splitPlanInput.safeParse({
        grid: { width: 2, depth: 2 },
        bed: { width: 200, unit: 'mm' },
        paddingMm,
      }).success;
    expect(accepts({ left: 0, right: 100 })).toBe(true);
    expect(accepts({ left: -0.1 })).toBe(false);
    expect(accepts({ back: 100.1 })).toBe(false);
    expect(accepts({ top: 5 })).toBe(false);
  });

  it('takes whole or half grid units only', () => {
    expect(
      splitPlanInput.safeParse({ grid: { width: 2.3, depth: 2 }, bed: { width: 200, unit: 'mm' } })
        .success
    ).toBe(false);
  });
});

describe('bin_size_for', () => {
  it('gives the learned size of a common label, and says so when a label has none', () => {
    const run = runBinSizeFor(binSizeForInput.parse({ labels: ['Screwdrivers', 'zzqx blorp'] }));
    expect(run.content).toMatch(
      /- "Screwdrivers": \d+(\.5)? x \d+(\.5)? units, \d+u, [\d.]+ mm tall with the stacking lip \(about \d+% of bins with (this|similar) labels?\)\./
    );
    // The printed height counts the 4.4 mm stacking lip on top of the body.
    const height = Number(/units, (\d+)u,/.exec(run.content)?.[1]);
    expect(run.content).toContain(
      `${height}u, ${Math.round((height * 7 + 4.4) * 10) / 10} mm tall`
    );
    expect(run.content).toContain('- "zzqx blorp": no common size.');
    // Similar labels give "Hex keys" a top size that only a few bins share.
    expect(runBinSizeFor(binSizeForInput.parse({ labels: ['Hex keys'] })).content).toContain(
      '- "Hex keys": no common size.'
    );
    expect(run.content).not.toMatch(/\d{3,} bins/);
  });
});

describe('printer_bed', () => {
  const ask = (printer: string): string =>
    runPrinterBed(printerBedInput.parse({ printer })).content;

  it.each(['X2D', 'x2d Bambu lab', 'Bambu Lab X2D 3D printer'])(
    'finds the bed of %s',
    (printer) => {
      expect(ask(printer)).toContain('- Bambu Lab X2D: 256 x 256 mm');
    }
  );

  it('names each printer that the words fit', () => {
    expect(ask('Bambu A1')).toContain(
      '- Bambu Lab A1 mini: 180 x 180 mm\n- Bambu Lab A1: 256 x 256 mm'
    );
  });

  it('gives no size for a printer that is not listed, only the others of its brand', () => {
    const answer = ask('Prusa i3 MK2');
    expect(answer).toContain('has no "Prusa i3 MK2"');
    expect(answer).toContain('- Prusa MK4S: 250 x 210 mm');
    expect(answer).not.toContain('Bambu');
  });

  it.each(['printer', '3D-printer', '3D printer?'])('lists no printer for %s', (printer) => {
    expect(ask(printer)).toContain(`has no "${printer}"`);
    expect(ask(printer)).not.toContain('- ');
  });

  it('matches the name of a printer, never the digits of its bed size', () => {
    for (const printer of ['Bambu Lab X3', '256', 'Prusa 250x210'])
      expect(ask(printer)).toContain(`has no "${printer}"`);
  });

  it('names the change that sets the bed, and leaves a bed that is right alone', () => {
    expect(ask('X2D')).toContain('call propose_changes with setPrintBed');
    expect(ask('X2D')).toContain('the bed is set correctly');
  });
});

describe('print_estimate', () => {
  it('adds up the bins as the bin designer estimates each one', () => {
    const each = estimateStandardBin({ width: 1, depth: 1, height: 3 });
    const run = runPrintEstimate(
      printEstimateInput.parse({ bins: [{ label: 'M3', width: 1, depth: 1, height: 3, count: 4 }] })
    );
    expect(run.content).toContain(
      `- 4 x "M3" (1 x 1 units, 3u): ${Math.round(each.gramsFilament * 10) / 10} g`
    );
    expect(run.content).toContain(`each; ${Math.round(each.gramsFilament * 4)} g and`);
    expect(run.content).toContain(`Total for 4 bins: ${Math.round(each.gramsFilament * 4)} g`);
    expect(run.content).toContain('The baseplate is not included.');
  });

  it('prices the batch from its total mass, so cheap filament is not free', () => {
    const bins = [{ width: 1, depth: 1, height: 2, count: 60 }];
    const run = runPrintEstimate(
      printEstimateInput.parse({ bins, printer: { filamentCostPerKg: 0.2 } })
    );
    const grams = Number(/Total for 60 bins: (\d+) g/.exec(run.content)?.[1]);
    expect(run.content).toContain(`about $${((grams / 1000) * 0.2).toFixed(2)} of filament`);
    expect(run.content).not.toContain('about $0.00');
  });

  it("uses the reader's filament cost", () => {
    const bins = [{ width: 2, depth: 2, height: 3 }];
    const cheap = runPrintEstimate(
      printEstimateInput.parse({ bins, printer: { filamentCostPerKg: 10 } })
    );
    const dear = runPrintEstimate(
      printEstimateInput.parse({ bins, printer: { filamentCostPerKg: 40 } })
    );
    const cost = (text: string): number => Number(/about \$([\d.]+)/.exec(text)?.[1]);
    expect(cost(dear.content)).toBeCloseTo(cost(cheap.content) * 4, 1);
  });
});
