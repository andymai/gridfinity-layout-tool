import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { binId, categoryId, designId, gridUnits, heightUnits, layerId, mm } from '@/core/types';
import type { Bin, Layout } from '@/core/types';
import en from '@/i18n/locales/en';
import { createShapedTestLayout, createTestLayout } from '@/test/testUtils';
import { isOk } from '@/core/result';
import { layoutRevision, simulateChangeSet } from '@/core/cqrs/changeSet';
import type { ChangeOp } from '@/core/cqrs/changeSet';
import { STAGING_ID } from '@/core/constants';
import { registerLinkedSlantResolver } from '@/shared/utils/placedSlant';
import { changeGroups } from './changeGroups';

const english = (key: string, vars?: Record<string, unknown>): string =>
  (en[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(vars?.[name]));
const base = createTestLayout();
const bin = (id: string, x: number, label: string): Bin => ({
  id: binId(id),
  layerId: layerId('layer1'),
  x: gridUnits(x),
  y: gridUnits(0),
  width: gridUnits(1),
  depth: gridUnits(1),
  height: heightUnits(3),
  category: base.categories[0].id,
  label,
  notes: '',
});
const layout = createTestLayout({
  bins: [bin('a', 0, 'Pliers'), bin('b', 1, 'Glue'), bin('c', 2, '')],
});
const add = (label: string, width = 2, depth = 2) => ({
  op: 'addBin' as const,
  layer: { id: 'layer1' },
  x: 0,
  y: 0,
  width,
  depth,
  height: 6,
  label,
  category: { ref: 'spices' },
});

describe('changeGroups', () => {
  it('groups added bins by size, with their names, and names a new category with its color', () => {
    const after: Layout = {
      ...layout,
      categories: [
        ...layout.categories,
        { id: categoryId('cat-9'), name: 'Spices', color: '#2dd4bf' },
      ],
    };
    const groups = changeGroups(
      {
        summary: 'Spices',
        ops: [
          { op: 'addCategory', ref: 'spices', name: 'Spices' },
          add('Paprika'),
          add('Cumin'),
          add('Big jar', 3, 2),
          add(''),
        ],
      },
      layout,
      after,
      english,
      'en'
    );
    expect(groups).toEqual([
      {
        kind: 'add',
        count: 3,
        size: '2 × 2 × 6u',
        details: ['category “Spices”'],
        names: ['Paprika', 'Cumin'],
        contents: [],
      },
      {
        kind: 'add',
        count: 1,
        size: '3 × 2 × 6u',
        details: ['category “Spices”'],
        names: ['Big jar'],
        contents: [],
      },
      { kind: 'category', count: 1, categories: [{ name: 'Spices', color: '#2dd4bf' }] },
    ]);
  });

  it('keeps the category, the layer and the contents of each added bin, so Apply hides nothing', () => {
    const groups = changeGroups(
      {
        summary: 'Hardware',
        ops: [
          { op: 'addLayer', ref: 'top' },
          { ...add('M3 screws', 1, 1), category: { id: 'cat1' }, items: ['M3 x 8', 'M3 x 12'] },
          { ...add('M4 screws', 1, 1), category: { id: 'cat1' } },
          { ...add('Washers', 1, 1), layer: { ref: 'top' }, category: { id: 'cat1' } },
        ],
      },
      layout,
      null,
      english,
      'en'
    );
    expect(groups).toEqual([
      {
        kind: 'add',
        count: 2,
        size: '1 × 1 × 6u',
        details: ['category “General”', 'layer 1'],
        names: ['M4 screws'],
        contents: [{ name: 'M3 screws', holds: 'holds M3 x 8 and M3 x 12' }],
      },
      {
        kind: 'add',
        count: 1,
        size: '1 × 1 × 6u',
        details: ['category “General”', 'layer 2'],
        names: ['Washers'],
        contents: [],
      },
      { kind: 'layer', count: 1 },
    ]);
  });

  it('says an equal name one time with its count, and names a bin on one line only', () => {
    const pens = { ...add('Pens', 1, 4), category: { id: 'cat1' }, items: ['Pens'] };
    const groups = changeGroups(
      {
        summary: 'Pens',
        ops: [
          pens,
          pens,
          pens,
          { ...add('Clips', 1, 4), category: { id: 'cat1' } },
          { ...add('Clips', 1, 4), category: { id: 'cat1' } },
          { ...add('Pins', 1, 4), category: { id: 'cat1' } },
          { op: 'stashBin', bin: { id: 'a' } },
          { op: 'deleteBin', bin: { id: 'b' } },
        ],
      },
      createTestLayout({ bins: [bin('a', 0, 'Glue'), bin('b', 1, 'Glue'), bin('c', 2, 'Glue')] }),
      null,
      english,
      'en'
    );
    expect(groups[0]).toEqual({
      kind: 'add',
      count: 6,
      size: '1 × 4 × 6u',
      details: ['category “General”'],
      names: ['Clips × 2', 'Pins'],
      contents: [{ name: 'Pens × 3', holds: 'holds Pens' }],
    });
    const moved = changeGroups(
      {
        summary: 'Stash',
        ops: [
          { op: 'stashBin', bin: { id: 'a' } },
          { op: 'stashBin', bin: { id: 'b' } },
        ],
      },
      createTestLayout({ bins: [bin('a', 0, 'Glue'), bin('b', 1, 'Glue')] }),
      null,
      english,
      'en'
    );
    expect(moved).toEqual([{ kind: 'stash', count: 2, names: ['Glue × 2'] }]);
  });

  it('shows the net change of a size lock', () => {
    const lockedLayout: Layout = {
      ...layout,
      bins: layout.bins.map((bin) => (bin.id === 'b' ? { ...bin, locked: true } : bin)),
    };
    const update = (fields: { height?: number; locked?: boolean }) =>
      ({ op: 'updateBin', bin: { id: 'b' }, set: fields }) as const;
    const values = (ops: ReturnType<typeof update>[], locked: boolean): string | undefined => {
      const after: Layout = {
        ...lockedLayout,
        bins: lockedLayout.bins.map((bin) => (bin.id === 'b' ? { ...bin, locked } : bin)),
      };
      const groups = changeGroups({ summary: 'Lock', ops }, lockedLayout, after, english, 'en');
      const group = groups.find(({ kind }) => kind === 'update');
      return group?.kind === 'update' ? group.items[0].values : undefined;
    };
    const unlocked = update({ height: 4, locked: false });
    expect(values([unlocked], false)).toBe('height 4u, Lock size: Off');
    expect(values([unlocked, update({ locked: true })], true)).toBe('height 4u');
    expect(values([update({ locked: true })], true)).toBe('Lock size: On');
  });

  it('counts each bin once, by where it ends, however many ops name it', () => {
    const groups = changeGroups(
      {
        summary: 'Shuffle',
        ops: [
          { op: 'moveBin', bin: { id: 'a' }, layer: { id: 'layer1' }, x: 4, y: 0 },
          { op: 'moveBin', bin: { id: 'a' }, layer: { id: 'layer1' }, x: 5, y: 0 },
          { op: 'updateBin', bin: { id: 'b' }, set: { height: 4 } },
          { op: 'updateBin', bin: { id: 'b' }, set: { label: 'Glue sticks' } },
          { op: 'updateBin', bin: { id: 'c' }, set: { height: 5 } },
          { op: 'stashBin', bin: { id: 'c' } },
          { op: 'deleteBin', bin: { id: 'c' } },
        ],
      },
      layout,
      null,
      english,
      'en'
    );
    expect(groups).toEqual([
      { kind: 'move', count: 1, details: [], names: ['Pliers'] },
      {
        kind: 'update',
        count: 1,
        items: [{ name: 'Glue', values: 'height 4u, name “Glue sticks”' }],
      },
      { kind: 'delete', count: 1, names: [] },
    ]);
  });

  it('keeps a bin added to the stash apart, and says where each move goes', () => {
    const groups = changeGroups(
      {
        summary: 'Sort',
        ops: [
          add('Paprika'),
          { ...add('Spare jar'), layer: { id: '__staging__' } },
          { op: 'addLayer', ref: 'top' },
          { op: 'moveBin', bin: { id: 'a' }, layer: { ref: 'top' }, x: 0, y: 0 },
          { op: 'moveBin', bin: { id: 'b' }, layer: { id: 'layer1' }, x: 3, y: 0 },
        ],
      },
      layout,
      null,
      english,
      'en'
    );
    expect(groups.filter((group) => group.kind === 'add').map((group) => group.details)).toEqual([
      ['category “spices”', 'layer 1'],
      ['in the stash', 'category “spices”'],
    ]);
    expect(groups.filter((group) => group.kind === 'move')).toEqual([
      { kind: 'move', count: 1, details: ['layer 2'], names: ['Pliers'] },
      { kind: 'move', count: 1, details: ['layer 1'], names: ['Glue'] },
    ]);
  });

  it('groups moves, updates, the stash and deletes, with names and values but no places', () => {
    const groups = changeGroups(
      {
        summary: 'Tidy up',
        ops: [
          { op: 'addLayer', ref: 'top' },
          { op: 'moveBin', bin: { id: 'a' }, layer: { ref: 'top' }, x: 4, y: 2 },
          { op: 'updateBin', bin: { id: 'b' }, set: { height: 4, label: 'Glue sticks' } },
          { op: 'stashBin', bin: { id: 'c' } },
          { op: 'moveBin', bin: { id: 'b' }, layer: { id: '__staging__' }, x: 0, y: 0 },
          { op: 'deleteBin', bin: { id: 'a' } },
        ],
      },
      layout,
      null,
      english,
      'en'
    );
    // The pliers move and then go: they count once, as deleted.
    expect(groups).toEqual([
      { kind: 'layer', count: 1 },
      {
        kind: 'update',
        count: 1,
        items: [{ name: 'Glue', values: 'height 4u, name “Glue sticks”' }],
      },
      { kind: 'stash', count: 2, names: ['Glue sticks'] },
      { kind: 'delete', count: 1, names: ['Pliers'] },
    ]);
  });

  describe('changed bins with equal lines', () => {
    const resized = (bins: readonly { label: string; width: number; depth: number }[]) =>
      changeGroups(
        {
          summary: 'Resize',
          ops: bins.map(({ width, depth }, i) => ({
            op: 'updateBin',
            bin: { id: `r${i}` },
            set: { width, depth },
          })),
        },
        createTestLayout({ bins: bins.map(({ label }, i) => bin(`r${i}`, i, label)) }),
        null,
        english,
        'en'
      );

    it('shows one line with a count for each name and values, and the heading counts bins', () => {
      const screws = Array.from({ length: 10 }, () => ({ label: 'Screws', width: 1, depth: 1 }));
      const large = Array.from({ length: 5 }, () => ({
        label: 'Large screws',
        width: 1,
        depth: 2,
      }));
      expect(resized([...screws, ...large])).toEqual([
        {
          kind: 'update',
          count: 15,
          items: [
            { name: 'Screws × 10', values: 'size 1 × 1' },
            { name: 'Large screws × 5', values: 'size 1 × 2' },
          ],
        },
      ]);
    });

    it('keeps different values apart, in the order of the first bin of each line', () => {
      expect(
        resized([
          { label: 'Screws', width: 2, depth: 1 },
          { label: 'Glue', width: 1, depth: 2 },
          { label: 'Screws', width: 1, depth: 2 },
          { label: '', width: 1, depth: 2 },
          { label: 'Glue', width: 1, depth: 2 },
          { label: 'Screws', width: 2, depth: 1 },
          { label: '', width: 1, depth: 2 },
        ])
      ).toEqual([
        {
          kind: 'update',
          count: 7,
          items: [
            { name: 'Screws × 2', values: 'size 2 × 1' },
            { name: 'Glue × 2', values: 'size 1 × 2' },
            { name: 'Screws', values: 'size 1 × 2' },
            { name: 'a bin × 2', values: 'size 1 × 2' },
          ],
        },
      ]);
    });
  });

  describe('with a drawer margin', () => {
    const padded: Layout = {
      ...layout,
      baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, paddingFront: mm(6) },
      bins: layout.bins.map((b) => (b.id === 'a' ? { ...b, linkedDesignId: designId('d1') } : b)),
    };
    beforeEach(() => {
      registerLinkedSlantResolver((id) =>
        id === 'd1' ? { width: 2, depth: 2, height: 3 } : undefined
      );
    });
    afterEach(() => registerLinkedSlantResolver(null));
    const cardOf = (ops: ChangeOp[], on = padded) => {
      const simulated = simulateChangeSet(on, {
        v: 1,
        layoutId: 'layout-1',
        baseRev: layoutRevision(on),
        summary: 'Taper',
        ops,
      });
      if (!isOk(simulated)) throw new Error(simulated.error.reason);
      const { layout: after, refs } = simulated.value;
      return changeGroups({ summary: 'Taper', ops }, on, after, english, 'en', {}, refs);
    };
    const valuesOf = (ops: ChangeOp[], on = padded) =>
      cardOf(ops, on).flatMap((group) => (group.kind === 'update' ? group.items : []));

    it("says Off where null clears a slant and the margin holds the bin upright, else the design's slant", () => {
      registerLinkedSlantResolver((id) =>
        id === 'd1'
          ? { width: 2, depth: 2, height: 3, config: { angleDeg: 20, side: 'left' } }
          : undefined
      );
      const [held] = valuesOf([
        { op: 'updateBin', bin: { id: 'a' }, set: { extendToMargin: true, slant: null } },
      ]);
      expect(held?.values).toContain('Slant: Off');
      expect(held?.values).not.toContain('Angle');
      const [leaning] = valuesOf([{ op: 'updateBin', bin: { id: 'a' }, set: { slant: null } }]);
      expect(leaning?.values).toContain('Slant: On, Angle: 20°');
    });

    it('names the margin settings that Apply writes, the defaults of a new taper too', () => {
      expect(
        valuesOf([
          {
            op: 'updateBin',
            bin: { id: 'a' },
            set: { extendToMargin: true, marginTaper: { enabled: true, flare: 2 } },
          },
        ])
      ).toEqual([
        {
          name: 'Pliers',
          values:
            'Extend into drawer margin: On, Taper walls: On, Profile: Chamfer, Taper height: 7 mm, Flare: 2 mm',
        },
      ]);
    });

    it('names only the value that Apply leaves, after two updates of one bin', () => {
      const [item] = valuesOf([
        {
          op: 'updateBin',
          bin: { id: 'a' },
          set: { extendToMargin: true, marginTaper: { enabled: true, flare: 2 } },
        },
        { op: 'updateBin', bin: { id: 'a' }, set: { marginTaper: { flare: 4 } } },
      ]);
      expect(item.values).toContain('Flare: 4 mm');
      expect(item.values).not.toContain('Flare: 2 mm');
    });

    it('shows no row for a margin update that changes nothing', () => {
      const on: Layout = {
        ...padded,
        bins: padded.bins.map((b) => (b.id === 'a' ? { ...b, extendToMargin: true } : b)),
      };
      expect(
        valuesOf([{ op: 'updateBin', bin: { id: 'a' }, set: { extendToMargin: true } }], on)
      ).toEqual([]);
    });

    it('names the saved taper that a margin turned on starts to print', () => {
      const stored: Layout = {
        ...padded,
        bins: padded.bins.map((b) =>
          b.id === 'a'
            ? { ...b, marginTaper: { profile: 'chamfer', bandHeight: 7, enabled: true, flare: 2 } }
            : b
        ),
      };
      const [item] = valuesOf(
        [{ op: 'updateBin', bin: { id: 'a' }, set: { extendToMargin: true } }],
        stored
      );
      expect(item.values).toBe(
        'Extend into drawer margin: On, Taper walls: On, Profile: Chamfer, Taper height: 7 mm, Flare: 2 mm'
      );
    });

    it('names only the margin when the saved taper stays off', () => {
      const stored: Layout = {
        ...padded,
        bins: padded.bins.map((b) =>
          b.id === 'a'
            ? { ...b, marginTaper: { profile: 'chamfer', bandHeight: 7, enabled: false, flare: 2 } }
            : b
        ),
      };
      const [item] = valuesOf(
        [{ op: 'updateBin', bin: { id: 'a' }, set: { extendToMargin: true } }],
        stored
      );
      expect(item.values).toBe('Extend into drawer margin: On');
    });

    it('names the saved values of a taper that an edit turns on', () => {
      const off: Layout = {
        ...padded,
        bins: padded.bins.map((b) =>
          b.id === 'a'
            ? {
                ...b,
                extendToMargin: true,
                marginTaper: { profile: 'chamfer', bandHeight: 7, enabled: false, flare: 2 },
              }
            : b
        ),
      };
      const [item] = valuesOf(
        [{ op: 'updateBin', bin: { id: 'a' }, set: { marginTaper: { enabled: true } } }],
        off
      );
      expect(item.values).toBe(
        'Taper walls: On, Profile: Chamfer, Taper height: 7 mm, Flare: 2 mm'
      );
    });

    it('names a saved field of a taper that is off', () => {
      const off: Layout = {
        ...padded,
        bins: padded.bins.map((b) =>
          b.id === 'a'
            ? {
                ...b,
                extendToMargin: true,
                marginTaper: { profile: 'chamfer', bandHeight: 7, enabled: false, flare: 2 },
              }
            : b
        ),
      };
      const [item] = valuesOf(
        [{ op: 'updateBin', bin: { id: 'a' }, set: { marginTaper: { flare: 4 } } }],
        off
      );
      expect(item.values).toBe('Flare: 4 mm');
    });

    it('names the margin settings of a bin that the same set adds', () => {
      const [item] = valuesOf([
        { ...add('Drill bits'), ref: 'drills', x: 4, height: 3, category: undefined },
        {
          op: 'updateBin',
          bin: { ref: 'drills' },
          set: { design: 'd1', extendToMargin: true, marginTaper: { enabled: true } },
        },
      ]);
      expect(item.values).toContain('Extend into drawer margin: On');
      expect(item.values).toContain('Profile: Chamfer');
    });
  });

  it('puts a grid resize first, and names the bins that it sends to the stash', () => {
    const ops: ChangeOp[] = [
      { op: 'deleteBin', bin: { id: 'c' } },
      { op: 'setGridSize', width: 1, depth: 8 },
    ];
    const simulated = simulateChangeSet(layout, {
      v: 1,
      layoutId: 'layout-1',
      baseRev: layoutRevision(layout),
      summary: 'Smaller drawer',
      ops,
    });
    expect(isOk(simulated)).toBe(true);
    if (!isOk(simulated)) return;
    const groups = changeGroups(
      { summary: 'Smaller drawer', ops },
      layout,
      simulated.value.layout,
      english,
      'en'
    );
    // Glue no longer fits and goes to the stash with no op of its own. The deleted bin counts once.
    expect(groups).toEqual([
      { kind: 'grid', from: { width: 10, depth: 8 }, to: { width: 1, depth: 8 } },
      { kind: 'stash', count: 1, names: ['Glue'] },
      { kind: 'delete', count: 1, names: [] },
    ]);
  });

  it('names a bin that an earlier op renamed in the stash, by its new name', () => {
    const ops: ChangeOp[] = [
      { op: 'updateBin', bin: { id: 'b' }, set: { label: 'Tape' } },
      { op: 'setGridSize', width: 1, depth: 8 },
    ];
    const simulated = simulateChangeSet(layout, {
      v: 1,
      layoutId: 'layout-1',
      baseRev: layoutRevision(layout),
      summary: 'Smaller drawer',
      ops,
    });
    expect(isOk(simulated)).toBe(true);
    if (!isOk(simulated)) return;
    const groups = changeGroups(
      { summary: 'Smaller drawer', ops },
      layout,
      simulated.value.layout,
      english,
      'en'
    );
    expect(groups.filter((group) => group.kind === 'stash')).toEqual([
      { kind: 'stash', count: 2, names: ['Tape'] },
    ]);
  });

  it('shows the drawer size that a set leaves behind when it takes its own shape off again', () => {
    const plain = createTestLayout({ bins: [] });
    const points = [
      { x: 0, y: 0 },
      { x: 1200, y: 0 },
      { x: 1200, y: 900 },
      { x: 0, y: 700 },
    ];
    const ops: ChangeOp[] = [
      { op: 'setDrawerOutline', points },
      { op: 'setDrawerOutline', points: null },
    ];
    const simulated = simulateChangeSet(plain, {
      v: 1,
      layoutId: 'layout-1',
      baseRev: layoutRevision(plain),
      summary: 'Shape',
      ops,
    });
    if (!isOk(simulated)) throw new Error(JSON.stringify(simulated.error));
    const after = simulated.value.layout;
    expect(after.drawer.measuredMm).toMatchObject({ width: 1200, depth: 900 });
    expect(changeGroups({ summary: 'Shape', ops }, plain, after, english, 'en')).toEqual([
      expect.objectContaining({ kind: 'shape', measured: { width: 1200, depth: 900 } }),
    ]);
  });

  describe('a grid shift', () => {
    const shaped = createShapedTestLayout({
      bins: [bin('a', 0, 'Pliers'), { ...bin('b', 5, 'Glue'), x: gridUnits(5) }],
    });
    const groupsOf = (ops: ChangeOp[]) => {
      const simulated = simulateChangeSet(shaped, {
        v: 1,
        layoutId: 'layout-1',
        baseRev: layoutRevision(shaped),
        summary: 'Shift',
        ops,
      });
      if (!isOk(simulated)) throw new Error(JSON.stringify(simulated.error));
      return changeGroups({ summary: 'Shift', ops }, shaped, simulated.value.layout, english, 'en');
    };

    it('shows the X and Y shift after the set, and the bins that it sends to the stash', () => {
      expect(groupsOf([{ op: 'setGridShift', x: 5 }])).toEqual([
        { kind: 'grid', shift: { x: 5, y: 0 } },
        { kind: 'stash', count: 1, names: ['Glue'] },
      ]);
    });

    it('takes the last shift of each axis, and shows a resize and a shift in one group', () => {
      expect(
        groupsOf([
          { op: 'setGridShift', x: -3 },
          { op: 'setGridShift', y: 2 },
        ])[0]
      ).toEqual({ kind: 'grid', shift: { x: -3, y: 2 } });
      expect(
        groupsOf([
          { op: 'setGridSize', width: 7, depth: 4 },
          { op: 'setGridShift', y: 2 },
        ])[0]
      ).toEqual({
        kind: 'grid',
        from: { width: 6, depth: 4 },
        to: { width: 7, depth: 4 },
        shift: { x: 0, y: 2 },
      });
    });
  });

  describe('a half-unit edge', () => {
    const half: Layout = {
      ...layout,
      drawer: { ...layout.drawer, width: gridUnits(6.5), depth: gridUnits(4.5) },
    };
    const groupsOf = (ops: ChangeOp[]) =>
      changeGroups({ summary: 'Half edge', ops }, half, null, english, 'en');

    it('shows the sides that move, after the set', () => {
      expect(groupsOf([{ op: 'setHalfUnitEdge', column: 'left' }])).toEqual([
        { kind: 'grid', halfUnits: { column: 'left' } },
      ]);
      expect(
        groupsOf([
          { op: 'setHalfUnitEdge', column: 'left', row: 'front' },
          { op: 'setHalfUnitEdge', column: 'right' },
        ])
      ).toEqual([{ kind: 'grid', halfUnits: { row: 'front' } }]);
    });

    it('shows no half unit on an axis that a later resize makes whole', () => {
      const ops: ChangeOp[] = [
        { op: 'setHalfUnitEdge', column: 'left', row: 'front' },
        { op: 'setGridSize', width: 6, depth: 4.5 },
      ];
      const resized = {
        kind: 'grid',
        from: { width: 6.5, depth: 4.5 },
        to: { width: 6, depth: 4.5 },
      };
      expect(groupsOf(ops)).toEqual([{ ...resized, halfUnits: { row: 'front' } }]);
      const simulated = simulateChangeSet(half, {
        v: 1,
        layoutId: 'layout-1',
        baseRev: layoutRevision(half),
        summary: 'Half edge',
        ops,
      });
      if (!isOk(simulated)) throw new Error(simulated.error.reason);
      expect(
        changeGroups({ summary: 'Half edge', ops }, half, simulated.value.layout, english, 'en')
      ).toEqual([{ ...resized, halfUnits: { row: 'front' } }]);
    });

    it('shows nothing for a side that stays where it is', () => {
      expect(groupsOf([{ op: 'setHalfUnitEdge', column: 'right', row: 'back' }])).toEqual([]);
    });

    it('names a bin that a move sends to the stash, when a later move puts the column back', () => {
      const U = 42;
      const notched = createTestLayout({
        drawer: {
          ...layout.drawer,
          width: gridUnits(6.5),
          depth: gridUnits(4),
          fractionalEdgeX: 'start',
          outline: {
            vertices: [
              { x: 0, y: 0 },
              { x: 7 * U, y: 0 },
              { x: 7 * U, y: 2 * U },
              { x: 4 * U, y: 2 * U },
              { x: 4 * U, y: 4 * U },
              { x: 0, y: 4 * U },
            ],
          },
        },
        bins: [{ ...bin('n', 3, 'Notch'), y: gridUnits(2) }],
      });
      const ops: ChangeOp[] = [
        { op: 'setHalfUnitEdge', column: 'right' },
        { op: 'setHalfUnitEdge', column: 'left' },
      ];
      const simulated = simulateChangeSet(notched, {
        v: 1,
        layoutId: 'layout-1',
        baseRev: layoutRevision(notched),
        summary: 'There and back',
        ops,
      });
      if (!isOk(simulated)) throw new Error(JSON.stringify(simulated.error));
      expect(simulated.value.layout.bins[0]?.layerId).toBe(STAGING_ID);
      expect(
        changeGroups(
          { summary: 'There and back', ops },
          notched,
          simulated.value.layout,
          english,
          'en'
        )
      ).toEqual([{ kind: 'stash', count: 1, names: ['Notch'] }]);
    });
  });

  describe('print bed', () => {
    const groupsOf = (on: Layout, ops: ChangeOp[]) =>
      changeGroups({ summary: 'Print bed', ops }, on, null, english, 'en');

    it('shows the bed after the set, square when it gives no depth', () => {
      expect(groupsOf(layout, [{ op: 'setPrintBed', width: 180 }])).toEqual([
        { kind: 'printBed', width: 180, depth: 180 },
      ]);
      expect(
        groupsOf(layout, [
          { op: 'setPrintBed', width: 180 },
          { op: 'setPrintBed', width: 300, depth: 250 },
        ])
      ).toEqual([{ kind: 'printBed', width: 300, depth: 250 }]);
    });

    it('shows no row for a set that leaves the bed as it is', () => {
      const bed = layout.printBedSize;
      expect(groupsOf(layout, [{ op: 'setPrintBed', width: bed }])).toEqual([]);
      expect(groupsOf(layout, [{ op: 'setPrintBed', width: bed, depth: bed }])).toEqual([]);
    });
  });

  describe('Low-profile base', () => {
    const groupsOf = (on: Layout, ops: ChangeOp[]) =>
      changeGroups({ summary: 'Low profile', ops }, on, null, english, 'en');

    it('shows the value after the set, by its last op', () => {
      expect(groupsOf(layout, [{ op: 'setLowProfileBase', enabled: true }])).toEqual([
        { kind: 'lowProfile', enabled: true },
      ]);
      expect(
        groupsOf({ ...layout, lowProfileBase: true }, [{ op: 'setLowProfileBase', enabled: false }])
      ).toEqual([{ kind: 'lowProfile', enabled: false }]);
      expect(
        groupsOf(layout, [
          { op: 'setLowProfileBase', enabled: false },
          { op: 'setLowProfileBase', enabled: true },
        ])
      ).toEqual([{ kind: 'lowProfile', enabled: true }]);
    });

    it('shows no row for a set that leaves it as it is', () => {
      expect(groupsOf(layout, [{ op: 'setLowProfileBase', enabled: false }])).toEqual([]);
      expect(
        groupsOf({ ...layout, lowProfileBase: true }, [{ op: 'setLowProfileBase', enabled: true }])
      ).toEqual([]);
    });
  });
});
