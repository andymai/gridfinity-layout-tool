import { describe, expect, it } from 'vitest';
import { isOk } from '@/core/result';
import { buildPlanLayout } from '@/shared/plan/buildPlanLayout';
import { planInput } from '@/shared/plan/planInput';
import { PLAN_HASH_PREFIX, decodePlanLink } from '@/shared/plan/planLink';
import type { Layout } from '@/core/types';
import { runDrawerFit } from './drawerFit';
import { planHandle, runPlanLayout } from './planLayout';

const context = { origin: 'https://example.test' };
const plan = planInput.parse({
  grid: { width: 2, depth: 2, height: 6 },
  bins: [
    { label: 'Big', width: 2, depth: 2, height: 3 },
    { label: 'Extra', width: 1, depth: 1, height: 3 },
  ],
});

describe('runPlanLayout', () => {
  it('reports the stash with its reasons and links to the door origin', () => {
    const result = runPlanLayout(plan, context);
    expect(result.content).toContain(
      'In the stash, not placed: Extra (no room left on its layer).'
    );
    expect(result.plan?.stashed).toEqual([{ label: 'Extra', reason: 'no room left on its layer' }]);
    expect(result.plan?.link).toMatch(/^https:\/\/example\.test\/#plan=v4\./);
  });

  const stacked = (height?: number) =>
    planInput.parse({
      grid: { width: 2, depth: 2, ...(height === undefined ? {} : { height }) },
      bins: [
        { label: 'Low', width: 2, depth: 2, height: 3 },
        { label: 'High', width: 2, depth: 2, height: 4, layer: 2 },
      ],
    });

  it('stashes a bin whose stack would be higher than the drawer, with that reason', () => {
    const result = runPlanLayout(stacked(6), context);
    expect(result.plan?.stashed).toEqual([
      { label: 'High', reason: 'its stack would be higher than the drawer' },
    ]);
    expect(result.content).toContain('The tallest stack is 3 of 6 height units.');
    expect(result.data?.stack).toEqual({ tallest: 3, drawer: 6, drawerHeightGiven: true });
  });

  it('gives the height of the tallest stack against the drawer height', () => {
    const fits = runPlanLayout(stacked(7), context);
    expect(fits.plan?.stashed).toEqual([]);
    expect(fits.content).toContain('The tallest stack is 7 of 7 height units.');
    expect(fits.data?.stack).toEqual({ tallest: 7, drawer: 7, drawerHeightGiven: true });
  });

  it('says so when the call gives no drawer height', () => {
    const result = runPlanLayout(stacked(), context);
    expect(result.content).toContain(
      'The tallest stack is 7 of 12 height units. The call gives no drawer height, so the plan uses the default.'
    );
    expect(result.data?.stack.drawerHeightGiven).toBe(false);
    const measured = runPlanLayout(
      planInput.parse({
        drawer: { width: 100, depth: 100, height: 50, unit: 'mm' },
        bins: [{ label: 'Low', width: 1, depth: 1, height: 3 }],
      }),
      context
    );
    expect(measured.data?.stack.drawerHeightGiven).toBe(true);
  });

  it('keeps the reasons of a higher bin that has no room or no support', () => {
    const noSupport = runPlanLayout(
      planInput.parse({
        grid: { width: 2, depth: 2, height: 12 },
        bins: [
          { label: 'Low', width: 1, depth: 1, height: 3 },
          { label: 'Float', width: 2, depth: 2, height: 3, layer: 2 },
        ],
      }),
      context
    );
    expect(noSupport.plan?.stashed[0].reason).toContain('hold it fully and evenly');
    const noRoom = runPlanLayout(
      planInput.parse({
        grid: { width: 2, depth: 2, height: 12 },
        bins: [
          { label: 'Low', width: 2, depth: 2, height: 3 },
          { label: 'Up', width: 2, depth: 2, height: 3, layer: 2 },
          { label: 'Wide', width: 2, depth: 2, height: 3, layer: 2 },
        ],
      }),
      context
    );
    expect(noRoom.plan?.stashed[0].reason).toBe('no room left on its layer');
    expect(
      runPlanLayout(planInput.parse({ grid: { width: 2, depth: 2 }, bins: [] }), context).content
    ).not.toContain('tallest stack');
  });

  it('names the bins with no stacking lip, and says that the save makes their designs', () => {
    const result = runPlanLayout(
      planInput.parse({
        grid: { width: 8, depth: 5 },
        bins: [
          { label: 'Spatulas', width: 8, depth: 1, height: 6, stackingLip: false, count: 2 },
          { label: 'Ladles', width: 8, depth: 2, height: 6, stackingLip: false },
          { label: 'Spoons', width: 2, depth: 1, height: 6, stackingLip: true },
        ],
      }),
      context
    );
    expect(result.content).toContain(
      'No stacking lip: 2 x Spatulas, Ladles. When the reader saves the plan, the app makes a design with no stacking lip for each size of these bins and links the bins to it.'
    );
    expect(result.plan?.link).toMatch(/#plan=v8\./);
    expect(runPlanLayout(plan, context).content).not.toContain('No stacking lip');
  });

  it('promises no design for a bin with no lip in the stash', () => {
    const { content } = runPlanLayout(
      planInput.parse({
        grid: { width: 4, depth: 2 },
        bins: [{ label: 'Rolling pin', width: 9, depth: 1, height: 6, stackingLip: false }],
      }),
      context
    );
    expect(content).toContain('before the save: Rolling pin.');
    expect(content).not.toContain('No stacking lip:');
  });

  it('names the categories with their colors when the plan gives them', () => {
    const result = runPlanLayout(
      planInput.parse({ ...plan, categories: ['Meters', 'Probes'] }),
      context
    );
    expect(result.content).toContain(
      'Categories and their colors: Meters (coral), Probes (orange).'
    );
  });

  it('names a category that no single block holds, and the free space', () => {
    const result = runPlanLayout(
      planInput.parse({
        grid: { width: 4, depth: 4 },
        categories: ['Boxes', 'Cubes'],
        bins: [
          { label: 'Box', width: 3, depth: 3, height: 3, category: 'Boxes', use: 'everyday' },
          { label: 'Cube', width: 1, depth: 1, height: 3, category: 'Cubes', count: 6 },
        ],
      }),
      context
    );
    expect(result.content).toContain(
      'No single block held each of these categories, so the plan splits them: Cubes in 2 blocks.'
    );
    expect(result.content).toContain(
      'Free on layer 1: 1 of 16 grid cells; the largest free area is 1 x 1 units.'
    );
    expect(result.data?.splits).toEqual([{ category: 'Cubes', layer: 1, blocks: 2 }]);
    expect(result.data?.free).toEqual({
      cells: 1,
      totalCells: 16,
      largest: { width: 1, depth: 1 },
    });
    const unnamed = runPlanLayout(
      planInput.parse({
        grid: { width: 4, depth: 4 },
        bins: [
          { label: 'Box', width: 3, depth: 3, height: 3 },
          { label: 'Cube', width: 1, depth: 1, height: 3, count: 6 },
        ],
      }),
      context
    );
    expect(unnamed.content).toMatch(
      /No single block held all the bins, so the plan splits them: layer 1 in \d blocks\./
    );
    expect(unnamed.data?.splits).toHaveLength(1);
    expect(unnamed.data?.splits[0]).toMatchObject({ category: null, layer: 1 });
  });

  describe('print bed', () => {
    const drawer = { width: 520, depth: 400, unit: 'mm' };
    const bins = [
      { label: 'Tray', width: 8, depth: 2, height: 3, count: 2 },
      { label: 'Big', width: 5, depth: 5, height: 3 },
      { label: 'Small', width: 1, depth: 1, height: 3, count: 3 },
    ];

    it('names the bins that are larger than the bed of the call, with their largest piece', () => {
      const result = runPlanLayout(
        planInput.parse({ drawer, bins, bed: { width: 180, unit: 'mm' } }),
        context
      );
      expect(result.data?.bedMm).toEqual({ width: 180, depth: 180 });
      expect(result.data?.printInPieces).toEqual([
        {
          label: 'Tray',
          width: 8,
          depth: 2,
          count: 2,
          pieces: 2,
          pieceSize: { width: 4, depth: 2 },
        },
        {
          label: 'Big',
          width: 5,
          depth: 5,
          count: 1,
          pieces: 4,
          pieceSize: { width: 2.5, depth: 2.5 },
        },
      ]);
      expect(result.content).toContain(
        'Larger than the 180 x 180 mm print bed: 2 x Tray (8 x 2 units, in 2 pieces of 4 x 2); Big (5 x 5 units, in 4 pieces of 2.5 x 2.5).'
      );
      expect(result.plan?.link).toContain('#plan=v6.');
    });

    it('checks the default bed when the call names none, and keeps the link version', () => {
      const result = runPlanLayout(planInput.parse({ drawer, bins }), context);
      expect(result.data?.bedMm).toEqual({ width: 256, depth: 256 });
      expect(result.data?.printInPieces.map((bin) => bin.label)).toEqual(['Tray']);
      expect(result.content).toContain('Larger than the 256 x 256 mm print bed: 2 x Tray');
      expect(result.plan?.link).toContain('#plan=v4.');
    });

    it('says that each bin fits only when the call names a bed', () => {
      const small = [{ label: 'Small', width: 2, depth: 2, height: 3 }];
      const named = runPlanLayout(
        planInput.parse({ drawer, bins: small, bed: { width: 220, depth: 200, unit: 'mm' } }),
        context
      );
      expect(named.data?.printInPieces).toEqual([]);
      expect(named.content).toContain('Each bin fits the 220 x 200 mm print bed in one piece.');
      const plain = runPlanLayout(planInput.parse({ drawer, bins: small }), context);
      expect(plain.content).not.toContain('print bed');
    });

    it('cuts only the side that is longer than the bed', () => {
      const result = runPlanLayout(
        planInput.parse({ drawer, bins, bed: { width: 220, depth: 120, unit: 'mm' } }),
        context
      );
      expect(result.data?.printInPieces).toEqual([
        {
          label: 'Tray',
          width: 8,
          depth: 2,
          count: 2,
          pieces: 2,
          pieceSize: { width: 4, depth: 2 },
        },
        {
          label: 'Big',
          width: 5,
          depth: 5,
          count: 1,
          pieces: 2,
          pieceSize: { width: 5, depth: 2.5 },
        },
      ]);
    });

    it('leaves out a bin that names a design, which can keep the bin whole', () => {
      const result = runPlanLayout(
        planInput.parse({
          drawer,
          bed: { width: 180, unit: 'mm' },
          bins: [{ label: 'Tray', width: 8, depth: 2, height: 3, design: 'tray' }],
        }),
        context
      );
      expect(result.data?.printInPieces).toEqual([]);
      expect(result.content).not.toContain('print bed');
      const mixed = runPlanLayout(
        planInput.parse({
          drawer,
          bed: { width: 180, unit: 'mm' },
          bins: [
            { label: 'Tray', width: 8, depth: 2, height: 3, design: 'tray' },
            { label: 'Small', width: 1, depth: 1, height: 3 },
          ],
        }),
        context
      );
      expect(mixed.content).toContain(
        'Each bin that names no design fits the 180 x 180 mm print bed in one piece. The bins that name a design are not checked.'
      );
    });

    it('agrees with the layout that the link opens', async () => {
      const result = runPlanLayout(
        planInput.parse({ drawer, bins, bed: { width: 220, depth: 120, unit: 'mm' } }),
        context
      );
      const decoded = await decodePlanLink((result.plan?.link ?? '').split('#plan=')[1]);
      if (!isOk(decoded)) throw new Error('The link does not decode.');
      const built = buildPlanLayout(decoded.value.input, decoded.value.arrangement);
      if (!isOk(built)) throw new Error('The plan does not build.');
      const { layout } = built.value;
      expect([layout.printBedSize, layout.printBedDepth]).toEqual([220, 120]);
      expect(result.data?.printInPieces.map((bin) => bin.label)).toEqual(['Tray', 'Big']);
    });
  });

  it('counts the bins that name a design, which the plan opens linked where it can', () => {
    const result = runPlanLayout(
      planInput.parse({
        grid: { width: 4, depth: 3 },
        bins: [
          { label: 'Pens', width: 2, depth: 1, height: 3, count: 2, design: 'pens' },
          { label: 'Bits', width: 1, depth: 1, height: 3 },
        ],
      }),
      context
    );
    expect(result.plan?.designBins).toBe(2);
    expect(result.content).toContain("2 bins name one of the reader's designs");
    expect(result.content).toContain('as a plain bin elsewhere');
    expect(result.plan?.link).toContain('#plan=v5.');
    const plain = runPlanLayout(
      planInput.parse({ grid: { width: 4, depth: 3 }, bins: [] }),
      context
    );
    expect(plain.plan).not.toHaveProperty('designBins');
    expect(plain.content).not.toContain("reader's designs");
  });

  it('names a plan by its content', () => {
    expect(planHandle(plan)).toBe(planHandle(planInput.parse(JSON.parse(JSON.stringify(plan)))));
    expect(planHandle(plan)).not.toBe(planHandle({ ...plan, title: 'Other' }));
  });

  it('says when a plan holds the drawer alone', () => {
    const result = runPlanLayout(
      planInput.parse({ drawer: { width: 560, depth: 470, height: 95, unit: 'mm' }, bins: [] }),
      context
    );
    expect(result.content).toBe(
      [
        'Planned "Drawer plan" on a 13 x 11 unit grid.',
        'Drawer 560 x 470 x 95 mm: the baseplate pads 7 mm at each side and 4 mm at the front and the back.',
        'No bins: the plan opens the empty drawer.',
        'Free on layer 1: 143 of 143 grid cells; the largest free area is 13 x 11 units.',
      ].join('\n')
    );
    expect(result.plan).toMatchObject({ grid: { width: 13, depth: 11 }, bins: [], stashed: [] });
  });

  it('refuses a plan too large for a link', () => {
    const rich = planInput.parse({
      grid: { width: 20, depth: 20 },
      bins: Array.from({ length: 60 }, (_, i) => ({
        label: `Bin ${i + 1}`,
        width: 1,
        depth: 1,
        height: 3,
        items: Array.from(
          { length: 20 },
          (_, k) => `Part ${i}-${k} ${(i * 7919 + k * 104729).toString(36)}`
        ),
      })),
    });
    const result = runPlanLayout(rich, context);
    expect(result.isError).toBe(true);
    expect(result.content).toContain('too large for a link');
  });
});

// A drawer-size answer gives the grid from drawer_fit and ends with this plan,
// so the link must open the grid that drawer_fit's text names.
describe('the drawer of a drawer-size answer', () => {
  const drawers = [
    { width: 52, depth: 44, height: 8, unit: 'cm' },
    { width: 380, depth: 510, unit: 'mm' },
    { width: 15, depth: 21, unit: 'in' },
    { width: 11.5, depth: 17, height: 3, unit: 'in' },
    { width: 330, depth: 400, unit: 'mm' },
  ] as const;

  function gridIn(content: string, name: string): [number, number] | null {
    const match = new RegExp(`${name} grid: ([\\d.]+) x ([\\d.]+) units`).exec(content);
    return match ? [Number(match[1]), Number(match[2])] : null;
  }

  async function opened(link: string): Promise<Layout> {
    const decoded = await decodePlanLink(link.split(PLAN_HASH_PREFIX)[1] ?? '');
    if (!isOk(decoded)) throw new Error(JSON.stringify(decoded.error));
    const built = buildPlanLayout(decoded.value.input, decoded.value.arrangement);
    if (!isOk(built)) throw new Error(JSON.stringify(built.error));
    return built.value.layout;
  }

  it.each(drawers)(
    'opens the grid that drawer_fit names for $width x $depth $unit',
    async (drawer) => {
      // drawer_fit takes mm or inches, so the model gives it centimeters times 10.
      const scale = drawer.unit === 'cm' ? 10 : 1;
      const height = 'height' in drawer ? drawer.height : undefined;
      const fit = runDrawerFit(
        {
          widthMm: drawer.width * scale,
          depthMm: drawer.depth * scale,
          ...(height === undefined ? {} : { heightMm: height * scale }),
          unit: drawer.unit === 'in' ? 'in' : 'mm',
        },
        context
      );
      const measured = /^Drawer: ([\d.]+) x ([\d.]+)(?: x ([\d.]+))? mm\.$/m.exec(fit.content);
      const choices = [
        { halfGrid: false, grid: gridIn(fit.content, 'Whole-unit') },
        { halfGrid: true, grid: gridIn(fit.content, 'Half-unit') },
      ];
      expect(choices[0].grid).not.toBeNull();
      for (const { halfGrid, grid } of choices) {
        if (grid === null) continue;
        const run = runPlanLayout(
          planInput.parse({ drawer, bins: [], ...(halfGrid ? { halfGrid } : {}) }),
          context
        );
        expect(run.plan?.grid).toEqual({ width: grid[0], depth: grid[1] });
        expect(run.content).toContain(`on a ${grid[0]} x ${grid[1]} unit grid`);
        const layout = await opened(run.plan?.link ?? '');
        expect([layout.drawer.width, layout.drawer.depth]).toEqual(grid);
        expect(layout.drawer.measuredMm).toEqual({
          width: Number(measured?.[1]),
          depth: Number(measured?.[2]),
          ...(measured?.[3] === undefined ? {} : { height: Number(measured[3]) }),
        });
        expect(layout.bins).toEqual([]);
      }
    }
  );

  // Under one grid unit, the half-unit grid is the only one, so the answer
  // recommends it and its plan link must open it.
  it.each([
    { width: 30, depth: 30, unit: 'mm' },
    { width: 21, depth: 50, unit: 'mm' },
    { width: 3.8, depth: 3.8, unit: 'cm' },
  ] as const)('opens the half-unit grid of a $width x $depth $unit drawer', async (drawer) => {
    const scale = drawer.unit === 'cm' ? 10 : 1;
    const fit = runDrawerFit(
      { widthMm: drawer.width * scale, depthMm: drawer.depth * scale },
      context
    );
    expect(gridIn(fit.content, 'Whole-unit')).toBeNull();
    const grid = gridIn(fit.content, 'Half-unit');
    if (grid === null) throw new Error(`drawer_fit names no half-unit grid:\n${fit.content}`);

    const run = runPlanLayout(planInput.parse({ drawer, bins: [], halfGrid: true }), context);
    expect(run.plan?.grid).toEqual({ width: grid[0], depth: grid[1] });
    const layout = await opened(run.plan?.link ?? '');
    expect([layout.drawer.width, layout.drawer.depth]).toEqual(grid);
    expect(layout.drawer.measuredMm).toEqual({
      width: drawer.width * scale,
      depth: drawer.depth * scale,
    });
    expect(layout.bins).toEqual([]);
  });
});
