import { describe, expect, it } from 'vitest';
import {
  exportElsewhere,
  openedExport,
  prepareBaseplateExport,
  prepareDesignsExport,
  prepareExport,
  prepareLayoutExport,
} from './openExport';
import type {
  BaseplateExportFacts,
  DesignsExportFacts,
  ExportFacts,
  LayoutExportFacts,
  SizeFacts,
  SizePlan,
} from './openExport';

const axisCount = ({ from, to, step }: { from: number; to: number; step: number }): number =>
  Math.floor((to - from) / step + 1e-6) + 1;

const sizeFacts = (plan: Partial<SizePlan> = {}): SizeFacts => ({
  height: 3,
  side: { min: 0.5, max: 50, grain: 0.5 },
  tall: { min: 2, max: 50, grain: 0.01 },
  flat: false,
  maxSizes: 5000,
  count: ({ width, depth, height }) => axisCount(width) * axisCount(depth) * axisCount(height),
  plan: () => ({ bins: 6, turned: 3, unbuildable: 0, cut: 0, ...plan }),
});

const facts: ExportFacts = {
  name: 'Screw bin',
  savedFormat: 'stl',
  colors: false,
  imprints: false,
  plates: 0,
  splitByDefault: null,
  sizes: sizeFacts(),
};

const reason = (prepared: ReturnType<typeof prepareExport>): string =>
  prepared.kind === 'refused' && prepared.data.outcome === 'refused' ? prepared.data.reason : '';

describe('prepareExport', () => {
  it('keeps the format that the design last used, and the window prints a fitting bin whole', () => {
    expect(prepareExport(facts, { kind: 'design' })).toEqual({
      kind: 'ready',
      export: { kind: 'design', name: 'Screw bin', format: 'stl', split: null },
    });
    expect(prepareExport(facts, { kind: 'design', format: 'step' })).toMatchObject({
      export: { format: 'step' },
    });
  });

  it("takes the window's own split choice, or the chat's when the window offers one", () => {
    const large = { ...facts, splitByDefault: false };
    expect(prepareExport(large, { kind: 'design' })).toMatchObject({ export: { split: false } });
    expect(prepareExport(large, { kind: 'design', split: true })).toMatchObject({
      export: { split: true },
    });
    expect(reason(prepareExport(facts, { kind: 'design', split: true }))).toContain(
      'offers no split for this design'
    );
    expect(reason(prepareExport(facts, { kind: 'design', split: true }))).toContain(
      'a slanted bin prints whole'
    );
  });

  it('refuses the formats that the window turns off', () => {
    const colors = { ...facts, colors: true, savedFormat: '3mf' as const };
    expect(reason(prepareExport(colors, { kind: 'design', format: 'stl' }))).toContain(
      'only 3MF carries'
    );
    expect(prepareExport(colors, { kind: 'design' })).toMatchObject({ export: { format: '3mf' } });
    const imprints = { ...facts, imprints: true };
    expect(reason(prepareExport(imprints, { kind: 'design', format: 'step' }))).toContain(
      'STEP cannot carry'
    );
    expect(prepareExport(imprints, { kind: 'design', format: 'stl' }).kind).toBe('ready');
  });

  it('with no format given, takes the one that the window switches to', () => {
    const colors = { ...facts, colors: true, savedFormat: 'stl' as const };
    expect(prepareExport(colors, { kind: 'design' })).toMatchObject({ export: { format: '3mf' } });
    const imprints = { ...facts, imprints: true, savedFormat: 'step' as const };
    expect(prepareExport(imprints, { kind: 'design' })).toMatchObject({
      export: { format: 'stl' },
    });
  });

  it('opens label plates only for a design with plates, and with no split', () => {
    expect(reason(prepareExport(facts, { kind: 'labelPlates' }))).toContain('no label plates');
    const plated = { ...facts, plates: 3 };
    expect(prepareExport(plated, { kind: 'labelPlates', format: '3mf' })).toEqual({
      kind: 'ready',
      export: { kind: 'labelPlates', name: 'Screw bin', format: '3mf', split: null, plates: 3 },
    });
    expect(reason(prepareExport(plated, { kind: 'labelPlates', split: true }))).toContain(
      'take no split'
    );
  });

  it('refuses with no open design, and names the fields of an input that fails', () => {
    expect(reason(prepareExport(null, { kind: 'design' }))).toContain('No bin design is open');
    expect(reason(prepareExport(facts, { kind: 'drawer' }))).toContain('at "kind"');
    expect(reason(prepareExport(facts, { kind: 'design', folder: 'x' }))).toContain('at "folder"');
    expect(reason(prepareExport(facts, null))).toContain('Give kind');
  });
});

const layout: LayoutExportFacts = { name: 'Kitchen', windowShown: true, bins: 5, skipped: 2 };
const plate: BaseplateExportFacts = {
  name: 'Kitchen',
  savedFormat: '3mf',
  split: true,
  splitChoice: true,
  stack: false,
  overBed: [],
};
const overBed = (label: string, overWidthMm: number, overDepthMm = 0) => ({
  label,
  overWidthMm,
  overDepthMm,
});

describe('prepareLayoutExport', () => {
  it('opens with STL and counts the bins that the ZIP holds and leaves out', () => {
    expect(prepareLayoutExport(layout, { kind: 'layout' })).toEqual({
      kind: 'ready',
      export: { kind: 'layout', name: 'Kitchen', format: 'stl', split: null, bins: 5, skipped: 2 },
    });
    expect(prepareLayoutExport(layout, { kind: 'layout', format: '3mf' })).toMatchObject({
      export: { format: '3mf' },
    });
  });

  it('refuses what its window would not do', () => {
    expect(reason(prepareLayoutExport(null, { kind: 'layout' }))).toContain(
      'Ask the reader to save it, then call open_export again.'
    );
    expect(
      reason(prepareLayoutExport({ ...layout, windowShown: false }, { kind: 'layout' }))
    ).toContain('on a phone');
    expect(reason(prepareLayoutExport(layout, { kind: 'layout', split: true }))).toContain(
      'Leave split out'
    );
    expect(reason(prepareLayoutExport({ ...layout, bins: 0 }, { kind: 'layout' }))).toContain(
      'nothing to export'
    );
    expect(reason(prepareLayoutExport(layout, { kind: 'layout', folder: 'x' }))).toContain(
      'at "folder"'
    );
  });
});

describe('prepareBaseplateExport', () => {
  it("keeps the page's format and its split box, or the chat's choice", () => {
    expect(prepareBaseplateExport(plate, { kind: 'baseplate' })).toEqual({
      kind: 'ready',
      export: { kind: 'baseplate', name: 'Kitchen', format: '3mf', split: true },
    });
    expect(
      prepareBaseplateExport(plate, { kind: 'baseplate', format: 'stl', split: false })
    ).toMatchObject({ export: { format: 'stl', split: false } });
  });

  it('offers no split for a plate that fits, and refuses one', () => {
    const fits = { ...plate, split: false };
    expect(prepareBaseplateExport(fits, { kind: 'baseplate' })).toMatchObject({
      export: { split: null },
    });
    expect(reason(prepareBaseplateExport(fits, { kind: 'baseplate', split: true }))).toContain(
      'fits the reader'
    );
  });

  it('refuses a split with pieces past the print bed, as the page keeps its export off', () => {
    const two = { ...plate, overBed: [overBed('A1', 80), overBed('B1', 3, 79.2)] };
    expect(reason(prepareBaseplateExport(two, { kind: 'baseplate' }))).toBe(
      "2 pieces of the plate's split are larger than the reader's print bed: A1 (80 mm over), B1 (80 mm over). The baseplate page keeps its export off until each piece fits. Offer to change the split, or tell the reader to reset it on the baseplate page."
    );
    const one = { ...plate, overBed: [overBed('A1', 79.5)] };
    expect(reason(prepareBaseplateExport(one, { kind: 'baseplate' }))).toContain(
      "One piece of the plate's split is larger than the reader's print bed: A1 (80 mm over). "
    );
  });

  it('names five pieces past the print bed at most, and counts the others', () => {
    const labels = ['A1', 'B1', 'C1', 'D1', 'E1', 'F1'];
    const six = { ...plate, overBed: labels.map((label, i) => overBed(label, i + 1)) };
    const text = reason(prepareBaseplateExport(six, { kind: 'baseplate' }));
    expect(text).toContain("6 pieces of the plate's split are larger");
    expect(text).toContain('E1 (5 mm over), and 1 more. ');
    expect(text).not.toContain('F1');
  });

  it('keeps the whole refusal of many large pieces within the contract', () => {
    const longest = Array.from({ length: 10_000 }, () => overBed('CV100', 99_999.5));
    const prepared = prepareBaseplateExport({ ...plate, overBed: longest }, { kind: 'baseplate' });
    expect(reason(prepared)).toMatch(/reset it on the baseplate page\.$/);
    expect(reason(prepared).length).toBeLessThanOrEqual(400);
  });

  it('stacks the plates in STL and 3MF only, as the page does', () => {
    const stacked = { ...plate, stack: true };
    expect(prepareBaseplateExport(stacked, { kind: 'baseplate' })).toEqual({
      kind: 'ready',
      export: { kind: 'baseplate', name: 'Kitchen', format: '3mf', split: null, stacked: true },
    });
    expect(reason(prepareBaseplateExport(stacked, { kind: 'baseplate', split: true }))).toContain(
      'print stacked'
    );
    expect(prepareBaseplateExport(stacked, { kind: 'baseplate', format: 'step' })).toEqual({
      kind: 'ready',
      export: { kind: 'baseplate', name: 'Kitchen', format: 'step', split: true },
    });
  });
});

describe('the tool of each kind', () => {
  it("answers a kind of another tool with that tool's place", () => {
    expect(reason(prepareExport(facts, { kind: 'layout' }))).toContain('layout planner');
    expect(reason(prepareExport(facts, { kind: 'baseplate' }))).toContain('baseplate page');
    expect(reason(prepareLayoutExport(layout, { kind: 'design' }))).toContain('bin designer');
    expect(reason(prepareBaseplateExport(plate, { kind: 'labelPlates' }))).toContain(
      'bin designer'
    );
    expect(reason(prepareBaseplateExport(plate, { kind: 'layout' }))).toContain('layout planner');
    expect(exportElsewhere({ kind: 'toString' })).toEqual(exportElsewhere({ kind: 'design' }));
    expect(exportElsewhere(null)).toEqual(exportElsewhere({ kind: 'design' }));
  });

  it('gives the result only the fields of its kind', () => {
    expect(
      openedExport({
        kind: 'layout',
        name: 'Kitchen',
        format: 'stl',
        split: null,
        bins: 5,
        skipped: 0,
      })
    ).toEqual({
      outcome: 'opened',
      kind: 'layout',
      name: 'Kitchen',
      format: 'stl',
      split: null,
      bins: 5,
      skipped: 0,
    });
  });
});

describe('prepareExport with sizes', () => {
  const range = { from: 1, to: 3, step: 1 };

  it("plans the open design at each size, at the design's own height when height is left out", () => {
    expect(prepareExport(facts, { kind: 'design', sizes: { width: range, depth: range } })).toEqual(
      {
        kind: 'ready',
        export: {
          kind: 'design',
          name: 'Screw bin',
          format: 'stl',
          split: null,
          sizes: {
            width: range,
            depth: range,
            height: { from: 3, to: 3, step: 1 },
            bins: 6,
            turned: 3,
            unbuildable: 0,
            cut: 0,
          },
        },
      }
    );
  });

  it("refuses a range that the Several sizes view's fields would refuse or change", () => {
    const sized = (sizes: unknown): string =>
      reason(prepareExport(facts, { kind: 'design', sizes }));
    expect(sized({ width: { from: 0, to: 3, step: 1 }, depth: range })).toContain(
      'width runs from 0.5 to 50 grid units'
    );
    expect(sized({ width: range, depth: { from: 1, to: 3.2, step: 1 } })).toContain(
      'depth goes in steps of 0.5 grid units'
    );
    expect(sized({ width: { from: 3, to: 1, step: 1 }, depth: range })).toContain(
      'to is less than from'
    );
    expect(sized({ width: { from: 1, to: 3, step: 60 }, depth: range })).toContain(
      'sizes.width.step is at most 50 grid units'
    );
    expect(sized({ width: range, depth: range, height: { from: 1, to: 3, step: 1 } })).toContain(
      'height runs from 2 to 50 height units'
    );
    expect(
      sized({ width: range, depth: range, height: { from: 3, to: 4, step: 0.005 } })
    ).toContain('height goes in steps of 0.01');
    expect(sized({ width: { from: 1, to: Number.NaN, step: 1 }, depth: range })).toContain(
      'a problem at "sizes", "width", "to"'
    );
  });

  it('refuses more sizes than the window plans, and a set where no size holds the design', () => {
    const wide = { from: 0.5, to: 50, step: 0.5 };
    expect(
      reason(prepareExport(facts, { kind: 'design', sizes: { width: wide, depth: wide } }))
    ).toContain('These ranges make 10000 sizes, and the window takes at most 5000');
    const none = { ...facts, sizes: sizeFacts({ bins: 0, turned: 0, unbuildable: 9 }) };
    expect(
      reason(prepareExport(none, { kind: 'design', sizes: { width: range, depth: range } }))
    ).toContain('No size of these ranges can hold the design');
  });

  it('refuses a split, a height for a tile, and sizes on any kind but design', () => {
    const sizes = { width: range, depth: range };
    expect(reason(prepareExport(facts, { kind: 'design', sizes, split: true }))).toContain(
      'takes no split'
    );
    const tile = { ...facts, sizes: { ...sizeFacts(), flat: true } };
    expect(
      reason(prepareExport(tile, { kind: 'design', sizes: { ...sizes, height: range } }))
    ).toContain('base-only tile');
    expect(prepareExport(tile, { kind: 'design', sizes }).kind).toBe('ready');
    expect(reason(prepareExport(facts, { kind: 'labelPlates', sizes }))).toContain(
      'sizes is only for kind design'
    );
  });

  it('keeps the format checks of the one size', () => {
    const colors = { ...facts, colors: true, savedFormat: '3mf' as const };
    const sizes = { width: range, depth: range };
    expect(reason(prepareExport(colors, { kind: 'design', format: 'stl', sizes }))).toContain(
      'only 3MF carries'
    );
  });

  it('gives the window its sizes', () => {
    const prepared = prepareExport(facts, {
      kind: 'design',
      sizes: { width: range, depth: range },
    });
    if (prepared.kind !== 'ready') throw new Error('refused');
    expect(openedExport(prepared.export)).toMatchObject({ sizes: { bins: 6, turned: 3 } });
  });
});

describe('prepareDesignsExport', () => {
  const library: DesignsExportFacts = {
    names: new Map([
      ['a', 'Pegs'],
      ['b', 'Whisks'],
      ['c', 'Toothpicks'],
    ]),
    openingFormat: (ids) => (ids.includes('c') ? '3mf' : 'stl'),
    plan: (ids, format) => ({
      ready: ids.filter((id) => id !== 'b' || format !== 'step').length,
      skipped: ids.filter((id) => id === 'b' && format === 'step').length,
    }),
  };

  it('opens with the format of the designs, and counts what the window leaves out', () => {
    expect(prepareDesignsExport(library, { kind: 'designs', designIds: ['a', 'b'] })).toEqual({
      kind: 'ready',
      export: {
        kind: 'designs',
        name: '',
        format: 'stl',
        split: null,
        designs: 2,
        skipped: 0,
        designIds: ['a', 'b'],
      },
    });
    expect(prepareDesignsExport(library, { kind: 'designs', designIds: ['a', 'c'] })).toMatchObject(
      { export: { format: '3mf' } }
    );
    expect(
      prepareDesignsExport(library, { kind: 'designs', designIds: ['a', 'b'], format: 'step' })
    ).toMatchObject({ export: { designs: 1, skipped: 1 } });
  });

  it('refuses an id that the device does not hold, a repeated id and a split', () => {
    const named = (input: unknown): string => reason(prepareDesignsExport(library, input));
    expect(named({ kind: 'designs', designIds: ['a', 'gone'] })).toContain(
      'no saved design with the id "gone"'
    );
    expect(named({ kind: 'designs', designIds: ['a', 'a'] })).toContain('more than once');
    expect(named({ kind: 'designs', designIds: ['a'], split: true })).toContain('takes no split');
    expect(named({ kind: 'designs' })).toContain('Give designIds');
    expect(named({ kind: 'design', designIds: ['a'] })).toContain(
      'designIds is only for kind designs'
    );
    expect(named({ kind: 'designs', designIds: [] })).toContain('Give kind');
  });

  it('refuses a set that the window would leave out whole, and an unread library', () => {
    expect(
      reason(prepareDesignsExport(library, { kind: 'designs', designIds: ['b'], format: 'step' }))
    ).toContain('can export none of these designs as STEP');
    expect(reason(prepareDesignsExport(null, { kind: 'designs', designIds: ['a'] }))).toContain(
      'could not read'
    );
  });

  it('answers in the other tools that saved designs export from the bin designer', () => {
    expect(reason(prepareExport(facts, { kind: 'designs', designIds: ['a'] }))).toContain(
      'Ask the reader to open Bins'
    );
    expect(exportElsewhere({ kind: 'designs' })).toMatchObject({
      reason: expect.stringContaining('export window of saved designs'),
    });
  });
});
