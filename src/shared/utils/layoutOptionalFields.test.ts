import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Layout } from '@/core/types';
import { salvageImport } from './validationSalvage';
import { validateImport } from './validationImport';

type Json = Record<string, unknown>;

const CORNER = { kind: 'notch', w: 42, d: 42 };
const NO_CUT = { kind: 'none' };

const fullExample = JSON.parse(
  readFileSync('docs/schemas/examples/layout-full.json', 'utf8')
) as Layout;
const { drawer } = fullExample;

/** The full example, with the optional fields that it leaves out. */
const FULL: Json = {
  ...fullExample,
  lowProfileBase: true,
  activeBaseplateId: null,
  folderId: 'folder-1',
  drawer: {
    ...drawer,
    gridShiftX: -3,
    gridShiftY: 3,
    outline: {
      ...drawer.outline,
      authoring: { kind: 'corners', corners: { tl: NO_CUT, tr: CORNER, bl: NO_CUT, br: NO_CUT } },
    },
  },
};

const at = (layout: unknown, path: string): unknown =>
  path.split('.').reduce<unknown>((value, key) => (value as Json)[key], layout);

function withValue(path: string, value: unknown): Json {
  const copy = structuredClone(FULL);
  const keys = path.split('.');
  const parent = at({ copy }, ['copy', ...keys.slice(0, -1)].join('.')) as Json;
  parent[keys[keys.length - 1]] = value;
  return copy;
}

describe('the optional fields of a layout', () => {
  it('come through a layout that has each of them', () => {
    const result = salvageImport(FULL);
    if (!result.valid) throw new Error('expected a valid layout');
    expect(result.salvaged).toEqual([]);
    const { baseplateParams: _plate, ...rest } = FULL;
    expect(result.layout).toMatchObject(rest);
  });

  it.each([
    ['printBedDepth', [null, 'abc', 0, 1e300, {}]],
    ['magnetAnchor', [null, 'middle', 1]],
    ['lowProfileBase', [null, 'yes', 1]],
    ['purpose', [null, 1, {}]],
    ['baseplateParams', [null, 'abc', []]],
    ['activeBaseplateId', [1, {}]],
    ['folderId', [1, {}]],
    ['drawer.fractionalEdgeX', [null, 'middle', 1]],
    ['drawer.fractionalEdgeY', [null, 'middle', 1]],
    ['drawer.gridShiftX', [null, 'abc', {}]],
    ['drawer.gridShiftY', [null, 'abc', {}]],
    ['drawer.measuredMm', [null, 'abc', {}, { width: 400 }, { depth: 1e300, height: null }]],
    ['drawer.measuredMm.height', [null, 'abc', 1e300]],
  ])('are checked, and a damaged one is left out alone: %s', (path, values) => {
    for (const value of values) {
      const damaged = withValue(path, value);
      expect(validateImport(damaged)).toEqual({
        valid: false,
        errors: [expect.stringContaining(path)],
      });
      const result = salvageImport(damaged);
      if (!result.valid) throw new Error('expected the salvage to succeed');
      expect(result.salvaged).toEqual([expect.stringMatching(`^${path} .* was removed$`)]);
      expect(result.layout).toEqual(
        (salvageImport(withValue(path, undefined)) as typeof result).layout
      );
    }
  });

  it('are left out also when the damaged value has many levels', () => {
    let deep: Json = {};
    for (let level = 0; level < 20_000; level++) deep = { deep };
    const result = salvageImport({ ...FULL, purpose: deep });
    expect(result.valid && result.salvaged).toEqual(['purpose is not valid and was removed']);
  });

  it('gives the default bed for a bed size that no printer has', () => {
    const result = validateImport({ ...FULL, printBedSize: 1e9 });
    expect(result.valid && result.layout.printBedSize).toBe(256);
  });

  it('leaves out only the notes of the outline that an editor cannot read', () => {
    const authoringOf = (path: string, value: unknown): unknown => {
      const result = validateImport(withValue(path, value));
      if (!result.valid) throw new Error('expected a valid layout');
      expect(result.layout.drawer.outline?.vertices).toEqual(drawer.outline?.vertices);
      return result.layout.drawer.outline?.authoring;
    };
    for (const value of [null, 'pen', {}, { kind: 'brush' }]) {
      expect(authoringOf('drawer.outline.authoring', value)).toBeUndefined();
    }
    const path = 'drawer.outline.authoring.corners';
    const cuts = { tl: NO_CUT, tr: CORNER, bl: { kind: 'radius', r: 600 } };
    for (const value of [null, cuts, { ...cuts, br: {} }, { ...cuts, br: { kind: 'chamfer' } }]) {
      expect(authoringOf(path, value)).toEqual({ kind: 'corners' });
    }
    const corners = { ...cuts, br: { kind: 'chamfer', size: 600 } };
    expect(authoringOf(path, corners)).toEqual({ kind: 'corners', corners });
  });

  it('leaves out a damaged mark or clearance of a bin', () => {
    const [first, ...others] = fullExample.bins;
    const marks = { extendToMargin: 1, halfTurned: null, locked: 'yes', printed: {} };
    const damaged = { ...first, ...marks, clearanceHeight: 'abc' };
    const result = validateImport({ ...FULL, bins: [damaged, ...others] });
    if (!result.valid) throw new Error('expected a valid layout');
    for (const key of [...Object.keys(marks), 'clearanceHeight']) {
      expect(result.layout.bins[0]).not.toHaveProperty(key);
    }
  });
});
