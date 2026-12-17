import { describe, expect, it } from 'vitest';
import {
  exportElsewhere,
  openedExport,
  prepareBaseplateExport,
  prepareExport,
  prepareLayoutExport,
} from './openExport';
import type { BaseplateExportFacts, ExportFacts, LayoutExportFacts } from './openExport';

const facts: ExportFacts = {
  name: 'Screw bin',
  savedFormat: 'stl',
  colors: false,
  imprints: false,
  plates: 0,
  splitByDefault: null,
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
  overBed: 0,
};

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
    expect(reason(prepareBaseplateExport({ ...plate, overBed: 2 }, { kind: 'baseplate' }))).toBe(
      "2 pieces of the plate's split are larger than the reader's print bed, so the baseplate page keeps its export off. Tell the reader to change the split on the baseplate page, or reset it."
    );
    expect(
      reason(prepareBaseplateExport({ ...plate, overBed: 1 }, { kind: 'baseplate' }))
    ).toContain("One piece of the plate's split is larger");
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
