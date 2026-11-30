import { describe, expect, it } from 'vitest';
import { prepareCutoutChanges } from './cutoutChanges';
import type { CutoutRules } from './cutoutChanges';

type Settings = Record<string, unknown>;
type Pocket = { id: string; shape: string; x: number; label?: string; zIndex?: number };

const list = (params: Settings): Pocket[] => params.cutouts as Pocket[];

// An editor that stacks a new pocket on top, merges updates, and refuses a pocket past x 100.
const rules: CutoutRules = {
  design: {
    migrate: (params) => params,
    check: (params) =>
      list(params).some((p) => p.x > 100) ? { path: 'cutouts', reason: 'Off the floor.' } : null,
    defaults: () => ({}),
    write: (params, patch) => ({ ...params, ...patch }),
    limits: () => null,
    shape: () => null,
  },
  add: (params, pocket, id) => ({
    ...params,
    cutouts: [...list(params), { ...pocket, id, zIndex: list(params).length }],
  }),
  update: (params, id, patch) => ({
    ...params,
    cutouts: list(params).map((p) => (p.id === id ? { ...p, ...patch } : p)),
  }),
  remove: (params, id) => ({ ...params, cutouts: list(params).filter((p) => p.id !== id) }),
  newId: () => 'n1',
};

const open: Settings = {
  cutouts: [
    { id: 'p1', shape: 'rectangle', x: 5, label: '' },
    { id: 'm1', shape: 'mesh', x: 30 },
  ],
};
const run = (set: { path: string; value: unknown }[], params: Settings | null = open) =>
  prepareCutoutChanges(params, { summary: 'Change the pockets', set }, rules);

const pocket = { shape: 'circle', x: 10, y: 10, width: 8, depth: 8 };

describe('prepareCutoutChanges', () => {
  it('adds, changes and removes pockets in order, and lists each as a row', () => {
    const prepared = run([
      { path: 'new.1', value: pocket },
      { path: 'new.1.x', value: 1 },
    ]);
    expect(prepared).toMatchObject({ kind: 'refused', data: { path: 'new.1.x' } });

    const done = run([
      { path: 'new.1', value: pocket },
      { path: 'p1.x', value: 12 },
      { path: 'm1', value: null },
    ]);
    if (done.kind !== 'preview') throw new Error(JSON.stringify(done));
    expect(done.rows.map((r) => [r.kind, r.id])).toEqual([
      ['change', 'p1'],
      ['add', 'n1'],
      ['remove', 'm1'],
    ]);
    expect(Object.keys(done.patch)).toEqual(['cutouts']);
    expect(list(done.params).map((p) => p.id)).toEqual(['p1', 'n1']);
  });

  it('refuses a pocket that is not there, a field it does not take, and a second new.<n> of one number', () => {
    expect(run([{ path: 'p9.x', value: 1 }])).toMatchObject({
      kind: 'refused',
      data: { path: 'p9.x' },
    });
    expect(run([{ path: 'm1.width', value: 9 }])).toMatchObject({
      kind: 'refused',
      data: { path: 'm1.width', reason: expect.stringContaining('only moves') },
    });
    expect(run([{ path: 'p1.color', value: 'red' }])).toMatchObject({ data: { path: 'p1.color' } });
    expect(run([{ path: 'p1', value: { x: 1 } }])).toMatchObject({ data: { path: 'p1' } });
    expect(
      run([
        { path: 'new.1', value: pocket },
        { path: 'new.1', value: pocket },
      ])
    ).toMatchObject({ kind: 'refused', data: { reason: expect.stringContaining('already') } });
  });

  it("refuses what the designer's own checks refuse, and a design that is not open", () => {
    expect(run([{ path: 'p1.x', value: 101 }])).toMatchObject({
      kind: 'refused',
      data: { path: 'cutouts', reason: 'Off the floor.' },
    });
    expect(run([{ path: 'p1.x', value: 1 }], null)).toMatchObject({
      kind: 'refused',
      data: { path: null },
    });
  });

  it('refuses when a step of the editor throws, and writes nothing', () => {
    const broken: CutoutRules = {
      ...rules,
      update: () => {
        throw new Error('broken');
      },
    };
    expect(
      prepareCutoutChanges(open, { summary: 'S', set: [{ path: 'p1.x', value: 2 }] }, broken)
    ).toMatchObject({ kind: 'refused', data: { path: null } });
  });

  it('gives no rows for a change that leaves the floor as it is', () => {
    const same = run([{ path: 'p1.x', value: 5 }]);
    expect(same).toMatchObject({ kind: 'preview', rows: [] });
  });
});
