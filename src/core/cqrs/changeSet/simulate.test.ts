import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isErr, isOk } from '@/core/result';
import { STAGING_ID } from '@/core/constants';
import { binId, designId, gridUnits, heightUnits, layerId } from '@/core/types';
import type { Bin, Layout, LayoutId } from '@/core/types';
import { useLayoutStore } from '@/core/store/layout';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { _resetUndoCaptureState } from '@/core/cqrs/middleware/undoCapture';
import { commandBus } from '@/core/cqrs/bus/commandBus';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { produce } from 'immer';
import { applyChangeSetEvents, simulateChangeSet } from './simulate';
import { placedSlant, registerLinkedSlantResolver } from '@/shared/utils/placedSlant';
import type { LinkedSlantFacts } from '@/shared/utils/placedSlant';
import { changeOpSchema, plainChangeOpSchema } from './schema';
import type { ChangeOp, ChangeSet } from './schema';
import { layoutRevision } from './revision';

const bin = (id: string, x: number, y: number, extra: Partial<Bin> = {}): Bin => ({
  id: binId(id),
  layerId: layerId('layer1'),
  x: gridUnits(x),
  y: gridUnits(y),
  width: gridUnits(2),
  depth: gridUnits(2),
  height: heightUnits(3),
  category: createTestLayout().categories[0].id,
  label: id,
  notes: '',
  ...extra,
});

const layout: Layout = createTestLayout({ bins: [bin('a', 0, 0), bin('b', 2, 0)] });

const set = (ops: ChangeOp[]): ChangeSet => ({
  v: 1,
  layoutId: 'layout-1',
  baseRev: layoutRevision(layout),
  summary: 'Test',
  ops,
});

describe('simulateChangeSet', () => {
  it('runs every op on a copy and leaves the input alone', () => {
    const result = simulateChangeSet(
      layout,
      set([
        { op: 'addCategory', ref: 'tools', name: 'Tools' },
        {
          op: 'addBin',
          ref: 'pliers',
          layer: { id: 'layer1' },
          x: 4,
          y: 0,
          width: 2,
          depth: 3,
          height: 4,
          label: 'Pliers',
          category: { ref: 'tools' },
          items: ['Needle-nose'],
        },
        { op: 'updateBin', bin: { id: 'a' }, set: { label: 'Screws', height: 4 } },
        { op: 'stashBin', bin: { id: 'b' } },
      ])
    );
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    const { layout: after, events, refs } = result.value;
    expect(events.map((e) => e.type)).toEqual([
      'category.added',
      'bin.added',
      'bin.updated',
      'bin.movedToStaging',
    ]);
    const pliers = after.bins.find((b) => b.id === refs.pliers);
    expect(pliers).toMatchObject({ label: 'Pliers', category: refs.tools, width: 2, depth: 3 });
    expect(pliers?.items?.map((i) => i.name)).toEqual(['Needle-nose']);
    expect(after.bins.find((b) => b.id === 'a')).toMatchObject({ label: 'Screws', height: 4 });
    expect(after.bins.find((b) => b.id === 'b')?.layerId).toBe(STAGING_ID);
    expect(layout.bins).toHaveLength(2);
    expect(layout.bins[0].label).toBe('a');
  });

  it('replays to the same layout from its events alone', () => {
    const result = simulateChangeSet(
      layout,
      set([
        { op: 'addLayer', ref: 'top' },
        { op: 'addBin', layer: { ref: 'top' }, x: 0, y: 0, width: 2, depth: 2, height: 3 },
        { op: 'moveBin', bin: { id: 'b' }, layer: { id: 'layer1' }, x: 4, y: 4 },
        { op: 'deleteBin', bin: { id: 'a' } },
      ])
    );
    if (!isOk(result)) throw new Error(JSON.stringify(result.error));
    const replayed = produce(layout, (draft) => applyChangeSetEvents(draft, result.value.events));
    expect(replayed).toEqual(result.value.layout);
  });

  it('brings a stashed bin back with a move', () => {
    const stashed = createTestLayout({ bins: [bin('s', 0, 0, { layerId: layerId(STAGING_ID) })] });
    const result = simulateChangeSet(stashed, {
      ...set([{ op: 'moveBin', bin: { id: 's' }, layer: { id: 'layer1' }, x: 1, y: 1 }]),
      baseRev: layoutRevision(stashed),
    });
    if (!isOk(result)) throw new Error(JSON.stringify(result.error));
    expect(result.value.events[0].type).toBe('bin.movedFromStaging');
    expect(result.value.layout.bins[0]).toMatchObject({ layerId: 'layer1', x: 1, y: 1 });
  });

  it('stops at the first op that a real edit would refuse, and names it', () => {
    const result = simulateChangeSet(
      layout,
      set([
        { op: 'updateBin', bin: { id: 'a' }, set: { label: 'Fine' } },
        { op: 'addBin', layer: { id: 'layer1' }, x: 1, y: 0, width: 2, depth: 2, height: 3 },
      ])
    );
    expect(isErr(result)).toBe(true);
    if (!isErr(result)) return;
    expect(result.error).toMatchObject({ opIndex: 1, op: 'addBin' });
    expect(result.error.reason.length).toBeGreaterThan(0);
  });

  it('refuses refs that are unknown, of the wrong kind or used twice', () => {
    const cases: ChangeOp[][] = [
      [{ op: 'deleteBin', bin: { ref: 'ghost' } }],
      [
        { op: 'addLayer', ref: 'x' },
        { op: 'deleteBin', bin: { ref: 'x' } },
      ],
      [
        { op: 'addLayer', ref: 'x' },
        { op: 'addCategory', ref: 'x', name: 'Again' },
      ],
      [{ op: 'deleteBin', bin: { id: 'missing' } }],
    ];
    for (const ops of cases) {
      const result = simulateChangeSet(layout, set(ops));
      expect(isErr(result), JSON.stringify(ops)).toBe(true);
    }
  });

  it('applies the bus schema, as a dispatched command would', () => {
    const result = simulateChangeSet(
      layout,
      set([{ op: 'addBin', layer: { id: 'layer1' }, x: 6, y: 6, width: -1, depth: 2, height: 3 }])
    );
    expect(isErr(result)).toBe(true);
  });
});

describe('a grid resize', () => {
  it('grows the grid, so a later op in the set can place a bin in the new room', () => {
    const add = {
      op: 'addBin',
      layer: { id: 'layer1' },
      x: 10,
      y: 0,
      width: 2,
      depth: 2,
      height: 3,
    } as const;
    expect(isErr(simulateChangeSet(layout, set([add])))).toBe(true);

    const result = simulateChangeSet(
      layout,
      set([{ op: 'setGridSize', width: 12, depth: 8.5 }, add])
    );
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value.layout.drawer).toMatchObject({ width: 12, depth: 8.5 });
    expect(result.value.layout.bins).toHaveLength(3);
  });

  it('stashes the bins that no longer fit, and the events replay to the same layout', () => {
    const result = simulateChangeSet(layout, set([{ op: 'setGridSize', width: 3, depth: 8 }]));
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    const placed = (one: Layout, id: string) => one.bins.find((b) => b.id === id)?.layerId;
    expect(placed(result.value.layout, 'a')).toBe('layer1');
    expect(placed(result.value.layout, 'b')).toBe(STAGING_ID);
    const replayed = produce(layout, (draft) => {
      applyChangeSetEvents(draft, result.value.events);
    });
    expect(replayed).toEqual(result.value.layout);
  });

  it('refuses a size under the floor of a custom drawer shape, and names the floor', () => {
    const U = 42;
    const shaped: Layout = {
      ...layout,
      bins: [],
      drawer: {
        ...layout.drawer,
        width: gridUnits(6),
        depth: gridUnits(4),
        outline: {
          vertices: [
            { x: 0, y: 0 },
            { x: 6 * U, y: 0 },
            { x: 6 * U, y: 2 * U },
            { x: 4 * U, y: 2 * U },
            { x: 4 * U, y: 4 * U },
            { x: 0, y: 4 * U },
          ],
        },
      },
    };
    const resize = {
      ...set([{ op: 'setGridSize', width: 5, depth: 4 }]),
      baseRev: layoutRevision(shaped),
    };
    const result = simulateChangeSet(shaped, resize);
    expect(isErr(result)).toBe(true);
    if (!isErr(result)) return;
    expect(result.error).toMatchObject({ opIndex: 0, op: 'setGridSize' });
    expect(result.error.reason).toContain('at least 6 x 4');
    // MCP edits and change links take no setDrawerOutline, so only the app hears of it.
    expect(result.error.reason).not.toContain('setDrawerOutline');
  });

  it('refuses a resize that leaves out a bin that the set added, moved or grew, and names it', () => {
    const shrink = { op: 'setGridSize', width: 4, depth: 8 } as const;
    const cases: [ChangeOp, string][] = [
      [
        {
          op: 'addBin',
          ref: 'new',
          layer: { id: 'layer1' },
          x: 4,
          y: 0,
          width: 2,
          depth: 2,
          height: 3,
        },
        '{ ref: "new" }',
      ],
      [{ op: 'moveBin', bin: { id: 'a' }, layer: { id: 'layer1' }, x: 4, y: 2 }, '"a"'],
      [{ op: 'updateBin', bin: { id: 'b' }, set: { width: 3 } }, '"b"'],
    ];
    for (const [placing, name] of cases) {
      const result = simulateChangeSet(layout, set([placing, shrink]));
      expect(isErr(result)).toBe(true);
      if (!isErr(result)) continue;
      expect(result.error).toMatchObject({ opIndex: 1, op: 'setGridSize' });
      expect(result.error.reason).toContain(name);
      expect(result.error.reason).toContain('Put setGridSize before');
    }
  });

  it('lets a resize stash the bins that the set did not place, and keeps a moved bin that still fits', () => {
    const result = simulateChangeSet(
      layout,
      set([
        { op: 'moveBin', bin: { id: 'a' }, layer: { id: 'layer1' }, x: 0, y: 2 },
        { op: 'setGridSize', width: 3, depth: 8 },
      ])
    );
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value.layout.bins.find((b) => b.id === 'a')).toMatchObject({
      layerId: 'layer1',
      y: 2,
    });
    expect(result.value.layout.bins.find((b) => b.id === 'b')?.layerId).toBe(STAGING_ID);
  });

  it('takes the set that follows the refusal: the resize first, then the bin inside the new grid', () => {
    const result = simulateChangeSet(
      layout,
      set([
        { op: 'setGridSize', width: 4, depth: 8 },
        { op: 'addBin', layer: { id: 'layer1' }, x: 2, y: 2, width: 2, depth: 2, height: 3 },
      ])
    );
    expect(isOk(result)).toBe(true);
    if (!isOk(result)) return;
    expect(result.value.layout.bins.filter((b) => b.layerId === 'layer1')).toHaveLength(3);
  });

  it('takes whole or half units in the grid range, in the app ops and the plain ops', () => {
    for (const schema of [changeOpSchema, plainChangeOpSchema]) {
      expect(schema.safeParse({ op: 'setGridSize', width: 7.5, depth: 50 }).success).toBe(true);
      for (const [width, depth] of [
        [7.25, 4],
        [0, 4],
        [4, 50.5],
      ]) {
        expect(schema.safeParse({ op: 'setGridSize', width, depth }).success).toBe(false);
      }
    }
  });
});

describe('a grid shift', () => {
  const U = 42;
  // An L: 6 x 2 along the front, 4 x 2 behind it on the left. The limit is half a pitch, 21 mm.
  const shaped: Layout = {
    ...layout,
    bins: [],
    drawer: {
      ...layout.drawer,
      width: gridUnits(6),
      depth: gridUnits(4),
      outline: {
        vertices: [
          { x: 0, y: 0 },
          { x: 6 * U, y: 0 },
          { x: 6 * U, y: 2 * U },
          { x: 4 * U, y: 2 * U },
          { x: 4 * U, y: 4 * U },
          { x: 0, y: 4 * U },
        ],
      },
    },
  };
  const shiftSet = (on: Layout, ops: ChangeOp[]): ChangeSet => ({
    ...set(ops),
    baseRev: layoutRevision(on),
  });
  const refusal = (on: Layout, ops: ChangeOp[]): string => {
    const result = simulateChangeSet(on, shiftSet(on, ops));
    if (!isErr(result)) throw new Error('expected a refusal');
    expect(result.error).toMatchObject({ opIndex: ops.length - 1, op: 'setGridShift' });
    return result.error.reason;
  };

  it('shifts the grid of a shaped drawer through drawer.update, and the events replay', () => {
    const result = simulateChangeSet(shaped, shiftSet(shaped, [{ op: 'setGridShift', x: 4 }]));
    if (!isOk(result)) throw new Error(JSON.stringify(result.error));
    expect(result.value.events.map((e) => e.type)).toEqual(['drawer.updated']);
    expect(result.value.layout.drawer.gridShiftX).toBe(4);
    expect(result.value.layout.drawer.gridShiftY).toBeUndefined();
    const replayed = produce(shaped, (draft) => {
      applyChangeSetEvents(draft, result.value.events);
    });
    expect(replayed).toEqual(result.value.layout);
  });

  it('refuses a rectangle drawer, and names padding', () => {
    const reason = refusal(layout, [{ op: 'setGridShift', x: 4 }]);
    expect(reason).toContain('shaped drawer');
    expect(reason).toContain('Padding');
  });

  it('refuses a drawer whose plate does not sync with the layout', () => {
    const unsynced: Layout = {
      ...shaped,
      baseplateParams: { ...createTestLayout().baseplateParams, syncWithLayout: false },
    } as Layout;
    expect(refusal(unsynced, [{ op: 'setGridShift', y: 4 }])).toContain('sync');
  });

  it('refuses a value past the limit of the frame, and does not clamp it', () => {
    for (const op of [
      { op: 'setGridShift', x: 22 },
      { op: 'setGridShift', x: 0, y: -30 },
    ] as const) {
      expect(refusal(shaped, [op])).toContain('at most 21 mm');
    }
  });

  it('refuses a shift that stashes a bin that the set placed, and names it', () => {
    const reason = refusal(shaped, [
      {
        op: 'addBin',
        ref: 'corner',
        layer: { id: 'layer1' },
        x: 4,
        y: 0,
        width: 2,
        depth: 2,
        height: 3,
      },
      { op: 'setGridShift', x: 4 },
    ]);
    expect(reason).toContain('{ ref: "corner" }');
    expect(reason).toContain('Put setGridShift before');
  });

  it('takes x, y or both in mm, in the app ops and the plain ops', () => {
    for (const schema of [changeOpSchema, plainChangeOpSchema]) {
      expect(schema.safeParse({ op: 'setGridShift', x: 4 }).success).toBe(true);
      expect(schema.safeParse({ op: 'setGridShift', y: -2.5 }).success).toBe(true);
      expect(schema.safeParse({ op: 'setGridShift', x: 1, y: 2 }).success).toBe(true);
      expect(schema.safeParse({ op: 'setGridShift' }).success).toBe(false);
      expect(schema.safeParse({ op: 'setGridShift', x: '4' }).success).toBe(false);
      expect(schema.safeParse({ op: 'setGridShift', x: 4, z: 1 }).success).toBe(false);
    }
  });
});

describe('a half-unit edge', () => {
  const half: Layout = {
    ...layout,
    drawer: { ...layout.drawer, width: gridUnits(6.5), depth: gridUnits(4.5) },
  };
  const edgeSet = (on: Layout, ops: ChangeOp[]): ChangeSet => ({
    ...set(ops),
    baseRev: layoutRevision(on),
  });
  const refusal = (on: Layout, ops: ChangeOp[]): string => {
    const result = simulateChangeSet(on, edgeSet(on, ops));
    if (!isErr(result)) throw new Error('expected a refusal');
    expect(result.error).toMatchObject({ opIndex: ops.length - 1, op: 'setHalfUnitEdge' });
    return result.error.reason;
  };

  it('moves the half column and the half row through drawer.update, and the events replay', () => {
    const result = simulateChangeSet(
      half,
      edgeSet(half, [{ op: 'setHalfUnitEdge', column: 'left', row: 'front' }])
    );
    if (!isOk(result)) throw new Error(JSON.stringify(result.error));
    expect(result.value.events.map((e) => e.type)).toEqual(['drawer.updated']);
    expect(result.value.layout.drawer).toMatchObject({
      fractionalEdgeX: 'start',
      fractionalEdgeY: 'start',
    });
    expect(result.value.layout.bins).toEqual(half.bins);
    const replayed = produce(half, (draft) => {
      applyChangeSetEvents(draft, result.value.events);
    });
    expect(replayed).toEqual(result.value.layout);
  });

  it('moves one side and keeps the other', () => {
    const left: Layout = {
      ...half,
      drawer: { ...half.drawer, fractionalEdgeX: 'start', fractionalEdgeY: 'start' },
    };
    const result = simulateChangeSet(left, edgeSet(left, [{ op: 'setHalfUnitEdge', row: 'back' }]));
    if (!isOk(result)) throw new Error(JSON.stringify(result.error));
    expect(result.value.layout.drawer).toMatchObject({
      fractionalEdgeX: 'start',
      fractionalEdgeY: 'end',
    });
  });

  it('changes nothing when the half column and row are already there', () => {
    const result = simulateChangeSet(
      half,
      edgeSet(half, [{ op: 'setHalfUnitEdge', column: 'right', row: 'back' }])
    );
    if (!isOk(result)) throw new Error(JSON.stringify(result.error));
    expect(result.value.events).toEqual([]);
    expect(result.value.layout).toEqual(half);
  });

  it('refuses a side of the grid that has no half unit, and names the grid size', () => {
    expect(refusal(layout, [{ op: 'setHalfUnitEdge', column: 'left' }])).toContain(
      'no half column'
    );
    const wide: Layout = { ...layout, drawer: { ...layout.drawer, width: gridUnits(6.5) } };
    expect(refusal(wide, [{ op: 'setHalfUnitEdge', column: 'left', row: 'front' }])).toContain(
      'no half row'
    );
  });

  it('gives an example size that setGridSize takes, also at the largest grid', () => {
    const largest: Layout = {
      ...layout,
      drawer: { ...layout.drawer, width: gridUnits(50), depth: gridUnits(50) },
    };
    expect(refusal(largest, [{ op: 'setHalfUnitEdge', column: 'left' }])).toContain('such as 49.5');
    const tall: Layout = { ...largest, drawer: { ...largest.drawer, width: gridUnits(6.5) } };
    expect(refusal(tall, [{ op: 'setHalfUnitEdge', row: 'front' }])).toContain('such as 49.5');
    expect(refusal(layout, [{ op: 'setHalfUnitEdge', column: 'left' }])).toContain(
      `such as ${layout.drawer.width + 0.5}`
    );
  });

  it('sees a half unit that an earlier setGridSize in the set makes', () => {
    const result = simulateChangeSet(
      layout,
      edgeSet(layout, [
        { op: 'setGridSize', width: 6.5, depth: 4 },
        { op: 'setHalfUnitEdge', column: 'left' },
      ])
    );
    if (!isOk(result)) throw new Error(JSON.stringify(result.error));
    expect(result.value.layout.drawer.fractionalEdgeX).toBe('start');
  });

  it('takes a column, a row or both by side, in the app ops and the plain ops', () => {
    for (const schema of [changeOpSchema, plainChangeOpSchema]) {
      expect(schema.safeParse({ op: 'setHalfUnitEdge', column: 'left' }).success).toBe(true);
      expect(schema.safeParse({ op: 'setHalfUnitEdge', row: 'back' }).success).toBe(true);
      expect(
        schema.safeParse({ op: 'setHalfUnitEdge', column: 'right', row: 'front' }).success
      ).toBe(true);
      expect(schema.safeParse({ op: 'setHalfUnitEdge' }).success).toBe(false);
      expect(schema.safeParse({ op: 'setHalfUnitEdge', column: 'start' }).success).toBe(false);
      expect(schema.safeParse({ op: 'setHalfUnitEdge', row: 'left' }).success).toBe(false);
      expect(schema.safeParse({ op: 'setHalfUnitEdge', column: 'left', x: 1 }).success).toBe(false);
    }
  });
});

describe('a low-profile base', () => {
  const lowSet = (on: Layout, ops: ChangeOp[]): ChangeSet => ({
    ...set(ops),
    baseRev: layoutRevision(on),
  });
  const low: Layout = { ...layout, lowProfileBase: true };

  it('turns the low-profile base on and off, and the events replay', () => {
    for (const [on, enabled] of [
      [layout, true],
      [low, false],
    ] as const) {
      const result = simulateChangeSet(on, lowSet(on, [{ op: 'setLowProfileBase', enabled }]));
      if (!isOk(result)) throw new Error(JSON.stringify(result.error));
      expect(result.value.events.map((e) => e.type)).toEqual(['layout.lowProfileBaseSet']);
      expect(result.value.layout.lowProfileBase === true).toBe(enabled);
      if (!enabled) expect('lowProfileBase' in result.value.layout).toBe(false);
      const replayed = produce(on, (draft) => {
        applyChangeSetEvents(draft, result.value.events);
      });
      expect(replayed).toEqual(result.value.layout);
    }
  });

  it('changes nothing when the op sets the current value', () => {
    for (const [on, enabled] of [
      [layout, false],
      [low, true],
    ] as const) {
      const result = simulateChangeSet(on, lowSet(on, [{ op: 'setLowProfileBase', enabled }]));
      if (!isOk(result)) throw new Error(JSON.stringify(result.error));
      expect(result.value.events).toEqual([]);
      expect(result.value.layout).toEqual(on);
    }
  });

  it('takes enabled as a boolean only, in the app ops and the plain ops', () => {
    for (const schema of [changeOpSchema, plainChangeOpSchema]) {
      expect(schema.safeParse({ op: 'setLowProfileBase', enabled: true }).success).toBe(true);
      expect(schema.safeParse({ op: 'setLowProfileBase', enabled: false }).success).toBe(true);
      expect(schema.safeParse({ op: 'setLowProfileBase' }).success).toBe(false);
      expect(schema.safeParse({ op: 'setLowProfileBase', enabled: 'yes' }).success).toBe(false);
      expect(schema.safeParse({ op: 'setLowProfileBase', enabled: true, x: 1 }).success).toBe(
        false
      );
    }
  });

  describe('through the bus', () => {
    const mutations = createCqrsMutations(commandBus);

    beforeEach(() => {
      resetAllStores();
      _resetUndoCaptureState();
      useLayoutStore.setState({ layout, activeLayoutId: 'layout-1' as LayoutId });
    });

    it('applies with a moved bin, and one Undo reverts both', () => {
      const result = mutations.applyChangeSet(
        lowSet(layout, [
          { op: 'setLowProfileBase', enabled: true },
          { op: 'moveBin', bin: { id: 'a' }, layer: { id: 'layer1' }, x: 4, y: 4 },
        ])
      );
      if (!isOk(result)) throw new Error(JSON.stringify(result.error));
      const after = useLayoutStore.getState().layout;
      expect(after.lowProfileBase).toBe(true);
      expect(after.bins.find((b) => b.id === 'a')).toMatchObject({ x: 4, y: 4 });
      expect(useHistoryStore.getState().past).toHaveLength(1);

      useHistoryStore.getState().undo();
      expect(useLayoutStore.getState().layout).toEqual(layout);
    });
  });
});

describe('a print bed', () => {
  const bedSet = (on: Layout, ops: ChangeOp[]): ChangeSet => ({
    ...set(ops),
    baseRev: layoutRevision(on),
  });
  const run = (on: Layout, op: ChangeOp) => {
    const result = simulateChangeSet(on, bedSet(on, [op]));
    if (!isOk(result)) throw new Error(JSON.stringify(result.error));
    return result.value;
  };

  it('sets the width and the depth, and the events replay', () => {
    const result = run(layout, { op: 'setPrintBed', width: 180, depth: 200 });
    expect(result.events.map((e) => e.type)).toEqual(['layout.printBedSizeSet']);
    expect(result.layout.printBedSize).toBe(180);
    expect(result.layout.printBedDepth).toBe(200);
    const replayed = produce(layout, (draft) => {
      applyChangeSetEvents(draft, result.events);
    });
    expect(replayed).toEqual(result.layout);
  });

  it('stores a square bed with no depth', () => {
    const deep: Layout = { ...layout, printBedSize: 256 as Layout['printBedSize'] };
    const oblong = run(deep, { op: 'setPrintBed', width: 300, depth: 250 }).layout;
    for (const op of [
      { op: 'setPrintBed', width: 180 },
      { op: 'setPrintBed', width: 180, depth: 180 },
    ] as const) {
      const square = run(oblong, op).layout;
      expect(square.printBedSize).toBe(180);
      expect(square.printBedDepth).toBeUndefined();
    }
  });

  it('changes nothing when the op sets the current bed', () => {
    const current = { ...layout, printBedSize: 220 as Layout['printBedSize'] };
    for (const op of [
      { op: 'setPrintBed', width: 220 },
      { op: 'setPrintBed', width: 220, depth: 220 },
    ] as const) {
      const result = run(current, op);
      expect(result.events).toEqual([]);
      expect(result.layout).toEqual(current);
    }
  });

  it('refuses a bed outside what the Print bed field takes, in the app ops and the plain ops', () => {
    for (const schema of [changeOpSchema, plainChangeOpSchema]) {
      expect(schema.safeParse({ op: 'setPrintBed', width: 180 }).success).toBe(true);
      expect(schema.safeParse({ op: 'setPrintBed', width: 42, depth: 3000 }).success).toBe(true);
      expect(schema.safeParse({ op: 'setPrintBed', width: 41 }).success).toBe(false);
      expect(schema.safeParse({ op: 'setPrintBed', width: 180, depth: 3001 }).success).toBe(false);
      expect(schema.safeParse({ op: 'setPrintBed', width: Infinity }).success).toBe(false);
      expect(schema.safeParse({ op: 'setPrintBed', width: '180' }).success).toBe(false);
      expect(schema.safeParse({ op: 'setPrintBed' }).success).toBe(false);
      expect(schema.safeParse({ op: 'setPrintBed', width: 180, unit: 'mm' }).success).toBe(false);
    }
  });

  describe('through the bus', () => {
    const mutations = createCqrsMutations(commandBus);

    beforeEach(() => {
      resetAllStores();
      _resetUndoCaptureState();
      useLayoutStore.setState({ layout, activeLayoutId: 'layout-1' as LayoutId });
    });

    it('applies with a moved bin, and one Undo reverts both', () => {
      const result = mutations.applyChangeSet(
        bedSet(layout, [
          { op: 'setPrintBed', width: 180 },
          { op: 'moveBin', bin: { id: 'a' }, layer: { id: 'layer1' }, x: 4, y: 4 },
        ])
      );
      if (!isOk(result)) throw new Error(JSON.stringify(result.error));
      const after = useLayoutStore.getState().layout;
      expect(after.printBedSize).toBe(180);
      expect(after.bins.find((b) => b.id === 'a')).toMatchObject({ x: 4, y: 4 });
      expect(useHistoryStore.getState().past).toHaveLength(1);

      useHistoryStore.getState().undo();
      expect(useLayoutStore.getState().layout).toEqual(layout);
    });
  });
});

describe('layoutRevision', () => {
  it('changes with an edit and ignores key order', () => {
    const reordered: Layout = {
      ...layout,
      bins: layout.bins.map((b) => Object.fromEntries(Object.entries(b).reverse()) as Bin),
    };
    expect(layoutRevision(reordered)).toBe(layoutRevision(layout));
    const edited = { ...layout, bins: [{ ...layout.bins[0], label: 'changed' }, layout.bins[1]] };
    expect(layoutRevision(edited)).not.toBe(layoutRevision(layout));
    expect(layoutRevision(layout)).toMatch(/^[0-9a-f]{16}$/);
    expect(layoutRevision({ ...layout, name: 'Renamed' })).toBe(layoutRevision(layout));
    expect(layoutRevision({ ...layout, gridUnitMm: 40 as Layout['gridUnitMm'] })).not.toBe(
      layoutRevision(layout)
    );
  });
});

describe('a link from a bin to a design', () => {
  const designs: Readonly<Record<string, LinkedSlantFacts>> = {
    square: { width: 2, depth: 2, height: 3 },
    long: { width: 1, depth: 2, height: 3 },
    tall: { width: 2, depth: 2, height: 6 },
    spacer: { width: 2, depth: 2, height: 1 },
    model: { blocked: true },
    mesh: { width: 2, depth: 2, height: 3, blocked: true, kind: 'importedMesh' },
    upright: {
      width: 2,
      depth: 2,
      height: 3,
      config: { angleDeg: 45, side: 'front', endSupport: true },
    },
    leaning: {
      width: 1,
      depth: 2,
      height: 3,
      config: { angleDeg: 45, side: 'front', endSupport: true },
    },
    // A 2x2 L: its back-right 1x1 unit is empty.
    lshape: {
      width: 2,
      depth: 2,
      height: 3,
      cellMask: { cols: 4, rows: 4, cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] },
    },
  };
  beforeEach(() => {
    registerLinkedSlantResolver((id) => (Object.hasOwn(designs, id) ? designs[id] : undefined));
  });
  afterEach(() => registerLinkedSlantResolver(null));

  const link = (design: string | null, extra: object = {}): ChangeOp => ({
    op: 'updateBin',
    bin: { id: 'a' },
    set: { design, ...extra },
  });
  const linkOf = (result: ReturnType<typeof simulateChangeSet>, id = 'a'): unknown =>
    isOk(result) ? result.value.layout.bins.find((b) => b.id === id)?.linkedDesignId : 'refused';
  const reasonOf = (result: ReturnType<typeof simulateChangeSet>): string =>
    isErr(result) ? result.error.reason : '';

  it('links a bin to a design of its size, and null removes the link', () => {
    const linked = simulateChangeSet(layout, set([link('square')]));
    expect(linkOf(linked)).toBe('square');
    if (!isOk(linked)) return;
    const applied = produce(layout, (draft) => applyChangeSetEvents(draft, linked.value.events));
    expect(applied.bins.find((b) => b.id === 'a')?.linkedDesignId).toBe('square');

    const unlinked = simulateChangeSet(applied, { ...set([link(null)]), baseRev: 'x' });
    expect(linkOf(unlinked)).toBeUndefined();
  });

  it('takes a bin below 2u only with a design of that height', () => {
    const low: ChangeOp = { op: 'updateBin', bin: { id: 'a' }, set: { height: 1 } };
    expect(linkOf(simulateChangeSet(layout, set([link('spacer', { height: 1 })])))).toBe('spacer');
    expect(reasonOf(simulateChangeSet(layout, set([low])))).toContain('at least 2');
    expect(reasonOf(simulateChangeSet(layout, set([link(null, { height: 1 })])))).toContain(
      'at least 2'
    );
    const added: ChangeOp = {
      op: 'addBin',
      layer: { id: 'layer1' },
      x: 4,
      y: 0,
      width: 2,
      depth: 2,
      height: 1,
    };
    expect(reasonOf(simulateChangeSet(layout, set([added])))).toContain('at least 2');
  });

  it("gives a linked bin the design's shape, in the preview and in what Apply writes", () => {
    const linked = simulateChangeSet(layout, set([link('lshape')]));
    if (!isOk(linked)) throw new Error('refused');
    const shape = designs.lshape.cellMask;
    expect(linked.value.layout.bins.find((b) => b.id === 'a')?.cellMask).toEqual(shape);
    const applied = produce(layout, (draft) => applyChangeSetEvents(draft, linked.value.events));
    expect(applied.bins.find((b) => b.id === 'a')?.cellMask).toEqual(shape);
  });

  it('takes a design whose footprint is a quarter turn of the bin', () => {
    const wide = createTestLayout({
      bins: [bin('a', 0, 0, { width: gridUnits(2), depth: gridUnits(1) })],
    });
    expect(linkOf(simulateChangeSet(wide, set([link('long')])))).toBe('long');
  });

  it('links a bin that the same set adds', () => {
    const result = simulateChangeSet(
      layout,
      set([
        {
          op: 'addBin',
          ref: 'n',
          layer: { id: 'layer1' },
          x: 4,
          y: 0,
          width: 2,
          depth: 2,
          height: 3,
        },
        { op: 'updateBin', bin: { ref: 'n' }, set: { design: 'square' } },
      ])
    );
    expect(isOk(result) && result.value.layout.bins.at(-1)?.linkedDesignId).toBe('square');
  });

  it('refuses a design that this device does not hold, by the name of the tool that lists them', () => {
    const result = simulateChangeSet(layout, set([link('gone')]));
    expect(reasonOf(result)).toContain('No saved design has the id "gone"');
    expect(reasonOf(result)).toContain('list_my_designs');
    // An id that is a key of every object names no design either.
    expect(linkOf(simulateChangeSet(layout, set([link('constructor')])))).toBe('refused');
  });

  it('refuses a design of another size, and the update that its advice names then links', () => {
    const refused = simulateChangeSet(layout, set([link('tall')]));
    expect(reasonOf(refused)).toContain('The design is 2 x 2 x 6, and the bin is 2 x 2 x 3');
    expect(reasonOf(refused)).toContain('Set width, depth and height in this updateBin');

    const followed = simulateChangeSet(
      layout,
      set([link('tall', { width: 2, depth: 2, height: 6 })])
    );
    expect(linkOf(followed)).toBe('tall');
  });

  it('refuses a later update in the set that takes the bin off the size of its design', () => {
    const taller: ChangeOp = { op: 'updateBin', bin: { id: 'a' }, set: { height: 6 } };
    const refused = simulateChangeSet(layout, set([link('square'), taller]));
    expect(isErr(refused) && refused.error.opIndex).toBe(1);
    expect(reasonOf(refused)).toContain('The design is 2 x 2 x 3, and the bin is 2 x 2 x 6');
    // A later update that keeps the size, or that removes the link first, passes.
    const renamed: ChangeOp = { op: 'updateBin', bin: { id: 'a' }, set: { label: 'Tray' } };
    expect(linkOf(simulateChangeSet(layout, set([link('square'), renamed])))).toBe('square');
    expect(linkOf(simulateChangeSet(layout, set([link('square'), link(null), taller])))).toBe(
      undefined
    );
  });

  describe('and the drawer margin', () => {
    const padded = (front: number): Layout => ({
      ...layout,
      baseplateParams: {
        magnetHoles: false,
        magnetDiameter: 6,
        magnetDepth: 2,
        paddingLeft: 0,
        paddingRight: 0,
        paddingFront: front,
        paddingBack: 0,
      } as Layout['baseplateParams'],
    });
    const run = (on: Layout, ops: ChangeOp[]) =>
      simulateChangeSet(on, { ...set(ops), baseRev: layoutRevision(on) });
    const binOf = (result: ReturnType<typeof simulateChangeSet>, id = 'a'): Bin | undefined =>
      isOk(result) ? result.value.layout.bins.find((b) => b.id === id) : undefined;

    it('links a bin and turns on Extend into drawer margin in one update, and the events replay', () => {
      const on = padded(6);
      const result = run(on, [link('square', { extendToMargin: true })]);
      expect(binOf(result)).toMatchObject({ linkedDesignId: 'square', extendToMargin: true });
      if (!isOk(result)) return;
      const applied = produce(on, (draft) => applyChangeSetEvents(draft, result.value.events));
      expect(applied.bins.find((b) => b.id === 'a')?.extendToMargin).toBe(true);
    });

    it('checks the place of a bin once, with the margin that the same update turns on', () => {
      // Without the margin, the design's end support stands in front of the drawer.
      expect(reasonOf(run(padded(6), [link('leaning', { width: 1 })]))).not.toBe('');
      const both = run(padded(6), [link('leaning', { width: 1, extendToMargin: true })]);
      expect(reasonOf(both)).toBe('');
      expect(binOf(both)).toMatchObject({
        width: 1,
        linkedDesignId: 'leaning',
        extendToMargin: true,
      });
    });

    const taper = { extendToMargin: true, marginTaper: { enabled: true, flare: 4 } };

    it('reads the shape that a link brings, so a shaped design extends with no taper', () => {
      const extended = run(padded(6), [link('lshape', { extendToMargin: true })]);
      expect(reasonOf(extended)).toBe('');
      expect(binOf(extended)).toMatchObject({ linkedDesignId: 'lshape', extendToMargin: true });
      expect(reasonOf(run(padded(6), [link('lshape', taper)]))).toContain('shaped');
    });

    const shaped = (more: Bin[] = []): Layout => ({
      ...padded(6),
      bins: [
        bin('a', 0, 0, {
          linkedDesignId: designId('lshape'),
          cellMask: { cols: 4, rows: 4, cells: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0] },
        }),
        ...more,
      ],
    });

    it('relinks a shaped bin to a rectangle that the margin keeps upright', () => {
      const result = run(shaped(), [link('upright', { extendToMargin: true })]);
      expect(reasonOf(result)).toBe('');
      expect(binOf(result)).toMatchObject({ linkedDesignId: 'upright', extendToMargin: true });
      expect(binOf(result)?.cellMask).toBeUndefined();
    });

    it('refuses a taper when the bin keeps its shape after the update', () => {
      // A bin in the empty corner of the L keeps the rectangle out, so the bin stays an L.
      const corner = bin('c', 1, 1, { width: gridUnits(1), depth: gridUnits(1) });
      expect(reasonOf(run(shaped([corner]), [link('square', taper)]))).toContain('shaped');
      expect(reasonOf(run(shaped([corner]), [link('square', { extendToMargin: true })]))).toBe('');
      const on = shaped([corner]);
      const flagged: Layout = {
        ...on,
        bins: on.bins.map((b) => (b.id === 'a' ? { ...b, extendToMargin: true } : b)),
      };
      expect(reasonOf(run(flagged, [link('square', taper)]))).toContain('shaped');
    });

    it('drops an expanded footprint on a resize, so the margin in the same update shows', () => {
      const fitted: Layout = {
        ...padded(6),
        bins: [
          bin('a', 0, 0, {
            linkedDesignId: designId('square'),
            overhang: { left: 3, right: 0, front: 0, back: 0 },
          }),
        ],
      };
      const result = run(fitted, [link('long', { width: 1, extendToMargin: true })]);
      expect(reasonOf(result)).toBe('');
      expect(binOf(result)).toMatchObject({ width: 1, extendToMargin: true });
      expect(binOf(result)?.overhang).toBeUndefined();
    });

    it('refuses the margin with no padding, and a taper turns it on there', () => {
      expect(reasonOf(run(padded(0), [link('square', { extendToMargin: true })]))).toContain(
        'no padding'
      );
      expect(
        binOf(run(padded(0), [link('square', { marginTaper: { enabled: true } })]))
      ).toMatchObject({
        extendToMargin: true,
        marginTaper: { profile: 'chamfer', enabled: true },
      });
    });

    it('takes a bin with no design, and refuses a design that prints as stored', () => {
      const unlinked: ChangeOp = {
        op: 'updateBin',
        bin: { id: 'b' },
        set: { extendToMargin: true },
      };
      const result = run(padded(6), [unlinked]);
      if (!isOk(result)) throw new Error('refused the margin');
      expect(result.value.layout.bins.find((bin) => bin.id === 'b')).toMatchObject({
        extendToMargin: true,
      });
      expect(reasonOf(run(padded(6), [link('mesh', { extendToMargin: true })]))).toContain(
        'prints as stored'
      );
    });

    it('takes the margin fields in the app ops only, and refuses an empty taper', () => {
      const op = { op: 'updateBin', bin: { id: 'a' }, set: { extendToMargin: true } };
      expect(changeOpSchema.safeParse(op).success).toBe(true);
      expect(plainChangeOpSchema.safeParse(op).success).toBe(false);
      const empty = { ...op, set: { marginTaper: {} } };
      expect(changeOpSchema.safeParse(empty).success).toBe(false);
    });
  });

  describe('to a design that leans', () => {
    const lean = (side: 'left' | 'right'): LinkedSlantFacts => ({
      width: 2,
      depth: 2,
      height: 6,
      config: { angleDeg: 45, side, endSupport: true },
    });
    const tall = (id: string, x: number): Bin => bin(id, x, 0, { height: heightUnits(6) });
    const leaning = createTestLayout({ bins: [tall('a', 0), tall('b', 2)] });
    const on = (target: string, design: string): ChangeSet => ({
      ...set([{ op: 'updateBin', bin: { id: target }, set: { design } }]),
      baseRev: layoutRevision(leaning),
    });

    beforeEach(() => {
      registerLinkedSlantResolver((id) =>
        id === 'left' ? lean('left') : id === 'right' ? lean('right') : undefined
      );
    });

    it('links a bin whose end support has free cells in the drawer', () => {
      const linked = simulateChangeSet(leaning, on('b', 'right'));
      expect(linkOf(linked, 'b')).toBe('right');
      // The fixture must reserve cells, or the refusals below prove nothing.
      const after = isOk(linked) ? linked.value.layout : leaning;
      const b = after.bins.find((each) => each.id === 'b');
      expect(b && placedSlant(b, after)?.support).toEqual({ x: 4, y: 0, width: 1, depth: 2 });
    });

    it('refuses a design whose end support is outside the drawer', () => {
      const refused = simulateChangeSet(leaning, on('a', 'left'));
      expect(reasonOf(refused)).toContain('The bin has no room for this design where it is');
    });

    it('refuses a design whose end support is on another bin', () => {
      const refused = simulateChangeSet(leaning, on('a', 'right'));
      expect(reasonOf(refused)).toContain('The bin has no room for this design where it is');
    });
  });

  it('refuses a design with no size of its own, such as an imported model', () => {
    expect(reasonOf(simulateChangeSet(layout, set([link('model')])))).toContain(
      'is not a bin design with a size'
    );
  });

  it('refuses each link when the app has no list of designs, as on a server', () => {
    registerLinkedSlantResolver(null);
    expect(linkOf(simulateChangeSet(layout, set([link('square')])))).toBe('refused');
    // To remove a link needs no design.
    const linked = createTestLayout({
      bins: [bin('a', 0, 0, { linkedDesignId: designId('square') })],
    });
    expect(linkOf(simulateChangeSet(linked, set([link(null)])))).toBeUndefined();
  });

  it('takes a design id only in the form that the app makes, and not at all in the plain ops', () => {
    const op = (design: unknown) => ({ op: 'updateBin', bin: { id: 'a' }, set: { design } });
    expect(changeOpSchema.safeParse(op('design_1796867416747_pe5kfz')).success).toBe(true);
    expect(changeOpSchema.safeParse(op(null)).success).toBe(true);
    for (const bad of ['', 'a b', '../x', 'x'.repeat(65), 7, {}]) {
      expect(changeOpSchema.safeParse(op(bad)).success).toBe(false);
    }
    expect(plainChangeOpSchema.safeParse(op('square')).success).toBe(false);
    expect(
      plainChangeOpSchema.safeParse({ op: 'updateBin', bin: { id: 'a' }, set: { label: 'x' } })
        .success
    ).toBe(true);
  });
});

describe('a slant', () => {
  const run = (on: Layout, ops: ChangeOp[]) =>
    simulateChangeSet(on, { ...set(ops), baseRev: layoutRevision(on) });
  const lean = (slant: unknown, id = 'a'): ChangeOp =>
    ({ op: 'updateBin', bin: { id }, set: { slant } }) as ChangeOp;
  const binOf = (result: ReturnType<typeof simulateChangeSet>, id = 'a'): Bin | undefined =>
    isOk(result) ? result.value.layout.bins.find((b) => b.id === id) : undefined;
  const reasonOf = (result: ReturnType<typeof simulateChangeSet>): string =>
    isErr(result) ? result.error.reason : '';

  it('leans a bin as the inspector does, and the events replay', () => {
    const slant = { angleDeg: 30, side: 'right', endSupport: true } as const;
    const result = run(layout, [lean(slant, 'b')]);
    expect(binOf(result, 'b')?.slant).toEqual(slant);
    if (!isOk(result)) return;
    const after = result.value.layout;
    const b = after.bins.find((each) => each.id === 'b');
    expect(b && placedSlant(b, after)?.support).not.toBeNull();
    const applied = produce(layout, (draft) => applyChangeSetEvents(draft, result.value.events));
    expect(applied.bins.find((each) => each.id === 'b')?.slant).toEqual(slant);
  });

  it("removes the bin's own slant with null", () => {
    const slanted = createTestLayout({
      bins: [bin('a', 0, 0, { slant: { angleDeg: 20, side: 'right' } }), bin('b', 2, 0)],
    });
    const result = run(slanted, [lean(null)]);
    expect(isOk(result)).toBe(true);
    expect(binOf(result)?.slant).toBeUndefined();
  });

  it('refuses an end support past the drawer, and the slant without it fits', () => {
    const slant = { angleDeg: 30, side: 'left', endSupport: true } as const;
    const reason = reasonOf(run(layout, [lean(slant)]));
    expect(reason).toContain('past the left edge of the drawer');
    expect(reason).toContain('Without endSupport it fits');
    expect(binOf(run(layout, [lean({ angleDeg: 30, side: 'left' })]))?.slant).toEqual({
      angleDeg: 30,
      side: 'left',
    });
  });

  it('names a bin on the cells of the end support', () => {
    const reason = reasonOf(run(layout, [lean({ angleDeg: 30, side: 'right', endSupport: true })]));
    expect(reason).toContain('"b" stand on the cells of an end support');
    expect(reason).toContain('Without endSupport it fits');
  });

  it('names a bin on another layer over it, and the stash that clears it', () => {
    const stacked = createTestLayout({
      layers: [
        { id: layerId('layer1'), name: 'Layer 1', height: heightUnits(3) },
        { id: layerId('layer2'), name: 'Layer 2', height: heightUnits(3) },
      ],
      bins: [bin('a', 0, 0), bin('top', 0, 0, { layerId: layerId('layer2') })],
    });
    const slant = { angleDeg: 30, side: 'right' } as const;
    const reason = reasonOf(run(stacked, [lean(slant)]));
    expect(reason).toContain('"top" on another layer stand over or under the bin');
    expect(reason).toContain('With "top" in the stash it fits');
    const cleared = run(stacked, [{ op: 'stashBin', bin: { id: 'top' } }, lean(slant)]);
    expect(binOf(cleared)?.slant).toEqual(slant);
  });

  it('names no next call that a later check of the same update refuses', () => {
    // The design does not exist, so a run without endSupport fails its link check too.
    const op: ChangeOp = {
      op: 'updateBin',
      bin: { id: 'a' },
      set: { design: 'gone', slant: { angleDeg: 30, side: 'left', endSupport: true } },
    };
    const reason = reasonOf(run(layout, [op]));
    expect(reason).toContain('past the left edge of the drawer');
    expect(reason).not.toContain('Without endSupport');
  });

  it("sizes the end support from a linked bin's new height, as the placement check does", () => {
    registerLinkedSlantResolver((id) =>
      id === 'square' ? { width: 2, depth: 2, height: 3 } : undefined
    );
    try {
      const wide = createTestLayout({
        drawer: { ...layout.drawer, width: gridUnits(10) },
        layers: [{ id: layerId('layer1'), name: 'Layer 1', height: heightUnits(20) }],
        bins: [bin('a', 0, 0, { linkedDesignId: designId('square') }), bin('far', 3, 0)],
      });
      const tall: ChangeOp = {
        op: 'updateBin',
        bin: { id: 'a' },
        set: { height: 12, slant: { angleDeg: 45, side: 'right', endSupport: true } },
      };
      const reason = reasonOf(run(wide, [tall]));
      expect(reason).toContain('"far" stand on the cells of an end support');
      expect(isOk(run(wide, [{ ...tall, set: { ...tall.set, height: 3 } }]))).toBe(true);
    } finally {
      registerLinkedSlantResolver(null);
    }
  });

  describe('on a bin that stays upright', () => {
    beforeEach(() => {
      registerLinkedSlantResolver((id) =>
        id === 'mesh'
          ? { width: 2, depth: 2, height: 3, blocked: true, kind: 'importedMesh' }
          : id === 'square'
            ? { width: 2, depth: 2, height: 3 }
            : undefined
      );
    });
    afterEach(() => registerLinkedSlantResolver(null));
    const slant = { angleDeg: 30, side: 'right' } as const;

    it('refuses a slant that the design keeps off, as the inspector does', () => {
      const linked = createTestLayout({
        bins: [bin('a', 0, 0, { linkedDesignId: designId('mesh') }), bin('b', 2, 0)],
      });
      expect(reasonOf(run(linked, [lean(slant)]))).toBe(
        'The bin cannot lean: its design keeps every slant off.'
      );
    });

    it('refuses a slant on a bin that extends into the drawer margin, also in the same update', () => {
      const padded: Layout = {
        ...layout,
        baseplateParams: {
          magnetHoles: false,
          magnetDiameter: 6,
          magnetDepth: 2,
          paddingLeft: 0,
          paddingRight: 0,
          paddingFront: 6,
          paddingBack: 0,
        } as Layout['baseplateParams'],
      };
      const both: ChangeOp = {
        op: 'updateBin',
        bin: { id: 'a' },
        set: { design: 'square', extendToMargin: true, slant },
      };
      expect(reasonOf(run(padded, [both]))).toContain('it extends past the grid');
      const upright = run(padded, [{ ...both, set: { design: 'square', slant } }]);
      expect(binOf(upright)?.slant).toEqual(slant);
    });
  });

  it('takes a whole slant in whole degrees, and not at all in the plain ops', () => {
    const op = (slant: unknown) => ({ op: 'updateBin', bin: { id: 'a' }, set: { slant } });
    expect(changeOpSchema.safeParse(op({ angleDeg: 60, side: 'front' })).success).toBe(true);
    expect(changeOpSchema.safeParse(op(null)).success).toBe(true);
    for (const bad of [
      { angleDeg: 0, side: 'left' },
      { angleDeg: 61, side: 'left' },
      { angleDeg: 12.5, side: 'left' },
      { angleDeg: 30, side: 'up' },
      { angleDeg: 30 },
      { angleDeg: 30, side: 'left', extra: true },
    ]) {
      expect(changeOpSchema.safeParse(op(bad)).success).toBe(false);
    }
    expect(plainChangeOpSchema.safeParse(op({ angleDeg: 30, side: 'left' })).success).toBe(false);
  });
});

describe('the size lock of a bin', () => {
  const locked = createTestLayout({ bins: [bin('a', 0, 0, { locked: true }), bin('b', 2, 0)] });
  const update = (id: string, fields: Extract<ChangeOp, { op: 'updateBin' }>['set']): ChangeOp => ({
    op: 'updateBin',
    bin: { id },
    set: fields,
  });
  const run = (ops: ChangeOp[]) => simulateChangeSet(locked, set(ops));
  const reason = (ops: ChangeOp[]): string => {
    const result = run(ops);
    if (isOk(result)) throw new Error('expected a refusal');
    return result.error.reason;
  };
  const binA = (ops: ChangeOp[]): Bin | undefined => {
    const result = run(ops);
    if (isErr(result)) throw new Error(result.error.reason);
    return result.value.layout.bins.find((b) => b.id === 'a');
  };

  it('refuses a resize of a locked bin, and the call that the reason names works', () => {
    expect(reason([update('a', { height: 5 })])).toContain('locked: false');
    expect(binA([update('a', { height: 5, locked: false })])).toMatchObject({
      height: 5,
      locked: false,
    });
  });

  it('refuses a lock with a new size in one op, and the two ops that the reason names work', () => {
    expect(reason([update('a', { height: 5, locked: true })])).toContain('later updateBin');
    expect(reason([update('b', { height: 5, locked: true })])).toContain('later updateBin');
    expect(
      binA([update('a', { height: 5, locked: false }), update('a', { locked: true })])
    ).toMatchObject({ height: 5, locked: true });
  });

  it('moves and renames a locked bin', () => {
    expect(
      binA([
        update('a', { label: 'Tray', height: 3 }),
        { op: 'moveBin', bin: { id: 'a' }, layer: { id: 'layer1' }, x: 4, y: 0 },
      ])
    ).toMatchObject({ label: 'Tray', x: 4, locked: true });
  });

  it('gives the reason of the cells, not of the lock, for an unlocked bin with no room', () => {
    expect(reason([update('a', { width: 4, locked: false })])).not.toContain('locked');
  });
});

describe('a drawer shape', () => {
  type ShapeOp = Extract<ChangeOp, { op: 'setDrawerOutline' }>;
  const shape = (points: ShapeOp['points']): ShapeOp => ({ op: 'setDrawerOutline', points });
  const run = (on: Layout, ops: ChangeOp[]) =>
    simulateChangeSet(on, { ...set(ops), baseRev: layoutRevision(on) }, { drawerShapes: true });
  const done = (on: Layout, ops: ChangeOp[]) => {
    const result = run(on, ops);
    if (!isOk(result)) throw new Error(JSON.stringify(result.error));
    return result.value;
  };
  const refusal = (on: Layout, ops: ChangeOp[]): string => {
    const result = run(on, ops);
    if (!isErr(result)) throw new Error('expected a refusal');
    expect(result.error).toMatchObject({ opIndex: ops.length - 1, op: 'setDrawerOutline' });
    return result.error.reason;
  };

  // 95 + 272.5 + 465 + 272.5 + 95 along the back, with indents 170 deep.
  const twoIndents = [
    { x: 0, y: 0 },
    { x: 1200, y: 0 },
    { x: 1200, y: 320 },
    { x: 1105, y: 320 },
    { x: 1105, y: 150 },
    { x: 832.5, y: 150 },
    { x: 832.5, y: 320 },
    { x: 367.5, y: 320 },
    { x: 367.5, y: 150 },
    { x: 95, y: 150 },
    { x: 95, y: 320 },
    { x: 0, y: 320 },
  ];
  const lShape = [
    { x: 0, y: 0 },
    { x: 168, y: 0 },
    { x: 168, y: 84 },
    { x: 84, y: 84 },
    { x: 84, y: 168 },
    { x: 0, y: 168 },
  ];
  const small: Layout = {
    ...layout,
    drawer: { ...layout.drawer, width: gridUnits(4), depth: gridUnits(4) },
  };

  it('refuses the shape that the drawer has, also when the points start at another corner', () => {
    const base = createTestLayout();
    const on = done(
      { ...base, drawer: { ...base.drawer, width: gridUnits(4), depth: gridUnits(4) } },
      [shape(lShape)]
    ).layout;
    const turned = [...lShape.slice(1), lShape[0]];
    expect(refusal(on, [shape(turned)])).toContain('already');
  });

  it('refuses a grid under the shape with advice that works in one set', () => {
    const base = createTestLayout();
    const on = done(
      { ...base, drawer: { ...base.drawer, width: gridUnits(6), depth: gridUnits(6) } },
      [shape(lShape.map(({ x, y }) => ({ x: x * 1.5, y: y * 1.5 })))]
    ).layout;
    const smaller: ChangeOp = { op: 'setGridSize', width: 4, depth: 4 };
    const refused = run(on, [smaller]);
    expect(isErr(refused) && refused.error.reason).toContain('points null first');
    const { drawer } = done(on, [shape(null), smaller, shape(lShape)]).layout;
    expect(drawer).toMatchObject({ width: 4, depth: 4 });
    expect(drawer.outline?.vertices).toHaveLength(lShape.length);
  });

  it('draws a drawer with two indents at its real size, around the largest whole grid', () => {
    const { layout: after, events } = done(layout, [
      { op: 'setGridSize', width: 28, depth: 7 },
      shape(twoIndents),
    ]);
    expect(after.drawer).toMatchObject({
      width: 28,
      depth: 7,
      measuredMm: { width: 1200, depth: 320 },
      outline: { vertices: twoIndents, authoring: { kind: 'pen' } },
    });
    expect(events.map((e) => e.type)).toEqual([
      'drawer.updated',
      'drawer.updated',
      'drawer.outlineSet',
    ]);
    const replayed = produce(layout, (draft) => {
      applyChangeSetEvents(draft, events);
    });
    expect(replayed).toEqual(after);
  });

  it('sets the same shape from corners that go clockwise', () => {
    const { layout: after } = done(small, [shape([...lShape].reverse())]);
    const corners = new Set(after.drawer.outline?.vertices.map((v) => `${v.x},${v.y}`));
    expect(corners).toEqual(new Set(lShape.map((v) => `${v.x},${v.y}`)));
    expect(after.drawer.measuredMm).toBeUndefined();
  });

  it('sends the bins outside the shape to the stash', () => {
    const on: Layout = { ...small, bins: [bin('in', 0, 0), bin('out', 2, 2)] };
    const { layout: after } = done(on, [shape(lShape)]);
    expect(after.bins.map((b) => [b.id, b.layerId])).toEqual([
      ['in', 'layer1'],
      ['out', STAGING_ID],
    ]);
  });

  it('refuses a shape that stashes a bin that the set placed, and names the order', () => {
    const add: ChangeOp = {
      op: 'addBin',
      ref: 'corner',
      layer: { id: 'layer1' },
      x: 2,
      y: 2,
      width: 2,
      depth: 2,
      height: 3,
    };
    const empty: Layout = { ...small, bins: [] };
    const reason = refusal(empty, [add, shape(lShape)]);
    expect(reason).toContain('{ ref: "corner" }');
    expect(reason).toContain('Put setDrawerOutline before');
    const placed = run(empty, [shape(lShape), { ...add, x: 0 }]);
    expect(isOk(placed)).toBe(true);
  });

  it('makes a rectangle again from null, and refuses the shape that the drawer has', () => {
    const shaped = done(small, [shape(lShape)]).layout;
    expect(done(shaped, [shape(null)]).layout.drawer.outline).toBeUndefined();
    expect(refusal(small, [shape(null)])).toContain('rectangle already');
    expect(refusal(shaped, [shape(lShape)])).toContain('this shape already');
  });

  it('refuses lines that cross and a shape smaller than one cell', () => {
    const [a, b, c, d] = [
      { x: 0, y: 0 },
      { x: 168, y: 168 },
      { x: 168, y: 0 },
      { x: 0, y: 100 },
    ];
    expect(refusal(small, [shape([a, b, c, d])])).toContain('crosses itself');
    expect(refusal(small, [shape([a, { x: 20, y: 0 }, { x: 0, y: 20 }])])).toContain(
      'one grid cell'
    );
  });

  it('stays out of the plain ops, which links and accounts carry', () => {
    expect(changeOpSchema.safeParse(shape(lShape)).success).toBe(true);
    expect(plainChangeOpSchema.safeParse(shape(lShape)).success).toBe(false);
  });

  it('applies as one step that one Undo reverts', () => {
    resetAllStores();
    useHistoryStore.getState().clear();
    _resetUndoCaptureState();
    useLayoutStore.setState({ layout: small, activeLayoutId: 'layout-1' as LayoutId });
    const mutations = createCqrsMutations(commandBus);
    const changeSet = { ...set([shape(twoIndents)]), baseRev: layoutRevision(small) };
    expect(isOk(mutations.applyChangeSet(changeSet))).toBe(true);
    expect(useLayoutStore.getState().layout.drawer.outline).toBeDefined();
    useHistoryStore.getState().undo();
    expect(useLayoutStore.getState().layout.drawer).toEqual(small.drawer);
  });
});
