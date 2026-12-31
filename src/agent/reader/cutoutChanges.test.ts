import { polygonBoxFromAcrossFlats } from '@/shared/utils/cutoutPolygon';
import { beforeEach, describe, expect, it } from 'vitest';
import { err, ok } from '@/core/result';
import {
  formatProposeCutoutChanges,
  holdsOwnCallOps,
  proposeCutoutChangesData,
  proposeCutoutChangesInput,
} from '@/agent/contract';
import type { NewPathPocket } from '@/agent/contract';
import type { ToolSetSpec } from '@/shared/types/toolSet';
import { prepareCutoutChanges } from './cutoutChanges';
import type { CutoutRules, ToolSetStep } from './cutoutChanges';
import type { TraceFit, TracedOutline } from './cutoutNew';

type Settings = Record<string, unknown>;
type Pocket = {
  id: string;
  shape: string;
  x: number;
  y?: number;
  width?: number;
  label?: string;
  zIndex?: number;
  rotation?: number;
  hidden?: boolean;
  cutDepth?: number;
};

const list = (params: Settings): Pocket[] => params.cutouts as Pocket[];

const KNIFE_DEPTHS: Readonly<Record<string, number>> = { santoku7: 48, chef8: 500 };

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
    kindProblem: () => null,
    suggest: () => ({ nearest: [], keys: [] }),
  },
  // A santoku slot cuts 48 mm deep and a chef's knife slot 500 mm; every other slot 10 mm.
  add: (params, pocket, id) => ({
    ...params,
    cutouts: [
      ...list(params),
      {
        ...pocket,
        id,
        zIndex: list(params).length,
        ...(pocket.shape === 'knifeSlot'
          ? {
              cutDepth: KNIFE_DEPTHS[pocket.preset] ?? 10,
              width: 60,
              depth: 4,
              rotation: pocket.rotation ?? 0,
            }
          : {}),
      },
    ],
  }),
  // A bin 9 units tall holds a fill up to 100 mm deep, and no bin a deeper one.
  heightFor: (_params, cutMm) => ({
    kind: 'grow',
    size: null,
    height: cutMm > 100 ? null : 9,
    fillHeld: true,
    topOffset: 2,
  }),
  // An editor that puts a finger cut 30 mm above a rectangle.
  fingerAccess: (params, id, ids) => {
    const pocket = list(params).find((p) => p.id === id);
    return pocket?.shape === 'rectangle'
      ? ok({
          ...params,
          cutouts: [
            ...list(params),
            { ...pocket, id: ids.id, shape: 'slot', y: (pocket.y ?? 0) + 30, label: ids.groupId },
          ],
        })
      : err('No finger cut here.');
  },
  // An editor whose only option control is the clearance of a circle.
  option: (params, id, field, value) =>
    field === 'clearance' && list(params).find((p) => p.id === id)?.shape === 'circle'
      ? ok({
          ...params,
          cutouts: list(params).map((p) => (p.id === id ? { ...p, clearance: value } : p)),
        })
      : err(`No ${field} here.`),
  // An editor that cuts an outline of points, and no SVG path data.
  addPath: (params, pocket, id) =>
    pocket.points === undefined
      ? err('No outline.')
      : ok({
          ...params,
          cutouts: [...list(params), { id, shape: 'path', x: pocket.x, y: pocket.y }],
        }),
  update: (params, id, patch) => ({
    ...params,
    cutouts: list(params).map((p) => (p.id === id ? { ...p, ...patch } : p)),
  }),
  remove: (params, id) => ({ ...params, cutouts: list(params).filter((p) => p.id !== id) }),
  // A set of one pocket and its engraved size for each tool, as the editor places a set that fits.
  toolSet: (params, spec, ids) => ({
    kind: 'placed',
    params: {
      ...params,
      cutouts: [
        ...list(params),
        ...spec.sizes.flatMap((size) => [
          { id: ids.partId(), shape: 'path', x: 60, y: 5, parentGroups: [ids.setId], size },
          { id: ids.partId(), shape: 'text', x: 60, y: 30, parentGroups: [ids.setId], size },
        ]),
      ],
      cutoutToolSets: { [ids.setId]: spec },
    },
  }),
  newId: () => 'n1',
  newSetId: () => 'S1',
  floor: () => ({ width: 80, depth: 40, fillMm: 20 }),
  nozzleMm: () => 0.4,
  // Arrange stacks the pockets that it names, or every pocket, in a row 20 mm apart from x 0.
  arrange: (params, op) => {
    const ids = ('ids' in op ? op.ids : undefined) ?? list(params).map((p) => p.id);
    return {
      ...params,
      cutouts: list(params).map((p) =>
        ids.includes(p.id) ? { ...p, x: ids.indexOf(p.id) * 20, y: 0 } : p
      ),
    };
  },
  // The floor ends at 65 mm plus 5 mm for each unit of width, and growing adds one unit at a
  // time, as a packing that moves its rows in a wider bin needs. A hidden pocket cuts nothing,
  // so it is past no floor, as the editor's offFloorIds counts.
  offFloor: (params) => {
    const width = Number(params.width ?? 1);
    const ids = list(params)
      .filter((p) => p.hidden !== true && p.x > 65 + 5 * width)
      .map((p) => p.id);
    return {
      ids,
      room: ids.length > 0 ? { width: width + 1, depth: 3 } : null,
      grows: true,
      fits: false,
      // A pocket up to 30 mm wide fits the floor at another place.
      movable: ids.filter((id) => (list(params).find((p) => p.id === id)?.width ?? 99) <= 30),
    };
  },
  members: (params, ids) =>
    list(params).filter((p) => ids.includes(p.id)) as unknown as ReturnType<CutoutRules['members']>,
  units: (_params, ids) => ids.length,
  // The editor offers a fix only for p1: a shallower cut.
  fix: (params, id) =>
    id === 'p1'
      ? {
          outcome: 'fixed',
          params: {
            ...params,
            cutouts: list(params).map((p) => (p.id === id ? { ...p, cutDepth: 1 } : p)),
          },
          kind: 'floor',
        }
      : { outcome: 'none' },
  smallestBin: () => ({ width: 3, depth: 1 }),
  packSizes: () => [],
  packSide: () => 1,
  issues: () => [],
  // The cleanup takes only the path pocket g1, and finds no outline at a simplify of 2.
  // At 1.95 its search stops at the work limit.
  // A cleanup costs as many mm as the pocket is wide, and cleans it to 31.
  smooth: (params, op, room = Infinity) => {
    const pocket = list(params).find((p) => p.id === op.id);
    if (pocket?.shape !== 'path') return { outcome: 'notPath' };
    if (op.simplify === 2) return { outcome: 'none' };
    if (op.simplify === 1.95) return { outcome: 'slow' };
    const cost = pocket.width ?? 0;
    if (cost > room) return { outcome: 'tooLarge', cost, mm: cost, points: 0 };
    return {
      outcome: 'smoothed',
      params: {
        ...params,
        cutouts: list(params).map((p) => (p.id === op.id ? { ...p, width: 31 } : p)),
      },
      cost,
    };
  },
  // A bin with no floor for raised shapes, so board raised stops at its lock.
  raised: {
    lock: () => 'The bin is solid.',
    maxHeightMm: () => 0,
    maxShapes: 0,
    floor: () => ({ width: 0, depth: 0 }),
    offFloor: () => false,
    limitProblem: () => null,
    copies: () => 0,
    maxCopies: 400,
    add: (params) => params,
    update: (params) => params,
    option: (params) => ok(params),
    remove: (params) => params,
  },
};

const stepping = (step: ToolSetStep): CutoutRules => ({ ...rules, toolSet: () => step });

const open: Settings = {
  cutouts: [
    { id: 'p1', shape: 'rectangle', x: 5, y: 5, label: '', rotation: 0, cutDepth: 5 },
    { id: 'm1', shape: 'mesh', x: 30, y: 5, rotation: 0, cutDepth: 5 },
    {
      id: 'k1',
      shape: 'knifeSlot',
      x: 40,
      y: 5,
      width: 10,
      depth: 4,
      rotation: 0,
      cutDepth: 5,
    },
    { id: 'off', shape: 'knifeSlot', x: 85, y: 5, rotation: 0, cutDepth: 5 },
    { id: 't1', shape: 'text', x: 50, y: 5, rotation: 0, cutDepth: 0 },
  ],
};
const run = (set: { path: string; value: unknown }[], params: Settings | null = open) =>
  prepareCutoutChanges(params, { summary: 'Change the pockets', set }, rules);

const pocket = { shape: 'circle', x: 10, y: 10, width: 8, depth: 8 };

describe('prepareCutoutChanges', () => {
  it('refuses a raised change whose final checks throw, and lets nothing escape', () => {
    const throwing: CutoutRules = {
      ...rules,
      raised: {
        ...rules.raised,
        lock: () => null,
        maxHeightMm: () => 50,
        offFloor: () => {
          throw new Error('damaged');
        },
      },
    };
    const shaped: Settings = {
      raisedShapes: [
        { id: 'r1', shape: 'circle', x: 1, y: 1, width: 8, depth: 8, rotation: 0, cutDepth: 5 },
      ],
    };
    const done = prepareCutoutChanges(
      shaped,
      { summary: 'Pegs', board: 'raised', set: [{ path: 'r1.x', value: 2 }] },
      throwing
    );
    expect(done).toMatchObject({ kind: 'refused', data: { outcome: 'refused', path: null } });
  });

  it('sends board raised to the raised rules, which name their lock', () => {
    const raised = prepareCutoutChanges(
      open,
      { summary: 'Pegs', board: 'raised', set: [{ path: 'new.1', value: pocket }] },
      rules
    );
    expect(raised).toEqual({
      kind: 'refused',
      data: {
        outcome: 'refused',
        path: null,
        reason:
          'This bin stands no raised shapes: The bin is solid. read_my_design gives the style, the base and the floor pattern.',
      },
    });
  });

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
    expect(list(done.params).map((p) => p.id)).toEqual(['p1', 'k1', 'off', 't1', 'n1']);
  });

  it('adds a pocket with its own outline, and refuses one that the editor does not cut', () => {
    const square = [
      [0, 0],
      [9, 0],
      [9, 9],
      [0, 9],
    ];
    const drawn = run([{ path: 'new.1', value: { shape: 'path', x: 3, y: 4, points: square } }]);
    if (drawn.kind !== 'preview') throw new Error(JSON.stringify(drawn));
    expect(drawn.rows.map((r) => [r.kind, r.after?.shape])).toEqual([['add', 'path']]);

    expect(run([{ path: 'new.1', value: { shape: 'path', x: 3, y: 4, d: 'M0 0' } }])).toMatchObject(
      { kind: 'refused', data: { path: 'new.1', reason: 'No outline.' } }
    );
    expect(
      run([{ path: 'new.1', value: { shape: 'path', x: 3, y: 4, points: square, width: 9 } }])
    ).toMatchObject({ kind: 'refused', data: { path: 'new.1' } });
  });

  it('sets an option through its control, on a pocket that is there and on a new one', () => {
    const cleared = run([
      { path: 'new.1', value: { ...pocket, clearance: 0.6 } },
      { path: 'new.1.clearance', value: 0.8 },
    ]);
    expect(cleared).toMatchObject({ kind: 'refused', data: { path: 'new.1.clearance' } });

    const made = run([{ path: 'new.1', value: { ...pocket, clearance: 0.6 } }]);
    if (made.kind !== 'preview') throw new Error(JSON.stringify(made));
    expect(list(made.params).at(-1)).toMatchObject({ shape: 'circle', clearance: 0.6 });

    expect(run([{ path: 'p1.clearance', value: 0.6 }])).toMatchObject({
      kind: 'refused',
      data: { path: 'p1.clearance', reason: 'No clearance here.' },
    });
    expect(run([{ path: 'new.1', value: { ...pocket, cornerRadius: 2 } }])).toMatchObject({
      kind: 'refused',
      data: { path: 'new.1', reason: 'No cornerRadius here.' },
    });
    expect(run([{ path: 'new.1', value: { ...pocket, clearance: 9 } }])).toMatchObject({
      kind: 'refused',
      data: { path: 'new.1' },
    });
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

  it('keeps to the editor: quarter turns for a knife slot, depth for all but a caption, sizes from 2 mm', () => {
    expect(run([{ path: 'k1.rotation', value: 45 }])).toMatchObject({
      kind: 'refused',
      data: { path: 'k1.rotation', reason: expect.stringContaining('quarter turns') },
    });
    expect(run([{ path: 'k1.rotation', value: 90 }])).toMatchObject({ kind: 'preview' });
    expect(run([{ path: 'm1.cutDepth', value: 8 }])).toMatchObject({ kind: 'preview' });
    expect(run([{ path: 't1.cutDepth', value: 8 }])).toMatchObject({
      kind: 'refused',
      data: { path: 't1.cutDepth' },
    });
    expect(run([{ path: 'p1.width', value: 1 }])).toMatchObject({ data: { path: 'p1.width' } });
    expect(run([{ path: 'new.1', value: { ...pocket, width: 1 } }])).toMatchObject({
      data: { path: 'new.1' },
    });
  });

  it("hides a pocket of any shape and shows it again, as the editor's Hide does", () => {
    const hidden = run([
      { path: 'm1.hidden', value: true },
      { path: 'p1.hidden', value: true },
    ]);
    if (hidden.kind !== 'preview') throw new Error(JSON.stringify(hidden));
    expect(list(hidden.params).flatMap((p) => (p.hidden === true ? [p.id] : []))).toEqual([
      'p1',
      'm1',
    ]);
    expect(hidden.rows.map((r) => [r.kind, r.id])).toEqual([
      ['change', 'p1'],
      ['change', 'm1'],
    ]);

    const shown = run([{ path: 'p1.hidden', value: false }], hidden.params);
    if (shown.kind !== 'preview') throw new Error(JSON.stringify(shown));
    expect(list(shown.params).find((p) => p.id === 'p1')?.hidden).toBe(false);

    expect(run([{ path: 'p1.hidden', value: 'yes' }])).toMatchObject({
      kind: 'refused',
      data: { path: 'p1.hidden', reason: 'hidden takes true or false.' },
    });
  });

  it('shows a hidden pocket only where the floor holds its cut, as a move must', () => {
    const hidden = run([{ path: 'off.hidden', value: true }]);
    if (hidden.kind !== 'preview') throw new Error(JSON.stringify(hidden));
    expect(run([{ path: 'off.hidden', value: false }], hidden.params)).toMatchObject({
      kind: 'refused',
      data: { path: 'off.hidden', reason: expect.stringContaining('"off" past the floor') },
    });
    const room = run(
      [
        { path: 'off.x', value: 20 },
        { path: 'off.hidden', value: false },
      ],
      hidden.params
    );
    expect(room.kind).toBe('preview');
  });

  it('adds a trapezoid and sets its taper, which no other pocket takes', () => {
    const chisel = { shape: 'trapezoid', x: 10, y: 10, width: 12, depth: 30, taper: 0.4 };
    const added = run([{ path: 'new.1', value: chisel }]);
    if (added.kind !== 'preview') throw new Error(JSON.stringify(added));
    expect(list(added.params).at(-1)).toMatchObject({ shape: 'trapezoid', taper: 0.4 });

    const trapezoid = { id: 'z1', shape: 'trapezoid', x: 60, y: 5, rotation: 0, cutDepth: 5 };
    const withTrapezoid = { cutouts: [...list(open), trapezoid] };
    const turned = run([{ path: 'z1.taper', value: -0.5 }], withTrapezoid);
    if (turned.kind !== 'preview') throw new Error(JSON.stringify(turned));
    expect(list(turned.params).find((p) => p.id === 'z1')).toMatchObject({ taper: -0.5 });

    expect(run([{ path: 'z1.taper', value: 1 }], withTrapezoid)).toMatchObject({
      kind: 'refused',
      data: { path: 'z1.taper', reason: expect.stringContaining('0.95') },
    });
    expect(run([{ path: 'p1.taper', value: 0.4 }])).toMatchObject({
      kind: 'refused',
      data: { path: 'p1.taper', reason: 'Only a trapezoid takes a taper.' },
    });
    expect(run([{ path: 'new.1', value: { ...chisel, taper: 2 } }])).toMatchObject({
      kind: 'refused',
      data: { path: 'new.1' },
    });
    expect(run([{ path: 'new.1', value: { ...pocket, taper: 0.4 } }])).toMatchObject({
      kind: 'refused',
      data: { path: 'new.1', reason: 'Only a trapezoid takes a taper.' },
    });
  });

  it('sets the sides of a polygon as the Sides field does, which no other pocket takes', () => {
    const nut = { id: 'n1', shape: 'polygon', x: 20, y: 5, width: 11.547, depth: 10, sides: 6 };
    const withNut = { cutouts: [...list(open), { ...nut, rotation: 0, cutDepth: 5 }] };
    const four = run([{ path: 'n1.sides', value: 4 }], withNut);
    if (four.kind !== 'preview') throw new Error(JSON.stringify(four));
    const made = list(four.params).find((p) => p.id === 'n1') as unknown as typeof nut;
    const box = polygonBoxFromAcrossFlats(4, 10);
    expect(made).toMatchObject({ sides: 4, depth: 10, y: 5 });
    expect(made.width).toBeCloseTo(box.width, 6);
    expect(made.x + made.width / 2).toBeCloseTo(20 + 11.547 / 2, 6);

    expect(run([{ path: 'n1.sides', value: 'six' }], withNut)).toMatchObject({
      kind: 'refused',
      data: { path: 'n1.sides', reason: 'sides takes a number.' },
    });
    for (const value of [2, 13, 4.5]) {
      expect(run([{ path: 'n1.sides', value }], withNut)).toMatchObject({
        kind: 'refused',
        data: { path: 'n1.sides', reason: 'sides is a whole number, from 3 to 12.' },
      });
    }
    expect(run([{ path: 'p1.sides', value: 5 }])).toMatchObject({
      kind: 'refused',
      data: { path: 'p1.sides', reason: 'Only a polygon takes sides.' },
    });
    const atWall = { cutouts: [{ ...nut, x: 0, width: 10, sides: 4, rotation: 0, cutDepth: 5 }] };
    expect(run([{ path: 'n1.sides', value: 6 }], atWall)).toMatchObject({
      kind: 'refused',
      data: { path: 'n1.sides', reason: expect.stringContaining('0.77 mm past the floor') },
    });
    const square = { ...nut, x: 20, y: 9, width: 30, depth: 30, sides: 4, cutDepth: 5 };
    const turned = { cutouts: [{ ...square, rotation: 90 }] };
    expect(run([{ path: 'n1.sides', value: 6 }], turned)).toMatchObject({
      kind: 'refused',
      data: { path: 'n1.sides', reason: expect.stringContaining('1.32 mm past the floor') },
    });
    expect(
      run([{ path: 'n1.sides', value: 6 }], { cutouts: [{ ...square, rotation: 0 }] })
    ).toMatchObject({
      kind: 'preview',
    });
    const array = {
      mode: 'grid',
      cols: 2,
      rows: 1,
      pitchX: 65,
      pitchY: 20,
      count: 2,
      radius: 10,
      startAngle: 0,
      rotateToCenter: false,
    };
    const row = { cutouts: [{ ...square, x: 5, y: 5, width: 10, depth: 10, rotation: 0, array }] };
    expect(run([{ path: 'n1.sides', value: 6 }], row)).toMatchObject({
      kind: 'refused',
      data: { path: 'n1.sides', reason: expect.stringContaining('0.77 mm past the floor') },
    });
  });

  describe('the size of a round pocket', () => {
    const disc = { id: 'c1', shape: 'circle', x: 30, y: 10, width: 20, depth: 20 };
    const sized = (set: Readonly<Record<string, number>>, from: Record<string, unknown> = disc) => {
      const done = run(
        Object.entries(set).map(([field, value]) => ({ path: `c1.${field}`, value })),
        { cutouts: [{ rotation: 0, cutDepth: 5, ...from }] }
      );
      if (done.kind !== 'preview') throw new Error(JSON.stringify(done));
      return list(done.params)[0];
    };

    it.each(['width', 'depth'])('stays round about its middle when a call sets only %s', (side) => {
      expect(sized({ [side]: 24 })).toMatchObject({ x: 28, y: 8, width: 24, depth: 24 });
      expect(sized({ [side]: 10 })).toMatchObject({ x: 35, y: 15, width: 10, depth: 10 });
    });

    it('becomes an ellipse when a call sets both sides, in either order', () => {
      const ellipse = { x: 28, y: 14, width: 24, depth: 12 };
      expect(sized({ width: 24, depth: 12 })).toMatchObject(ellipse);
      expect(sized({ depth: 12, width: 24 })).toMatchObject(ellipse);
    });

    it('keeps the corner that the call names, in either order', () => {
      const named = { x: 40, y: 8, width: 24, depth: 24 };
      expect(sized({ x: 40, width: 24 })).toMatchObject(named);
      expect(sized({ width: 24, x: 40 })).toMatchObject(named);
      const low = { x: 28, y: 2, width: 24, depth: 24 };
      expect(sized({ y: 2, width: 24 })).toMatchObject(low);
      expect(sized({ width: 24, y: 2 })).toMatchObject(low);
    });

    it('stays round when its sides differ by less than a read of the pocket shows', () => {
      expect(sized({ width: 24 }, { ...disc, width: 20.004 })).toMatchObject({
        width: 24,
        depth: 24,
      });
    });

    it('says how to place a hidden pocket that the new size starts off the floor', () => {
      const hidden = { ...disc, x: 0, hidden: true };
      const wider = { path: 'c1.width', value: 24 };
      const refusal = run([wider], { cutouts: [{ ...hidden, rotation: 0, cutDepth: 5 }] });
      expect(refusal).toMatchObject({
        kind: 'refused',
        data: { path: 'c1.width', reason: expect.stringContaining('start off the floor') },
      });
      expect(refusal).toMatchObject({
        data: {
          reason: expect.stringContaining(
            'Give x and y values that keep the whole pocket on the floor'
          ),
        },
      });
      expect(sized({ width: 24, x: 0, y: 8 }, hidden)).toMatchObject({ x: 0, y: 8, depth: 24 });
    });

    it('changes only the named side of an ellipse, also once its sides are equal', () => {
      const ellipse = { ...disc, depth: 12 };
      expect(sized({ width: 24 }, ellipse)).toMatchObject({ ...ellipse, width: 24 });
      expect(sized({ depth: 14 }, ellipse)).toMatchObject({ ...ellipse, depth: 14 });
      const twice = run(
        [
          { path: 'c1.width', value: 12 },
          { path: 'c1.width', value: 16 },
        ],
        { cutouts: [{ ...ellipse, rotation: 0, cutDepth: 5 }] }
      );
      if (twice.kind !== 'preview') throw new Error(JSON.stringify(twice));
      expect(list(twice.params)[0]).toMatchObject({ ...ellipse, width: 16 });
    });

    it.each(['rectangle', 'slot', 'polygon', 'trapezoid'])(
      'changes only the named side of a %s with equal sides',
      (shape) => {
        const other = { ...disc, shape };
        expect(sized({ width: 24 }, other)).toMatchObject({ ...other, width: 24 });
        expect(sized({ depth: 24 }, other)).toMatchObject({ ...other, depth: 24 });
      }
    );

    it('says in the tool text that one side is enough and both sides make an ellipse', () => {
      const text = proposeCutoutChangesInput.shape.set.description;
      expect(text).toContain('width or depth alone is enough for a round pocket or raised shape');
      expect(text).toContain('both set to different sizes make an ellipse');
    });
  });

  it('refuses a pocket that starts off the floor or cuts below the fill', () => {
    expect(run([{ path: 'p1.x', value: 80 }])).toMatchObject({
      kind: 'refused',
      data: { path: 'p1.x', reason: expect.stringContaining('off the floor') },
    });
    expect(run([{ path: 'p1.cutDepth', value: 21 }])).toMatchObject({
      kind: 'refused',
      data: { reason: expect.stringContaining('fill depth') },
    });
  });

  it('lets a leaning pocket run past the fill, as the floor clips it', () => {
    const leaning: Settings = {
      cutouts: [{ ...(open.cutouts as Pocket[])[0], width: 10, depth: 10, leanDeg: 45 }],
    };
    expect(run([{ path: 'p1.cutDepth', value: 40 }], leaning)).toMatchObject({ kind: 'preview' });
  });

  it("refuses a place that the editor's own update moves off the floor, as a caption recentres", () => {
    // A rule whose update shifts the pocket, as withTextFootprint recentres a longer caption.
    const shifting: CutoutRules = {
      ...rules,
      update: (params, id, patch) => ({
        ...params,
        cutouts: list(params).map((p) =>
          p.id === id ? { ...p, ...patch, x: p.x - 20, y: patch.label === 'Low' ? -1 : p.y } : p
        ),
      }),
    };
    expect(
      prepareCutoutChanges(
        open,
        { summary: 'S', set: [{ path: 't1.label', value: 'Long' }] },
        shifting
      )
    ).toMatchObject({ kind: 'preview' });
    expect(
      prepareCutoutChanges(
        open,
        { summary: 'S', set: [{ path: 'p1.label', value: 'Long' }] },
        shifting
      )
    ).toMatchObject({
      kind: 'refused',
      data: { path: 'p1.label', reason: expect.stringContaining('off the floor') },
    });
    // t1 sits at x 50, so only y can take it below the corner.
    expect(
      prepareCutoutChanges(
        open,
        { summary: 'S', set: [{ path: 't1.label', value: 'Low' }] },
        shifting
      )
    ).toMatchObject({ kind: 'refused', data: { path: 't1.label' } });
  });

  it('keeps a fault that a pocket had, but refuses a change that adds one or moves it further', () => {
    // "off" already starts past the 80 mm floor.
    expect(run([{ path: 'off.label', value: 'Chef' }])).toMatchObject({ kind: 'preview' });
    expect(run([{ path: 'off.rotation', value: 45 }])).toMatchObject({
      kind: 'refused',
      data: { reason: expect.stringContaining('quarter turns') },
    });
    expect(run([{ path: 'off.x', value: 95 }])).toMatchObject({
      kind: 'refused',
      data: { reason: expect.stringContaining('off the floor') },
    });
  });

  it('takes new.<n> only with a number, so "new" and "new.x" name pockets by id', () => {
    expect(run([{ path: 'new', value: pocket }])).toMatchObject({
      kind: 'refused',
      data: { path: 'new', reason: expect.stringContaining('no pocket') },
    });
    expect(run([{ path: 'new.x', value: 3 }])).toMatchObject({
      kind: 'refused',
      data: { path: 'new.x', reason: expect.stringContaining('no pocket') },
    });
  });

  it('gives no rows for a change that leaves the floor as it is', () => {
    const same = run([{ path: 'p1.x', value: 5 }]);
    expect(same).toMatchObject({ kind: 'preview', rows: [] });
  });
});

describe('a tool set', () => {
  const wrenches = { family: 'combinationWrench', units: 'metric', sizes: ['10', '13'] };
  const runWith = (with_: CutoutRules, value: unknown = wrenches) =>
    prepareCutoutChanges(
      open,
      { summary: 'Add wrenches', set: [{ path: 'toolSet.1', value }] },
      with_
    );

  it("adds the set with the editor's defaults, and lists its recipe once beside its parts", () => {
    let asked: ToolSetSpec | null = null;
    let n = 0;
    const counting: CutoutRules = {
      ...rules,
      newId: () => `part${++n}`,
      toolSet: (params, spec, ids) => {
        asked = spec;
        return rules.toolSet(params, spec, ids);
      },
    };
    const done = runWith(counting);
    if (done.kind !== 'preview') throw new Error(JSON.stringify(done));
    expect(asked).toEqual({
      family: 'combinationWrench',
      units: 'metric',
      sizes: ['10', '13'],
      style: 'flat',
      clearanceMm: 0.4,
      labelSizeMm: 5,
      fingerChannel: true,
    });
    expect(done.rows.map((r) => [r.kind, r.id])).toEqual([
      ['add', 'part1'],
      ['add', 'part2'],
      ['add', 'part3'],
      ['add', 'part4'],
    ]);
    expect(Object.keys(done.patch).sort()).toEqual(['cutoutToolSets', 'cutouts']);
    expect(done.changes.at(-1)).toEqual({ path: 'cutoutToolSets.S1', from: null, to: asked });
  });

  it('adds a hex key set from its own catalog', () => {
    const done = runWith(rules, { family: 'hexKey', units: 'sae', sizes: ['5/64', '1/4'] });
    if (done.kind !== 'preview') throw new Error(JSON.stringify(done));
    expect(done.changes.at(-1)).toMatchObject({
      path: 'cutoutToolSets.S1',
      to: { family: 'hexKey', units: 'sae', sizes: ['5/64', '1/4'] },
    });
  });

  it('refuses sizes that the catalog does not make, a size named twice, and a field of the set', () => {
    expect(runWith(rules, { ...wrenches, sizes: ['10', '20'] })).toEqual({
      kind: 'refused',
      data: {
        outcome: 'refused',
        path: 'toolSet.1',
        reason:
          'The metric catalog has no size "20". Its sizes are 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 24.',
      },
    });
    expect(runWith(rules, { ...wrenches, sizes: ['10', '10'] })).toMatchObject({
      data: { path: 'toolSet.1', reason: 'sizes names "10" twice.' },
    });
    expect(runWith(rules, { ...wrenches, units: 'sae' })).toMatchObject({
      data: { reason: expect.stringContaining('The sae catalog has no size "10"') },
    });
    expect(runWith(rules, { ...wrenches, family: 'hexKey', sizes: ['10', '22'] })).toMatchObject({
      data: { reason: expect.stringContaining('The metric catalog has no size "22"') },
    });
    expect(runWith(rules, { ...wrenches, family: 'socket' })).toMatchObject({
      data: { path: 'toolSet.1', reason: expect.stringContaining('family') },
    });
    const field = prepareCutoutChanges(
      open,
      { summary: 'S', set: [{ path: 'toolSet.1.sizes', value: ['10'] }] },
      rules
    );
    expect(field).toMatchObject({
      data: { path: 'toolSet.1.sizes', reason: expect.stringContaining('whole') },
    });
    const twice = prepareCutoutChanges(
      open,
      {
        summary: 'S',
        set: [
          { path: 'toolSet.1', value: wrenches },
          { path: 'toolSet.1', value: wrenches },
        ],
      },
      rules
    );
    expect(twice).toMatchObject({ data: { reason: expect.stringContaining('already') } });
  });

  it("takes engraved sizes of 0 or from the editor's 2 mm floor, and keeps each reason to the server's 400 characters", () => {
    expect(runWith(rules, { ...wrenches, labelSizeMm: 0 })).toMatchObject({ kind: 'preview' });
    expect(runWith(rules, { ...wrenches, labelSizeMm: 2 })).toMatchObject({ kind: 'preview' });
    expect(runWith(rules, { ...wrenches, labelSizeMm: 0.3 })).toMatchObject({
      kind: 'refused',
      data: { path: 'toolSet.1' },
    });
    const keys = Object.fromEntries(
      Array.from({ length: 8 }, (_, i) => [`${'k'.repeat(60)}${i}`, 1])
    );
    const long = runWith(rules, { ...wrenches, ...keys });
    expect(long.kind).toBe('refused');
    if (long.kind !== 'refused') return;
    expect(proposeCutoutChangesData.safeParse(long.data).success).toBe(true);
    expect(runWith(rules, null)).toMatchObject({
      data: { reason: expect.stringMatching(/^the tool set: /) },
    });
  });

  it('refuses a set that needs a larger bin, and names the design changes that make room', () => {
    const prepared = runWith(
      stepping({
        kind: 'grow',
        size: { width: 5, depth: 3 },
        height: 7,
        fillHeld: false,
        topOffset: 0,
      })
    );
    expect(prepared).toEqual({
      kind: 'refused',
      data: {
        outcome: 'refused',
        path: 'toolSet.1',
        reason:
          'The set needs a bin 5 x 3 grid units, 7 height units tall, and this tool does not resize the bin.',
        room: [
          { path: 'width', value: 5 },
          { path: 'depth', value: 3 },
          { path: 'height', value: 7 },
        ],
      },
    });
    if (prepared.kind !== 'refused') return;
    expect(proposeCutoutChangesData.safeParse(prepared.data).success).toBe(true);
    expect(formatProposeCutoutChanges(prepared.data, 'Add wrenches')).toBe(
      'The app refused the change to "toolSet.1": "The set needs a bin 5 x 3 grid units, 7 height units tall, and this tool does not resize the bin.". Nothing changed. To make room, call propose_design_changes with target "open", set [{"path":"width","value":5},{"path":"depth","value":3},{"path":"height","value":7}] and these changes in pockets, so the reader applies both from one card.'
    );
    expect(
      runWith(stepping({ kind: 'grow', size: null, height: 6, fillHeld: false, topOffset: 0 }))
    ).toMatchObject({
      data: {
        reason: 'The set needs a bin 6 height units tall, and this tool does not resize the bin.',
        room: [{ path: 'height', value: 6 }],
      },
    });
    expect(
      runWith(
        stepping({
          kind: 'grow',
          size: { width: 4, depth: 2 },
          height: null,
          fillHeld: true,
          topOffset: 0,
        })
      )
    ).toMatchObject({
      data: {
        room: [
          { path: 'width', value: 4 },
          { path: 'depth', value: 2 },
        ],
      },
    });
  });

  it('keeps the fill top where it is when the bin grows taller under a fill held from the floor', () => {
    const prepared = runWith(
      stepping({
        kind: 'grow',
        size: { width: 5, depth: 3 },
        height: 7,
        fillHeld: true,
        topOffset: 2,
      })
    );
    expect(prepared).toEqual({
      kind: 'refused',
      data: {
        outcome: 'refused',
        path: 'toolSet.1',
        reason:
          'The set needs a bin 5 x 3 grid units, 7 height units tall, and this tool does not resize the bin. This fill keeps its height from the floor, so the room also keeps cutoutConfig.topOffset, the fill top 2 mm under the rim: the fill then deepens with the bin.',
        room: [
          { path: 'width', value: 5 },
          { path: 'depth', value: 3 },
          { path: 'height', value: 7 },
          { path: 'cutoutConfig.topOffset', value: 2 },
        ],
      },
    });
    if (prepared.kind !== 'refused') return;
    expect(proposeCutoutChangesData.safeParse(prepared.data).success).toBe(true);
    expect(runWith(stepping({ kind: 'noRoom' }))).toMatchObject({
      data: { path: 'toolSet.1', reason: expect.stringContaining('No bin size') },
    });
    expect(runWith(stepping({ kind: 'empty' }))).toMatchObject({ data: { path: 'toolSet.1' } });
  });
});

describe('an arrange op', () => {
  const runOps = (set: { path: string; value: unknown }[], with_: CutoutRules = rules) =>
    prepareCutoutChanges(open, { summary: 'Arrange', set }, with_);

  it("runs the editor's tool, lists the op before the pockets it moves, and keeps the others", () => {
    const done = runOps([{ path: 'arrange.1', value: { ids: ['p1', 'k1'], gap: 3 } }]);
    if (done.kind !== 'preview') throw new Error(JSON.stringify(done));
    expect(done.changes.at(0)).toEqual({
      path: 'arrange.1',
      from: null,
      to: { kind: 'arrange', ids: ['p1', 'k1'], gap: 3 },
    });
    expect(done.rows.map((r) => [r.kind, r.id])).toEqual([
      ['change', 'p1'],
      ['change', 'k1'],
    ]);
  });

  it('refuses an op that is not whole, unknown ids, too few ids, an unknown option and a second op of one number', () => {
    expect(runOps([{ path: 'arrange.1.gap', value: 3 }])).toMatchObject({
      data: { path: 'arrange.1.gap', reason: expect.stringContaining('whole op') },
    });
    expect(runOps([{ path: 'align.1', value: { ids: ['p1', 'zz'], mode: 'left' } }])).toMatchObject(
      { data: { path: 'align.1', reason: 'The floor has no pocket with the id "zz".' } }
    );
    expect(runOps([{ path: 'align.1', value: { ids: ['p1'], mode: 'left' } }])).toMatchObject({
      data: { path: 'align.1', reason: expect.stringMatching(/^ids: /) },
    });
    expect(
      runOps([{ path: 'distribute.1', value: { ids: ['p1', 'k1'], axis: 'horizontal' } }])
    ).toMatchObject({ kind: 'refused', data: { path: 'distribute.1' } });
    expect(runOps([{ path: 'center.1', value: { axis: 'both', spin: true } }])).toMatchObject({
      data: { path: 'center.1', reason: expect.stringMatching(/^the op: /) },
    });
    expect(
      runOps([
        { path: 'center.1', value: { axis: 'x' } },
        { path: 'center.1', value: { axis: 'y' } },
      ])
    ).toMatchObject({ data: { path: 'center.1', reason: expect.stringContaining('already') } });
  });

  it('refuses an arrangement past the floor, with the room that the editor would grow the bin to', () => {
    const prepared = runOps([{ path: 'arrange.1', value: {} }]);
    expect(prepared).toEqual({
      kind: 'refused',
      data: {
        outcome: 'refused',
        path: 'arrange.1',
        reason:
          'The arrangement puts "t1" past the floor. The bin needs 3 x 3 grid units, and this tool does not resize the bin.',
        room: [
          { path: 'width', value: 3 },
          { path: 'depth', value: 3 },
        ],
      },
    });
    // An arrange op cannot ride in the pockets of a design change, so the room takes two cards.
    const call = { summary: 'Pack', set: [{ path: 'arrange.1', value: {} }] };
    expect(holdsOwnCallOps(call)).toBe(true);
    if (prepared.kind !== 'refused') throw new Error(prepared.kind);
    const words = formatProposeCutoutChanges(prepared.data, 'Pack', 'floor', holdsOwnCallOps(call));
    expect(words).toContain('So the room takes two cards');
    expect(words).toContain('Tell the reader that a second card follows.');
    expect(words).not.toContain('one card');
    expect(
      holdsOwnCallOps({
        set: [
          { path: 'toolSet.1', value: {} },
          { path: 'p1.x', value: 3 },
        ],
      })
    ).toBe(false);
    expect(holdsOwnCallOps({ set: [{ path: 'p1.x' }, { path: 'smooth.2' }] })).toBe(true);
    expect(holdsOwnCallOps(null)).toBe(false);
    // "off" sat past the floor before, and the op leaves it there: a fault that it had.
    expect(runOps([{ path: 'arrange.1', value: { ids: ['p1', 'm1'] } }])).toMatchObject({
      kind: 'preview',
    });
    const noGrow: CutoutRules = {
      ...rules,
      offFloor: (p) => ({ ...rules.offFloor(p), room: null }),
    };
    expect(runOps([{ path: 'arrange.1', value: {} }], noGrow)).toMatchObject({
      data: { reason: expect.stringContaining('No bin size that the designer allows holds them') },
    });
    expect(runOps([{ path: 'arrange.1', value: {} }], noGrow)).not.toHaveProperty('data.room');
    const footprint: CutoutRules = {
      ...rules,
      offFloor: (p) => ({ ...rules.offFloor(p), room: null, grows: false }),
    };
    const masked = runOps([{ path: 'arrange.1', value: {} }], footprint);
    expect(masked).toMatchObject({
      data: { reason: expect.stringContaining('cannot grow a bin with a custom footprint') },
    });
    expect(JSON.stringify(masked)).not.toContain('remove');
  });

  it('refuses a check that the arrangement adds, and keeps one that the floor had', () => {
    const thin: CutoutRules = {
      ...rules,
      issues: (params) =>
        list(params).some((p) => p.id === 'p1' && p.x === 0)
          ? [{ kind: 'thin', ids: ['p1', 'k1'], mm: 0.4 }]
          : [],
    };
    expect(runOps([{ path: 'align.1', value: { ids: ['p1', 'k1'], mode: 'left' } }], thin)).toEqual(
      {
        kind: 'refused',
        data: {
          outcome: 'refused',
          path: 'align.1',
          reason:
            'The arrangement leaves 0.4 mm of plastic between pockets "p1" and "k1", under the 1.2 mm that prints well. Align other pockets, or move the pockets apart with x and y.',
        },
      }
    );
    const had: CutoutRules = { ...thin, issues: () => [{ kind: 'wall', ids: ['p1'], mm: 0.5 }] };
    expect(
      runOps([{ path: 'align.1', value: { ids: ['p1', 'k1'], mode: 'left' } }], had)
    ).toMatchObject({ kind: 'preview' });
  });

  it('keeps thin plastic between pockets from an arrange gap under 1.2 mm, down to two lines of the nozzle', () => {
    const gapped = (mm: number, nozzle: number | null = 0.4): CutoutRules => ({
      ...rules,
      nozzleMm: () => nozzle,
      issues: (params) =>
        list(params).some((p) => p.id === 'p1' && p.x === 0)
          ? [{ kind: 'thin', ids: ['p1', 'k1'], mm }]
          : [],
    });
    const pack = (gap: number | undefined, with_: CutoutRules) =>
      runOps(
        [
          {
            path: 'arrange.1',
            value: { ids: ['p1', 'k1'], ...(gap === undefined ? {} : { gap }) },
          },
        ],
        with_
      );
    expect(pack(1, gapped(1))).toMatchObject({ kind: 'preview', thinMm: 1 });
    expect(pack(0.8, gapped(0.8))).toMatchObject({ kind: 'preview', thinMm: 0.8 });
    expect(pack(1, { ...rules, nozzleMm: () => 0.4 })).not.toHaveProperty('thinMm');
    expect(pack(0.5, gapped(0.5))).toEqual({
      kind: 'refused',
      data: {
        outcome: 'refused',
        path: 'arrange.1',
        reason:
          'The arrangement leaves 0.5 mm of plastic between pockets "p1" and "k1", under the 1.2 mm that prints well. Plastic can go down to 0.8 mm, two lines of the nozzle in the reader\'s print settings, so give a larger gap.',
      },
    });
    const kept = 'Give a larger gap, arrange every pocket together by leaving ids out';
    // Two lines of a 0.6 mm nozzle are no thinner than the plastic that prints well.
    expect(pack(1, gapped(1, 0.6))).toMatchObject({
      data: { reason: expect.stringContaining(kept) },
    });
    // A server has no card that shows the reader thin plastic.
    expect(pack(1, gapped(1, null))).toMatchObject({
      data: { reason: expect.stringContaining(kept) },
    });
    // The reader asked for no small gap.
    expect(pack(undefined, gapped(1))).toMatchObject({
      data: { reason: expect.stringContaining(kept) },
    });
    // The plastic follows the place of "k1" and the width of "p1", as the stub editor leaves them.
    const shifting: CutoutRules = {
      ...gapped(1),
      issues: (params) => {
        const at = (id: string) => list(params).find((p) => p.id === id);
        if (at('p1')?.x !== 0) return [];
        const mm = (at('k1')?.x === 20 ? 1 : 0.85) - (at('p1')?.width === undefined ? 0 : 0.1);
        return [{ kind: 'thin', ids: ['p1', 'k1'], mm }];
      },
    };
    const after = (change: { path: string; value: unknown }) =>
      runOps([{ path: 'arrange.1', value: { ids: ['p1', 'k1'], gap: 1 } }, change], shifting);
    // An engraved label leaves the gap as the reader asked for it.
    expect(after({ path: 'p1.label', value: 'Pliers' })).toMatchObject({
      kind: 'preview',
      thinMm: 1,
    });
    // A later op or edit that thins the plastic never asked for it, and the last op is named.
    expect(after({ path: 'align.2', value: { ids: ['k1', 'm1'], mode: 'left' } })).toMatchObject({
      kind: 'refused',
      data: { path: 'align.2' },
    });
    expect(after({ path: 'p1.width', value: 12 })).toMatchObject({
      kind: 'refused',
      data: { path: 'arrange.1', reason: expect.stringContaining('Give a larger gap') },
    });
    // A narrow op on other pockets leaves the plastic that another op made as that op's.
    expect(
      runOps(
        [
          { path: 'align.1', value: { ids: ['p1', 'k1'], mode: 'left' } },
          { path: 'arrange.2', value: { ids: ['m1'], gap: 1 } },
        ],
        shifting
      )
    ).toMatchObject({ kind: 'refused', data: { path: 'align.1' } });
    // A new pocket beside a packed one never asked for the gap.
    const beside: CutoutRules = {
      ...gapped(1),
      issues: (params) =>
        list(params).some((p) => p.id === 'p1' && p.x === 0) &&
        list(params).some((p) => p.id === 'n1')
          ? [{ kind: 'thin', ids: ['p1', 'n1'], mm: 1 }]
          : [],
    };
    const square = { shape: 'rectangle', x: 30, y: 30, width: 5, depth: 5 };
    expect(
      runOps(
        [
          { path: 'arrange.1', value: { ids: ['p1', 'k1'], gap: 1 } },
          { path: 'new.1', value: square },
        ],
        beside
      )
    ).toMatchObject({ kind: 'refused' });
    // The packing keeps the gap from the wall too.
    const atWall = (kind: 'wall' | 'edge'): CutoutRules => ({
      ...gapped(1),
      issues: (params) =>
        list(params).some((p) => p.id === 'p1' && p.x === 0)
          ? [{ kind, ids: ['p1'], mm: 0.9 }]
          : [],
    });
    expect(pack(1, atWall('wall'))).toMatchObject({ kind: 'preview', thinMm: 0.9 });
    expect(pack(1, atWall('edge'))).toMatchObject({ kind: 'refused', data: { path: 'arrange.1' } });
  });

  it('takes an id once, and refuses an op on fewer pockets or groups than its tool needs', () => {
    let asked: readonly string[] = [];
    const watching: CutoutRules = {
      ...rules,
      arrange: (params, op) => {
        asked = ('ids' in op ? op.ids : undefined) ?? [];
        return rules.arrange(params, op);
      },
    };
    runOps([{ path: 'arrange.1', value: { ids: ['p1', 'p1', 'k1'] } }], watching);
    expect(asked).toEqual(['p1', 'k1']);
    const oneGroup: CutoutRules = { ...rules, units: () => 1 };
    expect(
      runOps([{ path: 'align.1', value: { ids: ['p1', 'k1'], mode: 'left' } }], oneGroup)
    ).toMatchObject({
      data: {
        path: 'align.1',
        reason:
          'align needs 2 or more pockets or groups, and a group counts as one. These ids name fewer.',
      },
    });
  });

  it('refuses a check that the floor had once the arrangement makes the cuts meet', () => {
    const thinning: CutoutRules = {
      ...rules,
      issues: (params) => [
        {
          kind: 'wall',
          ids: ['k1'],
          mm: list(params).some((p) => p.id === 'k1' && p.x === 20) ? -0.3 : 0.8,
        },
      ],
    };
    expect(
      runOps([{ path: 'center.1', value: { ids: ['p1', 'k1'], axis: 'x' } }], thinning)
    ).toMatchObject({
      kind: 'refused',
      data: {
        path: 'center.1',
        reason:
          'The arrangement cuts pocket "k1" through the bin wall. Center other pockets, or move the pockets apart with x and y.',
      },
    });
  });

  it('keeps a fault only for a pocket that ends where it was', () => {
    // "off" sits past the floor before; this op moves it, and it stays past the floor.
    expect(
      runOps([{ path: 'arrange.1', value: { ids: ['p1', 'k1', 'm1', 't1', 'off'] } }])
    ).toMatchObject({
      kind: 'refused',
      data: { path: 'arrange.1', reason: expect.stringContaining('"off"') },
    });
    const worse: CutoutRules = {
      ...rules,
      issues: (params) => [
        {
          kind: 'wall',
          ids: ['p1'],
          mm: list(params).some((p) => p.id === 'p1' && p.x === 0) ? 0.2 : 0.5,
        },
      ],
    };
    expect(
      runOps([{ path: 'align.1', value: { ids: ['p1', 'k1'], mode: 'left' } }], worse)
    ).toMatchObject({ kind: 'refused', data: { path: 'align.1' } });
  });

  it('refuses outlines that meet, also where the cuts already merged through their clearance', () => {
    const meeting: CutoutRules = {
      ...rules,
      issues: (params) => [
        { kind: 'merge', ids: ['k1', 'p1'], mm: 0 },
        ...(list(params).some((p) => p.id === 'p1' && p.x === 0)
          ? [{ kind: 'overlap' as const, ids: ['k1', 'p1'], mm: 0 }]
          : []),
      ],
    };
    expect(
      runOps([{ path: 'align.1', value: { ids: ['p1', 'k1'], mode: 'left' } }], meeting)
    ).toMatchObject({
      kind: 'refused',
      data: { path: 'align.1', reason: expect.stringContaining('run into each other') },
    });
  });

  it('names no room that the call after the resize would still refuse', () => {
    // At 3 units the pockets fit, but there the arrangement makes two of them meet.
    const meets: CutoutRules = {
      ...rules,
      issues: (params) =>
        Number(params.width ?? 1) >= 3 && list(params).some((p) => p.id === 't1' && p.x === 80)
          ? [{ kind: 'merge', ids: ['p1', 't1'], mm: 0 }]
          : [],
    };
    expect(runOps([{ path: 'arrange.1', value: {} }], meets)).toEqual({
      kind: 'refused',
      data: {
        outcome: 'refused',
        path: 'arrange.1',
        reason:
          'The arrangement puts "t1" past the floor. At 3 x 3 grid units, which holds them, the app would still refuse it: The arrangement makes pockets "p1" and "t1" run into each other. Give a larger gap, arrange every pocket together by leaving ids out, or move the pockets apart with x and y.',
      },
    });
  });

  it('checks a pocket by the single-change rules once a later change sets its place', () => {
    expect(
      runOps([
        { path: 'center.1', value: { ids: ['p1'], axis: 'x' } },
        { path: 'p1.x', value: 85 },
      ])
    ).toMatchObject({
      kind: 'refused',
      data: { path: 'p1.x', reason: expect.stringContaining('start off the floor') },
    });
  });

  it("runs no check of an arrangement's pockets for a change without an op", () => {
    let checked = false;
    const watched: CutoutRules = {
      ...rules,
      issues: (params) => {
        checked = true;
        return rules.issues(params);
      },
    };
    expect(runOps([{ path: 'p1.x', value: 12 }], watched)).toMatchObject({ kind: 'preview' });
    expect(checked).toBe(false);
  });
});

describe('a pocket that a change places', () => {
  const wide = { shape: 'rectangle', x: 75, y: 5, width: 60, depth: 8 };
  const place = (set: { path: string; value: unknown }[], with_: CutoutRules = rules) =>
    prepareCutoutChanges(open, { summary: 'Place', set }, with_);

  it('refuses a new pocket that reaches past the floor, with the room that the bin needs', () => {
    expect(place([{ path: 'new.1', value: wide }])).toEqual({
      kind: 'refused',
      data: {
        outcome: 'refused',
        path: 'new.1',
        reason:
          'These changes put "new.1" past the floor. The bin needs 2 x 3 grid units, and this tool does not resize the bin.',
        room: [
          { path: 'width', value: 2 },
          { path: 'depth', value: 3 },
        ],
      },
    });
  });

  it('names no room for a pocket that the floor holds at another place', () => {
    const small = place([{ path: 'new.1', value: { ...wide, width: 20 } }]);
    expect(small).toEqual({
      kind: 'refused',
      data: {
        outcome: 'refused',
        path: 'new.1',
        reason:
          'These changes put "new.1" past the floor. The floor is 80 x 40 mm, which holds each of them, so give x and y values that keep the whole pocket on the floor.',
      },
    });
    // One pocket that fits at no place decides for both: "p1" has no width that the floor holds.
    expect(
      place([
        { path: 'new.1', value: { ...wide, width: 20 } },
        { path: 'p1.x', value: 75 },
      ])
    ).toMatchObject({
      data: {
        reason: expect.stringContaining('put "p1", "new.1" past the floor. The bin needs'),
        room: [{ path: 'width' }, { path: 'depth' }],
      },
    });
  });

  it('refuses a change of place or size that puts a pocket past the floor, by its path', () => {
    expect(place([{ path: 'p1.x', value: 75 }])).toMatchObject({
      kind: 'refused',
      data: { path: 'p1.x', reason: expect.stringContaining('"p1" past the floor') },
    });
    expect(place([{ path: 'p1.x', value: 60 }])).toMatchObject({ kind: 'preview' });
  });

  it('keeps a pocket that was past the floor, while the changes leave its place and size', () => {
    // "off" sits at x 85.
    expect(place([{ path: 'off.cutDepth', value: 3 }])).toMatchObject({ kind: 'preview' });
    expect(place([{ path: 'off.y', value: 6 }])).toMatchObject({
      kind: 'refused',
      data: { path: 'off.y' },
    });
  });

  it('refuses a repeat whose copy reaches past the floor, while the pocket keeps its place', () => {
    type Repeated = Pocket & { array?: { pitchX: number; labels?: string[] } };
    const copies = (params: Settings) => list(params) as Repeated[];
    // An editor whose repeat makes one copy at its pitch, on a floor that ends at 70 mm.
    const repeating: CutoutRules = {
      ...rules,
      option: (params, id, field, value) =>
        field === 'repeat'
          ? ok({
              ...params,
              cutouts: copies(params).map((p) => (p.id === id ? { ...p, array: value } : p)),
            })
          : rules.option(params, id, field, value),
      offFloor: (params) => {
        const ids = copies(params)
          .filter((p) => p.x + (p.array?.pitchX ?? 0) > 70)
          .map((p) => p.id);
        return { ...rules.offFloor(params), ids, movable: ids };
      },
    };
    const repeat = (pitchX: number, from: Settings = open, labels?: string[]) =>
      prepareCutoutChanges(
        from,
        {
          summary: 'Repeat',
          set: [{ path: 'p1.repeat', value: labels ? { pitchX, labels } : { pitchX } }],
        },
        repeating
      );
    expect(repeat(70)).toEqual({
      kind: 'refused',
      data: {
        outcome: 'refused',
        path: 'p1.repeat',
        reason:
          'These changes put "p1" past the floor. The floor is 80 x 40 mm, which holds each of them, so give x and y values that keep the whole pocket on the floor. Each copy of a repeat counts, so a smaller pitch or fewer copies also work.',
      },
    });
    expect(repeat(60)).toMatchObject({ kind: 'preview' });
    // Names for the copies of a repeat that was past the floor move no copy.
    const far = repeat(60);
    if (far.kind !== 'preview') throw new Error('refused');
    const kept = {
      cutouts: copies(far.params).map((p) => (p.id === 'p1' ? { ...p, array: { pitchX: 70 } } : p)),
    };
    expect(repeat(70, kept, ['M3', 'M4'])).toMatchObject({ kind: 'preview' });
    // The repeat of a pocket on the floor is no way out for another pocket.
    expect(
      prepareCutoutChanges(
        far.params,
        { summary: 'Move', set: [{ path: 'k1.x', value: 75 }] },
        repeating
      )
    ).toMatchObject({
      kind: 'refused',
      data: { path: 'k1.x', reason: expect.not.stringContaining('repeat') },
    });
  });

  it('names a way out that fits a bin that cannot grow, and a pocket that no bin holds', () => {
    const masked: CutoutRules = {
      ...rules,
      offFloor: (p) => ({ ...rules.offFloor(p), room: null, grows: false, movable: [] }),
    };
    expect(place([{ path: 'new.1', value: wide }], masked)).toMatchObject({
      data: {
        path: 'new.1',
        reason:
          'These changes put "new.1" past the floor, and this tool cannot grow a bin with a custom footprint. Make the pocket smaller, or give it another x, y or rotation. Only the bin designer makes room in such a bin.',
      },
    });
    const huge: CutoutRules = {
      ...rules,
      offFloor: (p) => ({ ...rules.offFloor(p), room: null }),
    };
    const none = place([{ path: 'new.1', value: wide }], huge);
    expect(none).toMatchObject({
      data: { reason: expect.stringContaining('No bin size that the designer allows holds them') },
    });
    expect(none).not.toHaveProperty('data.room');
  });

  it('names the size at which the same changes go through, not the first size', () => {
    // The floor ends 5 mm later for each unit of width: x 78 needs 3 units, one grow past the first room.
    const far = place([{ path: 'new.1', value: { ...wide, x: 78 } }]);
    expect(far).toMatchObject({
      data: {
        room: [
          { path: 'width', value: 3 },
          { path: 'depth', value: 3 },
        ],
      },
    });
  });

  it("leaves a pocket that an op moves to the arrangement's check", () => {
    expect(
      place([
        { path: 'new.1', value: wide },
        { path: 'arrange.1', value: { ids: ['p1'] } },
      ])
    ).toMatchObject({ kind: 'refused', data: { path: 'new.1' } });
    // The op moves every pocket, the new one with them, into a row from x 0.
    const all = place([
      { path: 'new.1', value: wide },
      { path: 'arrange.1', value: {} },
    ]);
    expect(all).toMatchObject({ kind: 'refused', data: { path: 'arrange.1' } });
  });

  it('answers with a refusal that passes the schema, and that the editor can throw into', () => {
    const refused = place([{ path: 'new.1', value: wide }]);
    if (refused.kind !== 'refused') throw new Error('fits');
    expect(proposeCutoutChangesData.safeParse(refused.data).success).toBe(true);
    const broken: CutoutRules = {
      ...rules,
      offFloor: () => {
        throw new Error('no board');
      },
    };
    expect(place([{ path: 'new.1', value: wide }], broken)).toMatchObject({
      kind: 'refused',
      data: { path: null, reason: 'The cutout editor could not check these changes.' },
    });
  });
});

describe('a fit op', () => {
  const sized = { ...open, width: 4, depth: 2 };
  const fit = (with_: CutoutRules = rules, design: Settings = sized) =>
    prepareCutoutChanges(design, { summary: 'Pack', set: [{ path: 'fit.1', value: {} }] }, with_);

  it('packs every pocket, and names the smaller bin once the call goes through at that size', () => {
    const done = fit();
    if (done.kind !== 'preview') throw new Error(JSON.stringify(done));
    expect(done.room).toEqual([
      { path: 'width', value: 3 },
      { path: 'depth', value: 1 },
    ]);
    expect(done.changes.at(0)).toEqual({
      path: 'fit.1',
      from: null,
      to: { kind: 'fit', smallest: { width: 3, depth: 1 } },
    });
  });

  it('says that the bin is the smallest when the fit finds its own size', () => {
    const done = fit(rules, { ...open, width: 3, depth: 1 });
    expect(done).toMatchObject({ kind: 'preview', smallest: true });
    expect(done).not.toHaveProperty('room');
    expect(fit()).not.toHaveProperty('smallest');
    const deeper: CutoutRules = { ...rules, smallestBin: () => ({ width: 3, depth: 3 }) };
    expect(fit(deeper)).not.toHaveProperty('smallest');
    // A wide "p1" needs 3 units. A later change in the same call narrows it, and 2 units then hold it.
    const byWidth: CutoutRules = {
      ...rules,
      smallestBin: (params) =>
        (list(params).find((c) => c.id === 'p1')?.width ?? 50) > 20
          ? { width: 3, depth: 1 }
          : { width: 2, depth: 1 },
    };
    const narrowed = prepareCutoutChanges(
      { ...open, width: 3, depth: 1 },
      {
        summary: 'Pack',
        set: [
          { path: 'fit.1', value: {} },
          { path: 'p1.width', value: 10 },
        ],
      },
      byWidth
    );
    expect(narrowed).toMatchObject({ kind: 'preview' });
    expect(narrowed).not.toHaveProperty('smallest');
    expect(fit(byWidth, { ...open, width: 3, depth: 1 })).toMatchObject({ smallest: true });
    // The packing falls back to the bin's own size when a pocket stays past the floor.
    const pastFloor: CutoutRules = {
      ...rules,
      // As a lock does, the packing leaves "off" where it stands.
      arrange: (params, op) => {
        const moved = rules.arrange(params, op);
        const stays = list(params).find((p) => p.id === 'off');
        return {
          ...moved,
          cutouts: list(moved).map((p) => (p.id === 'off' && stays ? stays : p)),
        };
      },
      offFloor: (params) => ({ ...rules.offFloor(params), ids: ['off'] }),
    };
    const stuck = fit(pastFloor, { ...open, width: 3, depth: 1 });
    expect(stuck).toMatchObject({ kind: 'preview' });
    expect(stuck).not.toHaveProperty('smallest');
    const applied = proposeCutoutChangesData.parse({
      outcome: 'applied',
      added: 0,
      changed: 1,
      removed: 0,
      smallest: true,
    });
    expect(formatProposeCutoutChanges(applied, 'Pack')).toContain(
      'The fit found no smaller bin: at these pocket sizes, and the pitch of each repeat, the bin is already the smallest that holds them.'
    );
  });

  it('names no smaller bin when the bin is the smallest, or when the call would not go through there', () => {
    expect(fit(rules, { ...open, width: 3, depth: 1 })).not.toHaveProperty('room');
    // At 2 units the row past 75 mm leaves the floor, so the app keeps quiet about that size.
    const tighter: CutoutRules = { ...rules, smallestBin: () => ({ width: 2, depth: 1 }) };
    const done = fit(tighter);
    expect(done).toMatchObject({ kind: 'preview' });
    expect(done).not.toHaveProperty('room');
  });

  it('names no bin that is larger on one side, and shows the smallest bin only when it names one', () => {
    const deeper: CutoutRules = { ...rules, smallestBin: () => ({ width: 3, depth: 3 }) };
    const done = fit(deeper);
    if (done.kind !== 'preview') throw new Error(JSON.stringify(done));
    expect(done).not.toHaveProperty('room');
    expect(done.changes.at(0)).toEqual({ path: 'fit.1', from: null, to: { kind: 'fit' } });
  });

  it('names no smaller bin that makes a check that the bin had worse', () => {
    const walls: CutoutRules = {
      ...rules,
      issues: (params) => [
        { kind: 'wall', ids: ['p1'], mm: Number(params.width ?? 1) >= 4 ? 0.8 : 0.5 },
      ],
    };
    const done = fit(walls);
    expect(done).toMatchObject({ kind: 'preview' });
    expect(done).not.toHaveProperty('room');
  });

  it('shows the smallest bin only on the last fit, which Apply names', () => {
    let calls = 0;
    const twoFits: CutoutRules = {
      ...rules,
      smallestBin: () => (++calls === 1 ? { width: 2, depth: 1 } : { width: 3, depth: 1 }),
    };
    const done = prepareCutoutChanges(
      sized,
      {
        summary: 'Pack twice',
        set: [
          { path: 'fit.1', value: {} },
          { path: 'fit.2', value: {} },
        ],
      },
      twoFits
    );
    if (done.kind !== 'preview') throw new Error(JSON.stringify(done));
    expect(done.room).toEqual([
      { path: 'width', value: 3 },
      { path: 'depth', value: 1 },
    ]);
    expect(done.changes.slice(0, 2)).toEqual([
      { path: 'fit.1', from: null, to: { kind: 'fit' } },
      { path: 'fit.2', from: null, to: { kind: 'fit', smallest: { width: 3, depth: 1 } } },
    ]);
  });

  it('refuses a bin with a custom footprint, which this tool does not size', () => {
    expect(fit({ ...rules, smallestBin: () => null })).toMatchObject({
      kind: 'refused',
      data: { path: 'fit.1', reason: expect.stringContaining('custom footprint') },
    });
  });
});

describe('finger access', () => {
  const runFinger = (set: { path: string; value: unknown }[]) =>
    prepareCutoutChanges(open, { summary: 'Finger', set }, rules);

  it('adds the finger cut of the editor under a new id', () => {
    const done = runFinger([{ path: 'fingerAccess.1', value: { id: 'p1' } }]);
    if (done.kind !== 'preview') throw new Error(JSON.stringify(done));
    expect(done.rows.map((r) => [r.kind, r.after?.shape])).toEqual([['add', 'slot']]);
  });

  it('takes the pocket id alone as it takes the object', () => {
    const plain = runFinger([{ path: 'fingerAccess.1', value: 'p1' }]);
    expect(plain.kind).toBe('preview');
    expect(plain).toEqual(runFinger([{ path: 'fingerAccess.1', value: { id: 'p1' } }]));
  });

  it.each([
    ['an unknown id', 'zz', 'The floor has no pocket with the id "zz".'],
    ['a text that is no id', 'p1; drop', /^id: /],
    ['an empty text', '', /^id: /],
    ['a list of ids', ['p1'], /object/],
    ['a number', 1, /object/],
  ])('refuses %s in place of the pocket id', (_, value, reason) => {
    expect(runFinger([{ path: 'fingerAccess.1', value }])).toMatchObject({
      kind: 'refused',
      data: { path: 'fingerAccess.1', reason: expect.stringMatching(reason) },
    });
  });

  it('refuses a pocket with no cut, an unknown id, a field of the op and a second op of one number', () => {
    expect(runFinger([{ path: 'fingerAccess.1', value: { id: 'k1' } }])).toMatchObject({
      data: { path: 'fingerAccess.1', reason: 'No finger cut here.' },
    });
    expect(runFinger([{ path: 'fingerAccess.1', value: { id: 'zz' } }])).toMatchObject({
      data: { reason: 'The floor has no pocket with the id "zz".' },
    });
    expect(runFinger([{ path: 'fingerAccess.1.id', value: 'p1' }])).toMatchObject({
      data: { path: 'fingerAccess.1.id', reason: expect.stringContaining('whole op') },
    });
    expect(runFinger([{ path: 'fingerAccess.1', value: { id: 'p1', side: 'x' } }])).toMatchObject({
      data: { path: 'fingerAccess.1' },
    });
    expect(
      runFinger([
        { path: 'fingerAccess.1', value: { id: 'p1' } },
        { path: 'fingerAccess.1', value: { id: 'p1' } },
      ])
    ).toMatchObject({ data: { reason: expect.stringContaining('already names a finger cut') } });
  });
});

describe('an editor fix', () => {
  const runFix = (set: { path: string; value: unknown }[]) =>
    prepareCutoutChanges(open, { summary: 'Fix', set }, rules);

  it("applies the editor's fix, and lists it before the pocket that it changes", () => {
    const done = runFix([{ path: 'applyFix.1', value: { id: 'p1' } }]);
    if (done.kind !== 'preview') throw new Error(JSON.stringify(done));
    expect(done.changes.map((change) => change.path)).toEqual(['applyFix.1', 'cutouts.p1']);
    expect(done.changes.at(0)).toEqual({
      path: 'applyFix.1',
      from: null,
      to: { kind: 'applyFix', fix: 'floor' },
    });
    expect(done.rows.map((r) => [r.kind, r.id])).toEqual([['change', 'p1']]);
  });

  it('takes the pocket id alone as it takes the object', () => {
    const plain = runFix([{ path: 'applyFix.1', value: 'p1' }]);
    expect(plain.kind).toBe('preview');
    expect(plain).toEqual(runFix([{ path: 'applyFix.1', value: { id: 'p1' } }]));
  });

  it.each([
    ['an unknown id', 'zz', 'The floor has no pocket with the id "zz".'],
    ['a text that is no id', 'p1; drop', /^id: /],
    ['an empty text', '', /^id: /],
    ['a list of ids', ['p1'], /object/],
    ['a number', 1, /object/],
  ])('refuses %s in place of the pocket id', (_, value, reason) => {
    expect(runFix([{ path: 'applyFix.1', value }])).toMatchObject({
      kind: 'refused',
      data: { path: 'applyFix.1', reason: expect.stringMatching(reason) },
    });
  });

  it('refuses a pocket with no fix, an unknown id, a field of the fix and a second fix of one number', () => {
    expect(runFix([{ path: 'applyFix.1', value: { id: 'k1' } }])).toMatchObject({
      data: { path: 'applyFix.1', reason: expect.stringContaining('offer no fix') },
    });
    expect(runFix([{ path: 'applyFix.1', value: { id: 'zz' } }])).toMatchObject({
      data: { reason: 'The floor has no pocket with the id "zz".' },
    });
    expect(runFix([{ path: 'applyFix.1.id', value: 'p1' }])).toMatchObject({
      data: { path: 'applyFix.1.id', reason: expect.stringContaining('whole fix') },
    });
    expect(
      runFix([
        { path: 'applyFix.1', value: { id: 'p1' } },
        { path: 'applyFix.1', value: { id: 'p1' } },
      ])
    ).toMatchObject({ data: { reason: expect.stringContaining('already') } });
  });
});

describe('an Outline cleanup', () => {
  const traced: Settings = {
    cutouts: [
      ...list(open),
      { id: 'g1', shape: 'path', x: 5, y: 20, width: 30, rotation: 0, cutDepth: 5 },
    ],
  };
  const runSmooth = (set: { path: string; value: unknown }[]) =>
    prepareCutoutChanges(traced, { summary: 'Smooth', set }, rules);

  it('runs the cleanup, and lists it before the pocket that it changes', () => {
    const op = { id: 'g1', simplify: 0.3, curves: true };
    const done = runSmooth([{ path: 'smooth.1', value: op }]);
    if (done.kind !== 'preview') throw new Error(JSON.stringify(done));
    expect(done.changes.map((change) => change.path)).toEqual(['smooth.1', 'cutouts.g1']);
    expect(done.changes.at(0)).toEqual({
      path: 'smooth.1',
      from: null,
      to: { kind: 'smooth', ...op },
    });
    expect(done.rows.map((r) => [r.kind, r.id])).toEqual([['change', 'g1']]);
  });

  it('refuses a pocket that is not a path, a cleanup with no outline, and one that changes nothing', () => {
    expect(runSmooth([{ path: 'smooth.1', value: { id: 'p1', simplify: 0.3 } }])).toMatchObject({
      data: { path: 'smooth.1', reason: expect.stringContaining('not a traced or drawn outline') },
    });
    expect(runSmooth([{ path: 'smooth.1', value: { id: 'g1', simplify: 2 } }])).toMatchObject({
      data: { path: 'smooth.1', reason: expect.stringContaining('No cleaned outline') },
    });
    // A search that stops early says so, and names what to try: it does not say that no outline holds.
    const stopped = runSmooth([{ path: 'smooth.1', value: { id: 'g1', simplify: 1.95 } }]);
    expect(stopped).toMatchObject({
      data: { path: 'smooth.1', reason: expect.stringContaining('work limit') },
    });
    expect(stopped).toMatchObject({
      data: { reason: expect.stringMatching(/Try a smaller simplify.*Outline section/) },
    });
    expect(
      runSmooth([{ path: 'smooth.1', value: { id: 'g1', simplify: 0, roundInside: 0 } }])
    ).toMatchObject({ data: { reason: expect.stringContaining('changes nothing') } });
  });

  it('takes the settings only in the steps of the cleanup controls', () => {
    expect(runSmooth([{ path: 'smooth.1', value: { id: 'g1', simplify: 0.02 } }])).toMatchObject({
      data: { path: 'smooth.1', reason: expect.stringContaining('simplify') },
    });
    expect(
      runSmooth([{ path: 'smooth.1', value: { id: 'g1', simplify: 0.3, roundInside: 1.2 } }])
    ).toMatchObject({ data: { reason: expect.stringContaining('roundInside') } });
    expect(
      runSmooth([{ path: 'smooth.1', value: { id: 'g1', simplify: 0.15, roundInside: 2.5 } }])
    ).toMatchObject({ kind: 'preview' });
  });

  it('refuses settings past the cleanup controls, a mirror, a field of the cleanup and a second cleanup of one number', () => {
    expect(runSmooth([{ path: 'smooth.1', value: { id: 'g1', simplify: 2.5 } }])).toMatchObject({
      data: { path: 'smooth.1', reason: expect.stringContaining('simplify') },
    });
    expect(
      runSmooth([{ path: 'smooth.1', value: { id: 'g1', simplify: 0.3, roundInside: 6 } }])
    ).toMatchObject({ data: { reason: expect.stringContaining('roundInside') } });
    expect(
      runSmooth([{ path: 'smooth.1', value: { id: 'g1', simplify: 0.3, mirror: 'vertical' } }])
    ).toMatchObject({ kind: 'refused' });
    expect(runSmooth([{ path: 'smooth.1.simplify', value: 0.3 }])).toMatchObject({
      data: { path: 'smooth.1.simplify', reason: expect.stringContaining('whole cleanup') },
    });
    expect(runSmooth([{ path: 'smooth.1', value: { id: 'zz', simplify: 0.3 } }])).toMatchObject({
      data: { reason: 'The floor has no pocket with the id "zz".' },
    });
    expect(
      runSmooth([
        { path: 'smooth.1', value: { id: 'g1', simplify: 0.3 } },
        { path: 'smooth.1', value: { id: 'g1', simplify: 0.3 } },
      ])
    ).toMatchObject({ data: { reason: expect.stringContaining('already') } });
  });

  it('gives each pocket one cleanup, as the editor starts every setting from the outline as it stood', () => {
    expect(
      runSmooth([
        { path: 'smooth.1', value: { id: 'g1', simplify: 0.3 } },
        { path: 'smooth.2', value: { id: 'g1', simplify: 1.5, curves: true } },
      ])
    ).toMatchObject({
      data: { path: 'smooth.2', reason: expect.stringContaining('one cleanup') },
    });
  });

  it('lists each cleanup just before the pocket that it changes', () => {
    const two: Settings = {
      cutouts: [
        ...(traced.cutouts as Pocket[]),
        { id: 'g2', shape: 'path', x: 40, y: 20, width: 20 },
      ],
    };
    const done = prepareCutoutChanges(
      two,
      {
        summary: 'Smooth',
        set: [
          { path: 'smooth.1', value: { id: 'g2', simplify: 0.3 } },
          { path: 'smooth.2', value: { id: 'g1', simplify: 1 } },
        ],
      },
      rules
    );
    if (done.kind !== 'preview') throw new Error(JSON.stringify(done));
    expect(done.changes.map((change) => change.path)).toEqual([
      'smooth.2',
      'cutouts.g1',
      'smooth.1',
      'cutouts.g2',
    ]);
  });

  // The stub's cleanup widens a pocket to 31 mm.
  const widened = (params: Settings) =>
    list(params)
      .filter((p) => p.width === 31)
      .map((p) => p.id);

  it('refuses a cleanup that reaches past the floor, with the off-floor reason even at the corner', () => {
    const past: CutoutRules = {
      ...rules,
      offFloor: (params) => ({
        ids: widened(params),
        room: null,
        grows: true,
        fits: false,
        movable: [],
      }),
    };
    const smoothed = (rulesFor: CutoutRules) =>
      prepareCutoutChanges(
        traced,
        { summary: 'Smooth', set: [{ path: 'smooth.1', value: { id: 'g1', simplify: 1.5 } }] },
        rulesFor
      );
    expect(smoothed(past)).toMatchObject({
      kind: 'refused',
      data: { path: 'smooth.1', reason: expect.stringContaining('past the floor') },
    });
    // A cleanup that grows the pocket past the left wall moves its corner off the floor.
    const leftward: CutoutRules = {
      ...past,
      smooth: (params, op) => ({
        outcome: 'smoothed',
        params: {
          ...params,
          cutouts: list(params).map((p) => (p.id === op.id ? { ...p, x: -0.2, width: 31 } : p)),
        },
        cost: 31,
      }),
    };
    expect(smoothed(leftward)).toMatchObject({
      data: { path: 'smooth.1', reason: expect.stringContaining('smaller simplify') },
    });
  });

  it('keeps a pocket that was past the floor before the cleanup, as the corner rule keeps a fault', () => {
    const already: CutoutRules = {
      ...rules,
      offFloor: () => ({ ids: ['g1'], room: null, grows: true, fits: false, movable: [] }),
    };
    expect(
      prepareCutoutChanges(
        traced,
        { summary: 'Smooth', set: [{ path: 'smooth.1', value: { id: 'g1', simplify: 1.5 } }] },
        already
      )
    ).toMatchObject({ kind: 'preview' });
  });

  it('still places a pocket that a field change moves after its cleanup, with the corner rule', () => {
    const moved = prepareCutoutChanges(
      traced,
      {
        summary: 'Smooth and move',
        set: [
          { path: 'smooth.1', value: { id: 'g1', simplify: 1.5 } },
          // Past the stub's 80 mm floor, and inside what its design check takes.
          { path: 'g1.x', value: 90 },
        ],
      },
      rules
    );
    expect(moved).toMatchObject({
      kind: 'refused',
      data: { path: 'g1.x', reason: expect.stringContaining('start off the floor') },
    });
  });

  it('cleans pockets that cost at most 1000 in all in one call, counted as they stood', () => {
    const long: Settings = {
      cutouts: [
        { id: 'h0', shape: 'path', x: 5, y: 5, width: 600 },
        { id: 'h1', shape: 'path', x: 5, y: 5, width: 600 },
        { id: 'h2', shape: 'path', x: 5, y: 5, width: 1200 },
      ],
    };
    const smooth = (ids: string[]) =>
      prepareCutoutChanges(
        long,
        {
          summary: 'Smooth',
          set: ids.map((id, i) => ({ path: `smooth.${i + 1}`, value: { id, simplify: 0.5 } })),
        },
        rules
      );
    expect(smooth(['h0'])).toMatchObject({ kind: 'preview' });
    // h0 cleans to 31 mm, and still counts as the 600 that it cost before.
    expect(smooth(['h0', 'h1'])).toMatchObject({
      data: { path: 'smooth.2', reason: expect.stringContaining('in a later call') },
    });
    // A pocket past the limit by itself never fits a later call, first or not.
    for (const ids of [['h2'], ['h0', 'h2']]) {
      expect(smooth(ids)).toMatchObject({
        data: { reason: expect.stringContaining('Outline section') },
      });
    }
  });

  it('runs cleanups and arrange ops in separate calls', () => {
    for (const set of [
      [
        { path: 'smooth.1', value: { id: 'g1', simplify: 0.5 } },
        { path: 'arrange.1', value: {} },
      ],
      [
        { path: 'arrange.1', value: {} },
        { path: 'smooth.1', value: { id: 'g1', simplify: 0.5 } },
      ],
    ]) {
      expect(runSmooth(set)).toMatchObject({
        data: { path: set[1].path, reason: expect.stringContaining('separate calls') },
      });
    }
  });

  it('cleans at most 8 pockets in one call', () => {
    const many: Settings = {
      cutouts: Array.from({ length: 9 }, (_, i) => ({
        id: `g${i}`,
        shape: 'path',
        x: 5,
        y: 5,
        width: 10,
      })),
    };
    const set = Array.from({ length: 9 }, (_, i) => ({
      path: `smooth.${i + 1}`,
      value: { id: `g${i}`, simplify: 0.5 },
    }));
    expect(prepareCutoutChanges(many, { summary: 'Smooth', set }, rules)).toMatchObject({
      data: { path: 'smooth.9', reason: expect.stringContaining('at most 8') },
    });
  });

  it('refuses a cleanup that thins the plastic beside the pocket, and keeps a fault that it leaves as it was', () => {
    const thin = (mm: number): CutoutRules => ({
      ...rules,
      issues: (params) =>
        widened(params).length > 0 || mm === 0.5
          ? [{ kind: 'thin', ids: ['g1', 'p1'], mm: widened(params).length > 0 ? mm : 0.5 }]
          : [],
    });
    const smoothed = (rulesFor: CutoutRules) =>
      prepareCutoutChanges(
        traced,
        { summary: 'Smooth', set: [{ path: 'smooth.1', value: { id: 'g1', simplify: 1.5 } }] },
        rulesFor
      );
    expect(smoothed(thin(0.7))).toMatchObject({
      data: {
        path: 'smooth.1',
        reason: expect.stringContaining(
          'With these changes, the cleanup leaves 0.7 mm of plastic between pockets "g1" and "p1"'
        ),
      },
    });
    expect(smoothed(thin(0.5))).toMatchObject({ kind: 'preview' });
  });
});

describe('a pocket with the outline of a photo trace', () => {
  const hook: TracedOutline['points'] = [
    [0, 0],
    [120, 0],
    [120, 40],
    [100, 40],
    [100, 12],
    [0, 12],
  ];
  const kept: Record<string, TracedOutline> = {
    'aaaaaa.t1': { units: 'mm', long: 120, slack: 0.3, points: hook },
    'aaaaaa.t2': { units: 'px', long: 120, slack: 0.3, points: hook },
    'aaaaaa.t3': { units: 'px', long: 10, slack: 0, points: hook },
  };
  const cut: NewPathPocket[] = [];
  const fits: (TraceFit | undefined)[] = [];
  const tracing: CutoutRules = {
    ...rules,
    tracedOutline: (trace) => kept[trace] ?? null,
    addPath: (params, pocket, id, traced) => {
      cut.push(pocket);
      fits.push(traced);
      return rules.addPath(params, pocket, id);
    },
  };
  const add = (value: Record<string, unknown>, editor: CutoutRules = tracing) =>
    prepareCutoutChanges(
      open,
      {
        summary: 'Add a pocket',
        set: [{ path: 'new.1', value: { shape: 'path', x: 3, y: 4, ...value } }],
      },
      editor
    );
  const refusal = (value: Record<string, unknown>, editor?: CutoutRules): string => {
    const prepared = add(value, editor);
    if (prepared.kind !== 'refused' || prepared.data.outcome !== 'refused') {
      throw new Error('not refused');
    }
    expect(prepared.data.path).toBe('new.1');
    return prepared.data.reason;
  };

  beforeEach(() => {
    cut.length = 0;
    fits.length = 0;
  });

  it('tells the editor how far the trace can lie outside the points, at the size of the pocket', () => {
    add({ trace: 'aaaaaa.t1' });
    add({ trace: 'aaaaaa.t1', lengthMm: 60 });
    add({ trace: 'aaaaaa.t2', lengthMm: 240 });
    add({ points: hook });

    expect(fits).toEqual([{ slackMm: 0.3 }, { slackMm: 0.15 }, { slackMm: 0.6 }, undefined]);
  });

  it('gives the editor the points of the trace at their size, and no trace id', () => {
    const prepared = add({ trace: 'aaaaaa.t1', label: 'Hook' });

    expect(prepared.kind).toBe('preview');
    expect(cut).toEqual([{ shape: 'path', x: 3, y: 4, label: 'Hook', points: hook }]);
  });

  it('sizes the outline by the length that the model gives, with a scale and with none', () => {
    add({ trace: 'aaaaaa.t1', lengthMm: 60 });
    add({ trace: 'aaaaaa.t2', lengthMm: 240 });

    expect(cut.map((pocket) => pocket.points)).toEqual([
      hook.map(([x, y]) => [x / 2, y / 2]),
      hook.map(([x, y]) => [x * 2, y * 2]),
    ]);
    expect(cut.every((pocket) => !('lengthMm' in pocket) && !('trace' in pocket))).toBe(true);
  });

  it('refuses an outline with no scale until the model gives its length', () => {
    expect(refusal({ trace: 'aaaaaa.t2' })).toContain('Give lengthMm');
    expect(cut).toEqual([]);
  });

  it('refuses a trace that the app does not hold, and says how to get it again', () => {
    const reason = refusal({ trace: 'bbbbbb.t1' });
    expect(reason).toContain('call read_photo_outlines again');
    // An outline that was too rough to keep has no id that works, and a new photo does not help.
    expect(reason).toContain('too rough');
    expect(cut).toEqual([]);
  });

  it('refuses a trace where the tool keeps none, with the way that works there', () => {
    expect(refusal({ trace: 'aaaaaa.t1' }, rules)).toBe(
      'This tool keeps no photo traces. Give the outline as points or as d.'
    );
  });

  it('refuses an outline that the length makes larger than a pocket can be', () => {
    expect(refusal({ trace: 'aaaaaa.t3', lengthMm: 500 })).toContain('points');
    expect(cut).toEqual([]);
  });

  it('refuses a trace with a second outline, a length with no trace, and an id of another form', () => {
    expect(refusal({ trace: 'aaaaaa.t1', points: hook })).toContain('one way');
    expect(refusal({ trace: 'aaaaaa.t1', d: 'M0 0h9v9z' })).toContain('one way');
    expect(refusal({ points: hook, lengthMm: 50 })).toContain('lengthMm goes with trace');
    expect(refusal({ trace: 'AAAAAA.t1' })).toContain('trace');
    expect(refusal({ trace: 'aaaaaa.t1', lengthMm: 1 })).toContain('lengthMm');
    expect(cut).toEqual([]);
  });
});

describe('a new knife slot', () => {
  const slot = { shape: 'knifeSlot', preset: 'utility', x: 5, y: 20, handleSide: 'start' };
  const reasonOf = (value: unknown): unknown => {
    const prepared = run([{ path: 'new.1', value }]);
    return prepared.kind === 'refused' && prepared.data.outcome === 'refused'
      ? prepared.data.reason
      : null;
  };

  it('prepares a slot from a preset and a handle side, with its turn and its label', () => {
    // Turned, the 60 mm slot reaches 28 mm toward the front from its corner.
    const prepared = run([
      { path: 'new.1', value: { ...slot, y: 30, rotation: 90, label: 'Utility' } },
    ]);
    if (prepared.kind !== 'preview') throw new Error(JSON.stringify(prepared));
    expect(prepared.rows.map((r) => [r.kind, r.id])).toEqual([['add', 'n1']]);
    expect(list(prepared.params).at(-1)).toMatchObject({
      id: 'n1',
      shape: 'knifeSlot',
      preset: 'utility',
      handleSide: 'start',
      rotation: 90,
      label: 'Utility',
      cutDepth: 10,
    });
  });

  it('refuses the sizes that the preset sets', () => {
    expect(reasonOf({ ...slot, width: 60 })).toBe(
      'A knife slot takes width, depth and cutDepth from its preset. Leave out width, or choose another preset.'
    );
    expect(reasonOf({ ...slot, depth: 3, cutDepth: 20 })).toBe(
      'A knife slot takes width, depth and cutDepth from its preset. Leave out depth and cutDepth, or choose another preset.'
    );
  });

  it('refuses a preset, a handle side or a turn that the editor does not take, and an option', () => {
    expect(reasonOf({ ...slot, preset: 'cleaver' })).toMatch(/^preset: /);
    expect(reasonOf({ ...slot, handleSide: 'front' })).toMatch(/^handleSide: /);
    expect(reasonOf({ ...slot, rotation: 45 })).toMatch(/^rotation: /);
    expect(reasonOf({ ...slot, clearance: 0.5 })).toContain('clearance');
    const { handleSide: _side, ...sideless } = slot;
    expect(reasonOf(sideless)).toMatch(/^handleSide: /);
  });

  it('refuses a slot deeper than the fill, with the height that holds it', () => {
    expect(run([{ path: 'new.1', value: { ...slot, preset: 'santoku7' } }])).toEqual({
      kind: 'refused',
      data: {
        outcome: 'refused',
        path: 'new.1',
        reason:
          'The knife slot needs a bin 9 height units tall, and this tool does not resize the bin. This fill keeps its height from the floor, so the room also keeps cutoutConfig.topOffset, the fill top 2 mm under the rim: the fill then deepens with the bin.',
        room: [
          { path: 'height', value: 9 },
          { path: 'cutoutConfig.topOffset', value: 2 },
        ],
      },
    });
    expect(reasonOf({ ...slot, preset: 'chef8' })).toBe(
      'The chef8 slot cuts 500 mm deep, and no bin height that the designer allows has a fill that deep. Choose a smaller knife.'
    );
  });

  it('refuses a slot past the floor, with the bin size that holds it', () => {
    expect(run([{ path: 'new.1', value: { ...slot, x: 75 } }])).toEqual({
      kind: 'refused',
      data: {
        outcome: 'refused',
        path: 'new.1',
        reason:
          'These changes put "new.1" past the floor. The bin needs 2 x 3 grid units, and this tool does not resize the bin.',
        room: [
          { path: 'width', value: 2 },
          { path: 'depth', value: 3 },
        ],
      },
    });
  });
});
