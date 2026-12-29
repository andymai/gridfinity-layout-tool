import { describe, expect, it } from 'vitest';
import { mcpPlanInput, planInput, publicPlanInput } from '@/shared/plan/planInput';
import { cpuTimeMs, timeBudget } from '@/test/timeBudget';

const bin = { label: 'M3', width: 1, depth: 1, height: 3 };
const issues = (value: unknown): string[] => {
  const parsed = planInput.safeParse(value);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
};

describe('planInput', () => {
  it('takes a bin of 2u and refuses a shorter one', () => {
    const grid = { width: 8, depth: 6 };
    expect(issues({ grid, bins: [{ ...bin, height: 2 }] })).toEqual([]);
    expect(issues({ grid, bins: [{ ...bin, height: 1 }] })).not.toEqual([]);
  });

  it('takes a measured drawer or a grid, not both and not neither', () => {
    const drawer = { width: 40, depth: 30, unit: 'cm' };
    expect(issues({ drawer, bins: [bin] })).toEqual([]);
    expect(issues({ grid: { width: 8, depth: 6 }, bins: [bin] })).toEqual([]);
    expect(issues({ bins: [bin] })).toContain('Give either a measured drawer or a grid size.');
    expect(issues({ drawer, grid: { width: 8, depth: 6 }, bins: [bin] })).toContain(
      'Give either a measured drawer or a grid size.'
    );
  });

  it('takes a drawer with no bins, and a half grid for it', () => {
    const drawer = { width: 52, depth: 44, height: 8, unit: 'cm' };
    expect(issues({ drawer, bins: [] })).toEqual([]);
    expect(issues({ drawer, halfGrid: true, bins: [] })).toEqual([]);
    expect(issues({ grid: { width: 8, depth: 6 }, bins: [] })).toEqual([]);
    expect(issues({ drawer, halfGrid: 'yes', bins: [] })).not.toEqual([]);
  });

  it('caps the bins after counts', () => {
    expect(
      issues({
        grid: { width: 8, depth: 6 },
        bins: [
          { ...bin, count: 40 },
          { ...bin, count: 21 },
        ],
      })
    ).toEqual(['A plan holds at most 60 bins after counts; this one has 61.']);
  });

  it('takes whole or half units and the app label length', () => {
    expect(issues({ grid: { width: 8, depth: 6 }, bins: [{ ...bin, width: 1.5 }] })).toEqual([]);
    expect(issues({ grid: { width: 8, depth: 6 }, bins: [{ ...bin, width: 1.25 }] })).toContain(
      'Use whole or half grid units.'
    );
    expect(
      issues({ grid: { width: 8, depth: 6 }, bins: [{ ...bin, label: 'x'.repeat(25) }] })
    ).not.toEqual([]);
  });

  it('needs each named category in the list, case aside', () => {
    expect(
      issues({
        grid: { width: 8, depth: 6 },
        categories: ['Screws'],
        bins: [{ ...bin, category: 'screws' }],
      })
    ).toEqual([]);
    expect(issues({ grid: { width: 8, depth: 6 }, bins: [{ ...bin, category: 'Nuts' }] })).toEqual([
      'Bin "M3" names category "Nuts", which is not in categories.',
    ]);
  });

  it('checks a crafted layer number without counting up to it', () => {
    const started = cpuTimeMs();
    const found = issues({
      grid: { width: 8, depth: 6 },
      bins: [{ ...bin, layer: 1_000_000_000 }],
    });
    expect(cpuTimeMs() - started).toBeLessThan(timeBudget(500));
    expect(found.length).toBeLessThan(15);
  });

  it('takes stackingLip at each door', () => {
    const plan = { grid: { width: 8, depth: 6 }, bins: [{ ...bin, stackingLip: false }] };
    expect(planInput.safeParse(plan).success).toBe(true);
    expect(publicPlanInput.safeParse(plan).success).toBe(true);
    expect(mcpPlanInput.safeParse(plan).success).toBe(true);
  });

  it('refuses no lip on a bin that names a design', () => {
    expect(
      issues({
        grid: { width: 8, depth: 6 },
        bins: [{ ...bin, label: 'Pens', design: 'pens', stackingLip: false }],
      })
    ).toEqual([
      'Bin "Pens" names a design, which sets its own stacking lip. Leave out stackingLip.',
    ]);
    expect(
      issues({
        grid: { width: 8, depth: 6 },
        bins: [{ ...bin, design: 'pens', stackingLip: true }],
      })
    ).toEqual([]);
  });

  it('refuses no lip on a bin below the top layer', () => {
    expect(
      issues({
        grid: { width: 8, depth: 6 },
        bins: [
          { ...bin, label: 'Spoons', stackingLip: false },
          { ...bin, label: 'Lid tray', layer: 2 },
        ],
      })
    ).toEqual([
      'Bin "Spoons" is on layer 1, below the top layer 2, so bins rest on it and it needs its stacking lip.',
    ]);
    expect(
      issues({
        grid: { width: 8, depth: 6 },
        bins: [
          { ...bin, label: 'Spoons' },
          { ...bin, label: 'Lid tray', layer: 2, stackingLip: false },
        ],
      })
    ).toEqual([]);
  });

  it('fills layers from 1 up', () => {
    expect(issues({ grid: { width: 8, depth: 6 }, bins: [{ ...bin, layer: 2 }] })).toEqual([
      'Layers must be filled from 1 up; no bin is on layer 1.',
    ]);
  });
});
