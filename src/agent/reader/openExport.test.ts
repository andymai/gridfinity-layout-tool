import { describe, expect, it } from 'vitest';
import { prepareExport } from './openExport';
import type { ExportFacts } from './openExport';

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
    expect(reason(prepareExport(facts, { kind: 'layout' }))).toContain('at "kind"');
    expect(reason(prepareExport(facts, { kind: 'design', folder: 'x' }))).toContain('at "folder"');
    expect(reason(prepareExport(facts, null))).toContain('Give kind');
  });
});
