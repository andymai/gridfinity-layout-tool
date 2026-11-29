import { describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { gridUnits, mm } from '@/core/types';
import type { StoredBaseplateParams } from '@/core/types';
import { prepareBaseplateChanges } from './baseplateChanges';

const stored: StoredBaseplateParams = { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(2) };
const run = (set: { path: string; value: unknown }[]) =>
  prepareBaseplateChanges(stored, { summary: 'Change the plate', set });

describe('prepareBaseplateChanges', () => {
  it('sets each path on the settings as they are, and lists what moves', () => {
    const prepared = run([
      { path: 'paddingLeft', value: 5 },
      { path: 'magnetHoles', value: true },
      { path: 'screwHoles', value: { enabled: true, diameter: 3.4, headStyle: 'countersink' } },
      { path: 'screwHoles.diameter', value: 4 },
    ]);
    expect(prepared.kind).toBe('preview');
    if (prepared.kind !== 'preview') return;
    expect(prepared.params).toMatchObject({
      paddingLeft: 5,
      magnetHoles: true,
      screwHoles: { enabled: true, diameter: 4, headStyle: 'countersink' },
    });
    expect(prepared.changes).toEqual([
      { path: 'paddingLeft', from: 2, to: 5 },
      { path: 'magnetHoles', from: false, to: true },
      {
        path: 'screwHoles',
        from: undefined,
        to: { enabled: true, diameter: 4, headStyle: 'countersink' },
      },
      { path: 'screwHoles.diameter', from: undefined, to: 4 },
    ]);
    expect(stored.paddingLeft).toBe(2);
  });

  it('removes an optional setting with null', () => {
    const prepared = prepareBaseplateChanges(
      { ...DEFAULT_BASEPLATE_PARAMS, cornerRadius: mm(8) },
      { summary: 'Square corners', set: [{ path: 'cornerRadius', value: null }] }
    );
    expect(prepared.kind === 'preview' && prepared.params.cornerRadius).toBeUndefined();
  });

  it('refuses a setting that the plate does not have, such as the drawer size', () => {
    expect(run([{ path: 'drawer.width', value: 10 }])).toEqual({
      kind: 'refused',
      data: {
        outcome: 'refused',
        path: 'drawer.width',
        reason: 'drawer is not a baseplate setting.',
      },
    });
  });

  it('refuses a value that the layout command would refuse', () => {
    const prepared = run([{ path: 'paddingLeft', value: 500 }]);
    expect(prepared).toMatchObject({
      kind: 'refused',
      data: { outcome: 'refused', path: 'paddingLeft' },
    });
  });

  it('refuses a value that the app would quietly change', () => {
    const prepared = run([{ path: 'paddingAnchor', value: 'middle' }]);
    expect(prepared.kind).toBe('refused');
  });

  it('refuses an index past the end of a list, before it builds anything', () => {
    const split = prepareBaseplateChanges(
      { ...stored, splitOverride: { cols: [gridUnits(2), gridUnits(2)], rows: [gridUnits(3)] } },
      {
        summary: 'Split',
        set: [{ path: 'splitOverride.cols.4294967294', value: 1 }],
      }
    );
    expect(split).toMatchObject({
      kind: 'refused',
      data: { path: 'splitOverride.cols.4294967294' },
    });
  });

  it('refuses a split that does not fit the plate, and a list index that is not plain', () => {
    const drawer = { width: gridUnits(4), depth: gridUnits(3) };
    const split = (cols: number[], rows: number[]) =>
      prepareBaseplateChanges(
        stored,
        { summary: 'Split', set: [{ path: 'splitOverride', value: { cols, rows } }] },
        drawer
      );
    expect(split([1, 1], [3])).toMatchObject({ kind: 'refused', data: { path: 'splitOverride' } });
    expect(split([2, 2], [3]).kind).toBe('preview');
    const withSplit = {
      ...stored,
      splitOverride: { cols: [gridUnits(2), gridUnits(2)], rows: [gridUnits(3)] },
    };
    expect(
      prepareBaseplateChanges(withSplit, {
        summary: 'Split',
        set: [{ path: 'splitOverride.cols.01', value: 3 }],
      })
    ).toMatchObject({ kind: 'refused', data: { path: 'splitOverride.cols.01' } });
  });

  it('takes an object in any key order', () => {
    const prepared = run([
      { path: 'screwHoles', value: { headStyle: 'countersink', diameter: 3.4, enabled: true } },
    ]);
    expect(prepared.kind).toBe('preview');
  });

  it('takes nothing but the tool input, and names what does not fit it', () => {
    expect(prepareBaseplateChanges(stored, { summary: 'x', set: [] })).toMatchObject({
      kind: 'refused',
      data: { path: null, reason: expect.stringContaining('set:') },
    });
    expect(run([{ path: 'paddingLeft', value: Number.NaN }])).toMatchObject({
      kind: 'refused',
      data: { path: 'paddingLeft', reason: expect.stringContaining('value:') },
    });
  });
});
