import { describe, expect, it } from 'vitest';
import { isOk } from '@/core/result';
import { decodePlanLink } from '@/shared/plan/planLink';
import { planDrawersData, planDrawersInput } from '../contract/planDrawers';
import { runPlanDrawers } from './planDrawers';

const context = { origin: 'https://example.test' };
const run = (input: unknown) => runPlanDrawers(planDrawersInput.parse(input), context);

const trolley = {
  title: 'Trolley',
  drawers: [
    { name: 'Top', grid: { width: 4, depth: 3, height: 6 } },
    { name: 'Deep', grid: { width: 4, depth: 3, height: 12 } },
  ],
  categories: ['Bits', 'Power'],
  bins: [
    { label: 'Drill', width: 3, depth: 2, height: 10, category: 'Power' },
    { label: 'PH2', width: 1, depth: 1, height: 3, category: 'Bits', count: 4 },
    { label: 'Charger', width: 2, depth: 1, height: 5, category: 'Power' },
  ],
};

describe('runPlanDrawers', () => {
  it('sends each bin to a drawer that is high enough, and gives a plan link for each drawer', async () => {
    const result = run(trolley);
    expect(result.isError).toBe(false);
    const data = planDrawersData.parse(result.data);
    expect(
      data.drawers.map((drawer) => [drawer.name, drawer.bins.map((bin) => bin.label)])
    ).toEqual([
      ['Top', ['PH2', 'PH2', 'PH2', 'PH2']],
      ['Deep', expect.arrayContaining(['Drill', 'Charger'])],
    ]);
    expect(data.left).toEqual([]);
    expect(data.splitCategories).toEqual([]);
    expect(data.drawers[0].title).toBe('Trolley: Top');
    expect(data.drawers[0].freeCells).toBe(8);
    expect(result.maps.map((entry) => entry.name)).toEqual(['Top', 'Deep']);
    expect(result.content).toContain(
      'Drawer "Top", a 4 x 3 unit grid, 6 height units high: 4 bins (PH2).'
    );
    for (const drawer of data.drawers) {
      const decoded = await decodePlanLink(drawer.link.slice(drawer.link.indexOf('=') + 1));
      expect(isOk(decoded)).toBe(true);
    }
    const top = await decodePlanLink(
      data.drawers[0].link.slice(data.drawers[0].link.indexOf('=') + 1)
    );
    expect(isOk(top) && top.value.input.bins).toEqual([
      { label: 'PH2', width: 1, depth: 1, height: 3, category: 'Bits', count: 4 },
    ]);
  });

  it('keeps a stacking lip that is off in the link of each drawer', async () => {
    const result = run({
      ...trolley,
      bins: [
        { label: 'Ladle', width: 3, depth: 1, height: 9, stackingLip: false },
        { label: 'Fork', width: 3, depth: 1, height: 4, drawer: 'Top', stackingLip: false },
        { label: 'Cup', width: 1, depth: 1, height: 4, drawer: 'Top' },
        { label: 'Oar', width: 9, depth: 1, height: 4, stackingLip: false },
      ],
    });
    const links = planDrawersData.parse(result.data).drawers.map((drawer) => drawer.link);
    const lips = await Promise.all(
      links.map(async (link) => {
        const decoded = await decodePlanLink(link.slice(link.indexOf('=') + 1));
        return isOk(decoded)
          ? decoded.value.input.bins.map((bin) => [bin.label, bin.stackingLip])
          : null;
      })
    );
    expect(lips).toEqual([
      [
        ['Fork', false],
        ['Cup', undefined],
      ],
      [['Ladle', false]],
    ]);
    expect(result.content).toContain('No stacking lip: Fork, Ladle.');
  });

  it('gives one color to a category in every drawer', () => {
    const data = run({
      ...trolley,
      bins: [
        ...trolley.bins,
        { label: 'Tall bits', width: 1, depth: 1, height: 9, category: 'Bits' },
      ],
    }).data;
    const colors = new Set(
      data?.drawers.flatMap((drawer) =>
        drawer.bins
          .filter((bin) => bin.label.includes('PH2') || bin.label === 'Tall bits')
          .map((bin) => bin.color)
      )
    );
    expect(colors.size).toBe(1);
    expect(data?.splitCategories).toEqual([{ category: 'Bits', drawers: ['Top', 'Deep'] }]);
  });

  it('names the bins that are in no drawer, with the reason', () => {
    const result = run({
      ...trolley,
      bins: [
        { label: 'Mast', width: 1, depth: 1, height: 20 },
        { label: 'Board', width: 5, depth: 5, height: 3 },
      ],
    });
    expect(result.data?.left).toEqual([
      { label: 'Mast', reason: 'taller than each drawer that it can go in' },
      { label: 'Board', reason: 'larger than the floor of each drawer that it can go in' },
    ]);
    expect(result.content).toContain(
      'In no drawer: Mast (taller than each drawer that it can go in)'
    );
    expect(result.maps).toEqual([]);
  });

  it('moves a bin that its drawer cannot place to a drawer that places it', () => {
    // Two 2 x 2 bins have less area than a 3 x 3 floor, but only one goes down.
    const result = run({
      drawers: [
        { name: 'A', grid: { width: 3, depth: 3, height: 6 } },
        { name: 'B', grid: { width: 3, depth: 3, height: 6 } },
      ],
      bins: [{ label: 'Tray', width: 2, depth: 2, height: 3, category: undefined, count: 2 }],
      categories: undefined,
    });
    const data = result.data;
    expect(data?.drawers.map((drawer) => drawer.bins.length)).toEqual([1, 1]);
    expect(data?.drawers.flatMap((drawer) => drawer.stashed)).toEqual([]);
  });

  it('leaves a bin in the stash of its drawer when no other drawer places it', () => {
    const data = run({
      drawers: [
        { name: 'A', grid: { width: 3, depth: 3, height: 6 } },
        { name: 'B', grid: { width: 3, depth: 3, height: 6 } },
      ],
      bins: [{ label: 'Tray', width: 2, depth: 2, height: 3, count: 4 }],
    }).data;
    expect(data?.drawers.map((drawer) => drawer.bins.length)).toEqual([1, 1]);
    expect(data?.drawers.map((drawer) => drawer.stashed.length)).toEqual([1, 1]);
  });

  it('moves the bin that the plan did not place, also when a placed bin has its label', () => {
    // A 4 x 4 floor has the area for both, but no place for the 2 x 2 beside the 3 x 3.
    const data = run({
      drawers: [
        { name: 'A', grid: { width: 4, depth: 4, height: 6 } },
        { name: 'B', grid: { width: 2, depth: 2, height: 6 } },
      ],
      bins: [
        { label: 'Tray', width: 3, depth: 3, height: 3 },
        { label: 'Tray', width: 2, depth: 2, height: 3 },
      ],
    }).data;
    expect(data?.drawers.flatMap((drawer) => drawer.stashed)).toEqual([]);
    expect(data?.drawers.map((drawer) => drawer.bins.map((bin) => bin.width))).toEqual([[3], [2]]);
  });

  it('moves the free twin of a bin that names its drawer', () => {
    const data = run({
      drawers: [
        { name: 'A', grid: { width: 3, depth: 3, height: 6 } },
        { name: 'B', grid: { width: 3, depth: 3, height: 6 } },
        { name: 'C', grid: { width: 2, depth: 2, height: 6 } },
      ],
      bins: [
        { label: 'Fill', width: 3, depth: 3, height: 3, drawer: 'B' },
        { label: 'Tray', width: 2, depth: 2, height: 3 },
        { label: 'Tray', width: 2, depth: 2, height: 3, drawer: 'A' },
      ],
    }).data;
    expect(data?.drawers.flatMap((drawer) => drawer.stashed)).toEqual([]);
    expect(data?.drawers.map((drawer) => drawer.bins.length)).toEqual([1, 1, 1]);
  });

  it('sends a bin that may not turn to the drawer that holds it as given, and keeps turn in its link', async () => {
    const result = run({
      drawers: [
        { name: 'Narrow', grid: { width: 1, depth: 4, height: 6 } },
        { name: 'Wide', grid: { width: 4, depth: 1, height: 6 } },
      ],
      bins: [{ label: 'Knives', width: 4, depth: 1, height: 3, turn: false }],
    });
    const data = planDrawersData.parse(result.data);
    expect(data.drawers.map((drawer) => [drawer.name, drawer.bins.length])).toEqual([
      ['Narrow', 0],
      ['Wide', 1],
    ]);
    expect(data.drawers[1].bins[0]).toMatchObject({ width: 4, depth: 1 });
    const wide = await decodePlanLink(
      data.drawers[1].link.slice(data.drawers[1].link.indexOf('=') + 1)
    );
    expect(isOk(wide) && wide.value.input.bins).toEqual([
      { label: 'Knives', width: 4, depth: 1, height: 3, turn: false },
    ]);

    const narrowOnly = planDrawersData.parse(
      run({
        drawers: [{ name: 'Narrow', grid: { width: 1, depth: 4, height: 6 } }],
        bins: [{ label: 'Knives', width: 4, depth: 1, height: 3, turn: false }],
      }).data
    );
    expect(narrowOnly.drawers[0].stashed).toEqual([]);
    expect(narrowOnly.left).toEqual([
      { label: 'Knives', reason: 'larger than the floor of each drawer that it can go in' },
    ]);
  });

  it('moves the twin that may not turn, when its drawer placed the twin that may', () => {
    const result = run({
      drawers: [
        { name: 'A', grid: { width: 4, depth: 4, height: 6 } },
        { name: 'B', grid: { width: 3, depth: 1, height: 6 } },
      ],
      bins: [
        { label: 'Tray', width: 2, depth: 4, height: 3, turn: false, drawer: 'A' },
        { label: 'Knife', width: 3, depth: 1, height: 3, turn: false },
        { label: 'Knife', width: 3, depth: 1, height: 3 },
      ],
    });
    const data = planDrawersData.parse(result.data);
    expect(data.left).toEqual([]);
    expect(data.drawers.map((drawer) => drawer.stashed)).toEqual([[], []]);
    expect(data.drawers[1].bins).toMatchObject([{ label: 'Knife', width: 3, depth: 1 }]);
  });

  it('sizes each drawer in half units when a bin has half units', async () => {
    const result = run({
      drawers: [{ name: 'Small', drawer: { width: 64, depth: 64, unit: 'mm' } }],
      bins: [{ label: 'Half', width: 1.5, depth: 1.5, height: 3 }],
    });
    expect(result.data?.left).toEqual([]);
    expect(result.data?.drawers[0].grid).toEqual({ width: 1.5, depth: 1.5 });
    expect(result.data?.drawers[0].bins).toHaveLength(1);
  });

  it('keeps a bin in the drawer that it names, in the stash when it finds no place', () => {
    const result = run({
      drawers: [
        { name: 'A', grid: { width: 3, depth: 3, height: 6 } },
        { name: 'B', grid: { width: 3, depth: 3, height: 6 } },
      ],
      bins: [{ label: 'Tray', width: 2, depth: 2, height: 3, drawer: 'A', count: 2 }],
    });
    expect(result.data?.drawers[0].stashed).toEqual([
      { label: 'Tray', reason: 'no room left on its layer' },
    ]);
    expect(result.data?.drawers[1].bins).toEqual([]);
    expect(result.content).toContain('In its stash, not placed: Tray (no room left on its layer).');
  });

  it('fits the grid of a measured drawer', () => {
    const data = run({
      drawers: [{ name: 'Wide', drawer: { width: 300, depth: 200, height: 60, unit: 'mm' } }],
      bins: [{ label: 'Tape', width: 2, depth: 2, height: 6 }],
    }).data;
    expect(data?.drawers[0].grid).toEqual({ width: 7, depth: 4 });
    expect(data?.drawers[0].heightUnits).toBe(8.57);
  });

  it('refuses a drawer with no size, and names it', () => {
    const result = run({ drawers: [{ name: 'Empty' }], bins: [] });
    expect(result.isError).toBe(true);
    expect(result.content).toBe('Drawer "Empty": Give either a measured drawer or a grid size.');
  });

  it('refuses names that the call does not hold, at the schema', () => {
    const bad = (more: object) => planDrawersInput.safeParse({ ...trolley, ...more }).success;
    expect(bad({ drawers: [trolley.drawers[0], { ...trolley.drawers[1], name: 'top' }] })).toBe(
      false
    );
    expect(bad({ bins: [{ label: 'X', width: 1, depth: 1, height: 3, drawer: 'Cellar' }] })).toBe(
      false
    );
    expect(bad({ bins: [{ label: 'X', width: 1, depth: 1, height: 3, layer: 2 }] })).toBe(false);
    expect(bad({ bins: [{ label: 'X', width: 1, depth: 1, height: 3, count: 241 }] })).toBe(false);
    expect(bad({ bins: [{ label: 'X', width: 1, depth: 1, height: 3, category: 'Bitz' }] })).toBe(
      false
    );
    expect(bad({ categories: ['Bits', 'bits'], bins: [] })).toBe(false);
    expect(bad({})).toBe(true);
  });
});
