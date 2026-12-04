import { describe, expect, it } from 'vitest';
import {
  binSizeForData,
  drawerFitData,
  planLayoutData,
  printEstimateData,
  splitPlanData,
} from '@/agent/contract';
import { runBinSizeFor, runPrintEstimate, runSplitPlan } from './calculators';
import { runDrawerFit } from './drawerFit';
import { runPlanLayout } from './planLayout';

const context = { origin: 'https://example.test' };

const RUNS = [
  {
    name: 'drawer_fit',
    schema: drawerFitData,
    run: () => runDrawerFit({ widthMm: 400, depthMm: 300, heightMm: 80 }, context),
  },
  {
    name: 'drawer_fit under one unit',
    schema: drawerFitData,
    run: () => runDrawerFit({ widthMm: 30, depthMm: 30 }, context),
  },
  {
    name: 'plan_layout',
    schema: planLayoutData,
    run: () =>
      runPlanLayout(
        {
          grid: { width: 3, depth: 2 },
          bins: [
            { label: 'M3', width: 1, depth: 1, height: 3, count: 2 },
            { label: 'Too big', width: 4, depth: 4, height: 3 },
          ],
        },
        context
      ),
  },
  {
    name: 'split_plan',
    schema: splitPlanData,
    run: () => runSplitPlan({ grid: { width: 6, depth: 5 }, bed: { width: 18, unit: 'cm' } }),
  },
  {
    name: 'split_plan in one piece',
    schema: splitPlanData,
    run: () => runSplitPlan({ grid: { width: 4, depth: 4 }, bed: { width: 256, unit: 'mm' } }),
  },
  {
    name: 'bin_size_for',
    schema: binSizeForData,
    run: () => runBinSizeFor({ labels: ['M3 screws', 'zzqx no such thing'] }),
  },
  {
    name: 'print_estimate',
    schema: printEstimateData,
    run: () =>
      runPrintEstimate({
        bins: [
          { label: 'M3', width: 1, depth: 1, height: 3, count: 4 },
          { width: 2, depth: 1, height: 6 },
        ],
      }),
  },
] as const;

describe('structured tool results', () => {
  it.each(RUNS)(
    '$name gives data that its schema accepts with no extra field',
    ({ schema, run }) => {
      const output = run();
      expect(output.isError).toBe(false);
      expect(schema.strict().parse(output.data)).toEqual(output.data);
    }
  );

  // Ask AI runs every earlier call again on each request, so a result must
  // not depend on the clock or on a counter.
  it.each(RUNS)('$name gives the same bytes on a second run', ({ run }) => {
    expect(JSON.stringify(run())).toBe(JSON.stringify(run()));
  });

  it('gives no data with a refusal', () => {
    const refused = runSplitPlan({ grid: { width: 6, depth: 5 }, bed: { width: 10, unit: 'mm' } });
    expect(refused.isError).toBe(true);
    expect(refused.data).toBeUndefined();
  });

  it('agrees with the text on the totals of a print estimate', () => {
    const output = runPrintEstimate({
      bins: [{ label: 'M3', width: 1, depth: 1, height: 3, count: 4 }],
    });
    const total = output.data?.total;
    expect(total?.bins).toBe(4);
    expect(output.content).toContain(`Total for 4 bins: ${total?.grams} g, ${total?.meters} m`);
  });

  it('names the stash and the placed bins of a plan', () => {
    const output = RUNS[2].run();
    expect(output.data?.bins.map((bin) => bin.label)).toEqual(['M3', 'M3']);
    expect(output.data?.stashed.map((bin) => bin.label)).toEqual(['Too big']);
    expect(output.data?.free).toEqual({ cells: 4, totalCells: 6, largest: { width: 2, depth: 2 } });
    expect(output.content).toContain('Free on layer 1: 4 of 6 grid cells');
    expect(output.data?.splits).toEqual([]);
  });
});
