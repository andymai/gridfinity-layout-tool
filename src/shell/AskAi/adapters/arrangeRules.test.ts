import { beforeEach, describe, expect, it } from 'vitest';
import { CUTOUT_CHANGE_LIMITS } from '@/agent/contract';
import type { ArrangeOp } from '@/agent/contract';
import { prepareCutoutChanges } from '@/agent/reader/cutoutChanges';
import { prepareDesignChanges } from '@/agent/changes/designChanges';
import { useSettingsStore } from '@/core/store/settings';
import { useDesignerStore } from '@/features/bin-designer';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { DESIGNER_CONSTRAINTS } from '@/features/bin-designer/constants/gridfinity';
import { autoArrangeCutouts } from '@/features/bin-designer/components/panel/CutoutsSection/autoArrange';
import { flipSelectionVertical } from '@/features/bin-designer/components/panel/CutoutsSection/geometryFlips';
import { createDefaultCutout } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutHelpers';
import { alignSelection } from '@/features/bin-designer/components/panel/CutoutsSection/geometryAlign';
import {
  centerInBin,
  distributeHorizontally,
} from '@/features/bin-designer/components/panel/CutoutsSection/geometryAlignment';
import {
  MIN_FLOOR_MM,
  MIN_MATERIAL_MM,
} from '@/features/bin-designer/components/panel/CutoutsSection/pocketChecks';
import type { Cutout } from '@/features/bin-designer/types';
import { getRotatedBounds } from '@/features/bin-designer/components/panel/CutoutsSection/geometryCore';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { resetAllStores } from '@/test/testUtils';
import { cutoutRules } from './cutoutRules';
import { DESIGN_RULES } from './designerChanges';

type Settings = Record<string, unknown>;

const pocket = (id: string, x: number, y: number, extra: Partial<Cutout> = {}): Cutout => ({
  ...createDefaultCutout(id, 'rectangle', x, y, 10, 8),
  ...extra,
});
const params = (): Settings => useDesignerStore.getState().params as unknown as Settings;
const cutouts = (design: Settings): Cutout[] => design.cutouts as Cutout[];

beforeEach(() => {
  resetAllStores();
  useDesignerStore.getState().setParams({
    ...DEFAULT_BIN_PARAMS,
    // A custom footprint from an earlier test stays unless a write clears it.
    cellMask: undefined,
    width: 3,
    depth: 2,
    style: 'solid',
    base: { ...DEFAULT_BIN_PARAMS.base, solid: true },
    cutouts: [
      pocket('a', 5, 5),
      pocket('b', 40, 30, { rotation: 90 }),
      // A pair in one group, which an op moves as one body.
      pocket('g1', 70, 10, { groupId: 'g' }),
      pocket('g2', 85, 10, { groupId: 'g' }),
      pocket('locked', 100, 40, { locked: true }),
    ],
  } as never);
});

describe('arrangeRules', () => {
  // Each op against the header's own call, written with updateCutoutsBatch as the header does.
  const { innerW, innerD } = (() => {
    resetAllStores();
    return cutoutInterior({ ...DEFAULT_BIN_PARAMS, width: 3, depth: 2 });
  })();
  const targets = (ids: readonly string[]): Cutout[] => {
    const all = useDesignerStore.getState().params.cutouts;
    return all.filter((c) => ids.includes(c.id) || (c.groupId === 'g' && ids.includes('g1')));
  };
  it.each<[string, ArrangeOp, () => ReadonlyMap<string, Partial<Cutout>>]>([
    [
      'Auto-arrange',
      { kind: 'arrange', ids: ['a', 'b', 'g1'], gap: 3, turn: true },
      () =>
        new Map(
          Object.entries(
            autoArrangeCutouts(targets(['a', 'b', 'g1']), {
              binWidth: innerW,
              binDepth: innerD,
              gap: 3,
              staggered: false,
              turn: true,
              keepOut: [],
            })
          )
        ),
    ],
    [
      'Align left',
      { kind: 'align', ids: ['a', 'b', 'g1'], mode: 'left' },
      () => alignSelection(targets(['a', 'b', 'g1']), 'left'),
    ],
    [
      'Distribute horizontally',
      { kind: 'distribute', ids: ['a', 'b', 'g1'], axis: 'horizontal' },
      () => new Map(Object.entries(distributeHorizontally(targets(['a', 'b', 'g1']), innerW))),
    ],
    [
      'Center in bin',
      { kind: 'center', ids: ['a', 'g1'], axis: 'both' },
      () => new Map(Object.entries(centerInBin(targets(['a', 'g1']), innerW, innerD, 'both'))),
    ],
    [
      'Flip vertical',
      { kind: 'flip', ids: ['b', 'g1'], axis: 'vertical' },
      () => new Map(flipSelectionVertical(targets(['b', 'g1']))),
    ],
  ])('%s moves the pockets as the editor does, groups whole', (_, op, editor) => {
    const viaRules = cutoutRules(DESIGN_RULES).arrange(params(), op);
    useDesignerStore.getState().updateCutoutsBatch(editor());
    expect(cutouts(viaRules)).toEqual(cutouts(params()));
    // The group moved as one body: its two shapes keep their offset.
    const [g1, g2] = ['g1', 'g2'].map((id) => cutouts(viaRules).find((c) => c.id === id));
    expect((g2?.x ?? 0) - (g1?.x ?? 0)).toBe(15);
  });

  it('finds pockets past the floor, with the size of Grow bin to fit, and the checks of a thin wall', () => {
    const rules = cutoutRules(DESIGN_RULES);
    const moved = rules.update(params(), 'a', { x: innerW - 4 });
    expect(rules.offFloor(moved)).toEqual({
      ids: ['a'],
      room: { width: 4, depth: 2 },
      grows: true,
      fits: false,
      movable: ['a'],
    });
    expect(rules.offFloor(params())).toEqual({
      ids: [],
      room: null,
      grows: true,
      fits: false,
      movable: [],
    });
    // The pocket's own box decides, and not the span of each pocket of the floor together.
    const apart = rules.update(rules.update(params(), 'a', { x: innerW - 4 }), 'b', { x: 0 });
    expect(rules.offFloor(apart)).toMatchObject({ ids: ['a'], movable: ['a'] });
    // A pocket wider than the floor, and a row of copies longer than it, fit at no place.
    const wide = rules.update(params(), 'a', { width: innerW + 1 });
    expect(rules.offFloor(wide).movable).toEqual([]);
    const row = {
      mode: 'grid' as const,
      cols: 5,
      rows: 1,
      pitchX: 30,
      pitchY: 0,
      count: 1,
      radius: 0,
      startAngle: 0,
      rotateToCenter: false,
    };
    const repeated = rules.update(params(), 'a', { x: 60, array: row });
    expect(rules.offFloor(repeated)).toMatchObject({ ids: ['a'], movable: [] });

    // Half a millimetre from the locked pocket at x 100.
    const close = rules.update(params(), 'a', { x: 89.5, y: 40 });
    expect(rules.issues(params())).toEqual([]);
    expect(rules.issues(close)).toContainEqual(
      expect.objectContaining({ kind: 'thin', ids: expect.arrayContaining(['a', 'locked']) })
    );
    expect(CUTOUT_CHANGE_LIMITS.WALL_MIN_MM).toBe(MIN_MATERIAL_MM);
    expect(CUTOUT_CHANGE_LIMITS.FLOOR_MIN_MM).toBe(MIN_FLOOR_MM);
    expect(CUTOUT_CHANGE_LIMITS.BIN_UNITS).toEqual({
      min: DESIGNER_CONSTRAINTS.MIN_DIMENSION,
      max: DESIGNER_CONSTRAINTS.MAX_DIMENSION,
    });
  });

  it('refuses an op that puts a pocket on another one, which the checks leave alone as drawn', () => {
    const rules = cutoutRules(DESIGN_RULES);
    const input = {
      summary: 'Line them up',
      set: [{ path: 'align.1', value: { ids: ['a', 'b'], mode: 'left' } }],
    };
    useDesignerStore.getState().setParams({ cutouts: [pocket('a', 5, 5), pocket('b', 40, 5)] });
    expect(prepareCutoutChanges(params(), input, rules)).toMatchObject({
      kind: 'refused',
      data: { path: 'align.1', reason: expect.stringContaining('run into each other') },
    });
    // A finger cut drawn over its pocket overlaps on purpose, and an op that leaves it is fine.
    useDesignerStore.getState().setParams({
      cutouts: [pocket('a', 5, 5), pocket('f', 8, 8, { width: 4, depth: 4 }), pocket('b', 40, 30)],
    });
    expect(
      prepareCutoutChanges(
        params(),
        { summary: 'Center', set: [{ path: 'center.1', value: { ids: ['b'], axis: 'x' } }] },
        rules
      )
    ).toMatchObject({ kind: 'preview' });
  });

  it('packs at a gap under 1.2 mm down to two lines of the nozzle, and gives the card the thinnest plastic', () => {
    const rules = cutoutRules(DESIGN_RULES);
    useDesignerStore.getState().setParams({
      cutouts: [pocket('a', 5, 5), pocket('b', 40, 5), pocket('c', 70, 20)],
    });
    const nozzle = (nozzleSizeMm: number) => {
      const { printSettings } = useSettingsStore.getState().settings;
      useSettingsStore
        .getState()
        .updateSetting('printSettings', { ...printSettings, nozzleSizeMm });
    };
    const arrange = (value: Record<string, unknown>) =>
      prepareCutoutChanges(
        params(),
        {
          summary: 'Pack',
          set: [{ path: 'arrange.1', value: { ids: ['a', 'b', 'c'], ...value } }],
        },
        rules
      );
    nozzle(0.4);
    const packed = arrange({ gap: 1 });
    if (packed.kind !== 'preview') throw new Error(JSON.stringify(packed));
    expect(packed.thinMm).toBeCloseTo(1, 6);
    expect(rules.issues(packed.params)).toContainEqual(
      expect.objectContaining({ kind: 'thin', mm: expect.closeTo(1, 6) })
    );
    expect(arrange({ gap: 0.8 })).toMatchObject({
      kind: 'preview',
      thinMm: expect.closeTo(0.8, 6),
    });
    const wide = arrange({});
    expect(wide).toMatchObject({ kind: 'preview' });
    expect(wide).not.toHaveProperty('thinMm');
    expect(arrange({ gap: 0.5 })).toMatchObject({
      kind: 'refused',
      data: {
        path: 'arrange.1',
        reason: expect.stringContaining('Plastic can go down to 0.8 mm, two lines of the nozzle'),
      },
    });
    // Wider pockets after the packing leave 0.9 mm, which the reader did not ask for.
    const widened = prepareCutoutChanges(
      params(),
      {
        summary: 'Pack, then widen',
        set: [
          { path: 'arrange.1', value: { ids: ['a', 'b', 'c'], gap: 1.1 } },
          ...['a', 'b', 'c'].map((id) => ({ path: `${id}.width`, value: 10.2 })),
        ],
      },
      rules
    );
    expect(widened).toMatchObject({
      kind: 'refused',
      data: { reason: expect.stringContaining('0.9 mm of plastic between pockets') },
    });
    nozzle(0.6);
    expect(arrange({ gap: 1 })).toMatchObject({
      kind: 'refused',
      data: {
        reason: expect.stringContaining('under the 1.2 mm that prints well. Give a larger gap'),
      },
    });
    nozzle(0.4);
    // A new pocket that already sits where the packing puts it stays put, and keeps the gap.
    useDesignerStore.getState().setParams({ cutouts: [pocket('b', 40, 30)] });
    const stays = prepareCutoutChanges(
      params(),
      {
        summary: 'Add, then pack',
        set: [
          { path: 'new.1', value: { shape: 'rectangle', x: 1, y: 1, width: 10, depth: 9 } },
          { path: 'arrange.1', value: { gap: 1, turn: false } },
        ],
      },
      rules
    );
    if (stays.kind !== 'preview') throw new Error(JSON.stringify(stays));
    expect(stays.rows.find((row) => row.kind === 'add')?.after).toMatchObject({ x: 1, y: 1 });
    expect(stays.thinMm).toBeCloseTo(1, 6);
  });

  it.each([
    ['a packed row, staggered', { path: 'arrange.1', value: { staggered: true } }],
    ['a centred row past both walls', { path: 'center.1', value: { axis: 'both' } }],
  ])('names a room that holds %s once propose_design_changes takes it', (_, op) => {
    const many = Array.from({ length: 12 }, (_, i) =>
      pocket(`p${i}`, 2 + i * 45, 2, { width: 30 + (i % 3) * 6, depth: 22 + (i % 2) * 9 })
    );
    useDesignerStore.getState().setParams({ cutouts: many });
    const input = { summary: 'Arrange', set: [op] };
    const refused = prepareCutoutChanges(params(), input, cutoutRules(DESIGN_RULES));
    if (refused.kind !== 'refused' || refused.data.outcome !== 'refused') throw new Error('fits');
    expect(refused.data.room?.map((change) => change.path)).toEqual(['width', 'depth']);
    const grown = prepareDesignChanges(
      params(),
      { summary: 'Make room', target: 'open', set: refused.data.room ?? [] },
      DESIGN_RULES
    );
    if (grown.kind !== 'preview') throw new Error(JSON.stringify(grown));
    expect(prepareCutoutChanges(grown.params, input, cutoutRules(DESIGN_RULES))).toMatchObject({
      kind: 'preview',
    });
  });

  it('refuses an op that brings a pocket next to a group with a boolean cut, which the checks leave out', () => {
    useDesignerStore.getState().setParams({
      cutouts: [
        pocket('base', 60, 20, { groupId: 'cut', groupOp: 'subtract', width: 20, depth: 20 }),
        pocket('hole', 65, 25, { groupId: 'cut', groupOp: 'subtract', width: 5, depth: 5 }),
        pocket('a', 5, 25),
      ],
    });
    const input = {
      summary: 'Line up',
      set: [{ path: 'align.1', value: { ids: ['a', 'base'], mode: 'top' } }],
    };
    const near = { path: 'center.1', value: { ids: ['a'], axis: 'x' } };
    expect(prepareCutoutChanges(params(), input, cutoutRules(DESIGN_RULES))).toMatchObject({
      kind: 'preview',
    });
    expect(
      prepareCutoutChanges(params(), { summary: 'Center', set: [near] }, cutoutRules(DESIGN_RULES))
    ).toMatchObject({
      kind: 'refused',
      data: { path: 'center.1', reason: expect.stringContaining('boolean cut') },
    });
  });

  it('refuses outlines that meet where the cuts already merged through their clearance', () => {
    // Two rounds 0.4 mm apart as drawn, so their clearances already merge the cuts.
    useDesignerStore.getState().setParams({
      cutouts: [
        pocket('a', 5, 5, { shape: 'circle', depth: 10, clearance: 3 }),
        pocket('b', 15.4, 5, { shape: 'circle', depth: 10, clearance: 3 }),
      ],
    });
    const rules = cutoutRules(DESIGN_RULES);
    expect(rules.issues(params())).toContainEqual(expect.objectContaining({ kind: 'merge' }));
    const input = {
      summary: 'Line up',
      set: [{ path: 'align.1', value: { ids: ['a', 'b'], mode: 'left' } }],
    };
    expect(prepareCutoutChanges(params(), input, rules)).toMatchObject({
      kind: 'refused',
      data: { path: 'align.1', reason: expect.stringContaining('run into each other') },
    });
  });

  it('refuses a new meeting of repeat copies that an old one of the same two pockets would hide', () => {
    const row = (pitchX: number) => ({
      mode: 'grid' as const,
      cols: 2,
      rows: 1,
      pitchX,
      pitchY: 0,
      count: 1,
      radius: 0,
      startAngle: 0,
      rotateToCenter: false,
    });
    // a cuts at 0 and 20 mm and b at 5 and 35 mm, so only their first copies meet.
    useDesignerStore.getState().setParams({
      cutouts: [pocket('a', 0, 5, { array: row(20) }), pocket('b', 5, 5, { array: row(30) })],
    });
    const input = {
      summary: 'Line up',
      set: [{ path: 'align.1', value: { ids: ['a', 'b'], mode: 'right' } }],
    };
    expect(prepareCutoutChanges(params(), input, cutoutRules(DESIGN_RULES))).toMatchObject({
      kind: 'refused',
      data: { path: 'align.1', reason: expect.stringContaining('run into each other') },
    });
  });

  it('measures a group with a boolean cut by its cut, clearance and entry edge with it', () => {
    const rules = cutoutRules(DESIGN_RULES);
    const ring = { groupId: 'cut', groupOp: 'subtract' as const, shape: 'circle' as const };
    const near = (x: number) => {
      useDesignerStore.getState().setParams({
        cutouts: [
          pocket('base', 60, 20, { ...ring, width: 20, depth: 20, clearance: 3 }),
          pocket('hole', 65, 25, { ...ring, width: 5, depth: 5 }),
          pocket('a', x, 25),
        ],
      });
      return rules.issues(params()).filter((issue) => issue.kind === 'near');
    };
    // 2 mm from the drawn circle, inside its 3 mm clearance.
    expect(near(82)).toHaveLength(1);
    expect(near(90)).toEqual([]);
  });

  it('keeps a caption on the floor, though it cuts no cavity', () => {
    const caption = { ...pocket('cap', innerW - 2, 5), shape: 'text' as const, label: 'Bits' };
    useDesignerStore.getState().setParams({ cutouts: [caption] });
    expect(cutoutRules(DESIGN_RULES).offFloor(params()).ids).toEqual(['cap']);
  });

  it("keeps a cut clear of a custom footprint's edge, where the checks measure no wall", () => {
    // Six by four cells, with the back right corner cut away.
    const cells = Array.from({ length: 24 }, (_, i) => (i >= 12 && i % 6 >= 4 ? 0 : 1));
    useDesignerStore.getState().setParams({
      cellMask: { cols: 6, rows: 4, cells },
      cutouts: [pocket('a', 0.5, 10), pocket('b', 20, 10)],
    });
    const edges = cutoutRules(DESIGN_RULES)
      .issues(params())
      .filter((issue) => issue.kind === 'edge');
    expect(edges).toEqual([{ kind: 'edge', ids: ['a'], mm: 0.5 }]);
  });

  it("finds a group's copies past the floor where a member takes the group's repeat", () => {
    const repeat = {
      mode: 'grid' as const,
      cols: 3,
      rows: 1,
      pitchX: 20,
      pitchY: 0,
      count: 1,
      radius: 0,
      startAngle: 0,
      rotateToCenter: false,
    };
    // b holds no repeat of its own, so it is cut at 100, 120 and 140 mm, past the floor.
    useDesignerStore.getState().setParams({
      cutouts: [
        pocket('a', 5, 5, { groupId: 'g', array: repeat }),
        pocket('b', 100, 5, { groupId: 'g' }),
      ],
    });
    expect(cutoutRules(DESIGN_RULES).offFloor(params()).ids).toEqual(['b']);
  });

  it('sizes the room by every copy of a repeat, and by the pockets that show', () => {
    const rules = cutoutRules(DESIGN_RULES);
    // The ring's copies reach past the left wall while its master stays on the floor.
    const ring = pocket('ring', 5, 30, {
      array: {
        mode: 'radial',
        cols: 1,
        rows: 1,
        pitchX: 0,
        pitchY: 0,
        count: 4,
        radius: 20,
        startAngle: 0,
        rotateToCenter: false,
      },
    });
    useDesignerStore.getState().setParams({ cutouts: [ring] });
    // Alone, the ring fits the floor: it only needs to move.
    expect(rules.offFloor(params())).toMatchObject({ ids: ['ring'], room: null, fits: true });
    useDesignerStore.getState().setParams({ cutouts: [ring, pocket('wide', innerW - 4, 30)] });
    expect(rules.offFloor(params())).toMatchObject({ room: { width: 4, depth: 2 }, fits: false });
    // A hidden pocket far out sizes nothing.
    useDesignerStore.getState().setParams({
      cutouts: [pocket('a', innerW - 4, 5), pocket('far', 5000, 5, { hidden: true })],
    });
    expect(rules.offFloor(params())).toEqual({
      ids: ['a'],
      room: { width: 4, depth: 2 },
      grows: true,
      fits: false,
      movable: ['a'],
    });
  });

  it('names the room for a new pocket that an op moves past the floor, not its starting place', () => {
    useDesignerStore.getState().setParams({ cutouts: [] });
    const input = {
      summary: 'Add a tray and center it',
      set: [
        { path: 'new.1', value: { shape: 'rectangle', x: 2, y: 5, width: 150, depth: 8 } },
        { path: 'center.1', value: { axis: 'x' } },
      ],
    };
    const refused = prepareCutoutChanges(params(), input, cutoutRules(DESIGN_RULES));
    expect(refused).toMatchObject({
      kind: 'refused',
      data: { path: 'center.1', room: [{ path: 'width' }, { path: 'depth' }] },
    });
  });

  it('refuses a new pocket that reaches past the floor, with a room that then holds it', () => {
    useDesignerStore.getState().setParams({ cutouts: [] });
    const rules = cutoutRules(DESIGN_RULES);
    const input = {
      summary: 'Add a tray',
      set: [{ path: 'new.1', value: { shape: 'rectangle', x: 2, y: 5, width: 150, depth: 8 } }],
    };
    const refused = prepareCutoutChanges(params(), input, rules);
    if (refused.kind !== 'refused' || refused.data.outcome !== 'refused') throw new Error('fits');
    expect(refused.data.path).toBe('new.1');
    expect(refused.data.reason).toContain('past the floor. The bin needs 4 x 2 grid units');
    const grown = prepareDesignChanges(
      params(),
      { summary: 'Make room', target: 'open', set: refused.data.room ?? [] },
      DESIGN_RULES
    );
    if (grown.kind !== 'preview') throw new Error(JSON.stringify(grown));
    expect(prepareCutoutChanges(grown.params, input, rules)).toMatchObject({ kind: 'preview' });
  });

  it('centers a pocket on a bin with an odd width, and shrinks such a bin around its pockets', () => {
    useDesignerStore.getState().setParams({ width: 6.6, depth: 4, cutouts: [pocket('a', 5, 5)] });
    const ask = (path: string, value: unknown) =>
      prepareCutoutChanges(
        params(),
        { summary: 'Pockets', set: [{ path, value }] },
        cutoutRules(DESIGN_RULES)
      );
    expect(ask('center.1', { ids: ['a'], axis: 'both' })).toMatchObject({
      kind: 'preview',
      params: { width: 6.6 },
      rows: [{ kind: 'change', id: 'a' }],
    });
    expect(ask('fit.1', {})).toMatchObject({
      kind: 'preview',
      room: [
        { path: 'width', value: 1 },
        { path: 'depth', value: 1 },
      ],
    });
  });

  it('names no room with another odd width, which the designer would refuse', () => {
    useDesignerStore.getState().setParams({ width: 6.6, cutouts: [] });
    const wide = { shape: 'rectangle', x: 2, y: 5, width: 290, depth: 8 };
    const refused = prepareCutoutChanges(
      params(),
      { summary: 'Add a tray', set: [{ path: 'new.1', value: wide }] },
      cutoutRules(DESIGN_RULES)
    );
    if (refused.kind !== 'refused' || refused.data.outcome !== 'refused') throw new Error('fits');
    expect(refused.data.reason).toMatch(/At 7\.6 x 2 .* Width must be in 0\.5 unit increments/);
    expect(refused.data.room).toBeUndefined();
  });

  it('tells a pocket that the floor could hold to move, and names no room', () => {
    useDesignerStore.getState().setParams({ cutouts: [] });
    const rules = cutoutRules(DESIGN_RULES);
    const at = (x: number) => ({
      summary: 'Add a tray',
      set: [{ path: 'new.1', value: { shape: 'rectangle', x, y: 5, width: 60, depth: 8 } }],
    });
    const refused = prepareCutoutChanges(params(), at(innerW - 20), rules);
    if (refused.kind !== 'refused' || refused.data.outcome !== 'refused') throw new Error('fits');
    expect(refused.data).toMatchObject({ path: 'new.1' });
    expect(refused.data.room).toBeUndefined();
    expect(refused.data.reason).toContain(`The floor is ${innerW} x ${innerD} mm`);
    expect(prepareCutoutChanges(params(), at(innerW - 60), rules)).toMatchObject({
      kind: 'preview',
    });
  });

  it('refuses a pocket that a change of its size or place puts past the floor', () => {
    const rules = cutoutRules(DESIGN_RULES);
    const change = (path: string, value: number) =>
      prepareCutoutChanges(params(), { summary: 'Change', set: [{ path, value }] }, rules);
    expect(change('a.width', 200)).toMatchObject({
      kind: 'refused',
      data: { path: 'a.width', room: [{ path: 'width' }, { path: 'depth' }] },
    });
    expect(change('a.x', innerW - 4)).toMatchObject({ kind: 'refused', data: { path: 'a.x' } });
    expect(change('a.width', 20)).toMatchObject({ kind: 'preview' });
  });

  it('refuses a repeat that puts a copy of a turned pocket past the floor', () => {
    const rules = cutoutRules(DESIGN_RULES);
    // Turned, the pocket spans 5 to 35 mm. The Repeat section measures it as it stands unturned.
    useDesignerStore.getState().setParams({
      cutouts: [{ ...createDefaultCutout('t', 'rectangle', 15, 15, 10, 30), rotation: 90 }],
    });
    const repeat = (pitchX: number) =>
      prepareCutoutChanges(
        params(),
        {
          summary: 'Repeat',
          set: [
            { path: 't.repeat', value: { mode: 'grid', cols: 2, rows: 1, pitchX, pitchY: 40 } },
          ],
        },
        rules
      );
    expect(innerW).toBeLessThan(125);
    const moved = repeat(90);
    if (moved.kind !== 'refused' || moved.data.outcome !== 'refused') throw new Error('fits');
    expect(moved.data).toMatchObject({ path: 't.repeat' });
    expect(moved.data.room).toBeUndefined();
    expect(moved.data.reason).toContain('"t" past the floor');
    expect(moved.data.reason).toContain('a smaller pitch or fewer copies');
    expect(repeat(80)).toMatchObject({ kind: 'preview' });
    // The two copies are wider than the floor, so only a bigger bin holds them.
    const grown = repeat(95);
    if (grown.kind !== 'refused' || grown.data.outcome !== 'refused') throw new Error('fits');
    expect(grown.data).toMatchObject({
      path: 't.repeat',
      room: [
        { path: 'width', value: 4 },
        { path: 'depth', value: 2 },
      ],
    });
  });

  it('keeps a pocket that was past the floor, while a change leaves its place and size', () => {
    const rules = cutoutRules(DESIGN_RULES);
    useDesignerStore.getState().setParams({ cutouts: [pocket('far', innerW - 4, 5)] });
    const change = (path: string, value: unknown) =>
      prepareCutoutChanges(params(), { summary: 'Change', set: [{ path, value }] }, rules);
    expect(change('far.label', 'Tray')).toMatchObject({ kind: 'preview' });
    expect(change('far.x', innerW - 5)).toMatchObject({ kind: 'refused', data: { path: 'far.x' } });
    expect(change('far.x', 5)).toMatchObject({ kind: 'preview' });
  });

  it('measures each copy of a repeat that an op moves', () => {
    const row = {
      mode: 'grid' as const,
      cols: 5,
      rows: 1,
      pitchX: 30,
      pitchY: 0,
      count: 1,
      radius: 0,
      startAngle: 0,
      rotateToCenter: false,
    };
    // Five copies 30 mm apart span 130 mm, wider than the floor: centering leaves copies past both walls.
    useDesignerStore.getState().setParams({ cutouts: [pocket('r', 0, 5, { array: row })] });
    const centered = prepareCutoutChanges(
      params(),
      { summary: 'Center', set: [{ path: 'center.1', value: { axis: 'x' } }] },
      cutoutRules(DESIGN_RULES)
    );
    expect(centered).toMatchObject({
      kind: 'refused',
      data: { path: 'center.1', reason: expect.stringContaining('"r" past the floor') },
    });
  });

  // Each pocket's own box against the floor at a size, apart from the floor check that the rules use.
  const holds = (design: Settings, size: { width: number; depth: number }) => {
    const { innerW, innerD } = cutoutInterior({ ...DEFAULT_BIN_PARAMS, ...size });
    return cutouts(design).every((c) => {
      const b = getRotatedBounds(c);
      return (
        b.minX >= -1e-6 && b.minY >= -1e-6 && b.maxX <= innerW + 1e-6 && b.maxY <= innerD + 1e-6
      );
    });
  };
  const squares = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      pocket(`p${i}`, 2 + (i % 5) * 24, 2 + Math.floor(i / 5) * 24, { width: 20, depth: 20 })
    );

  it.each([
    ['12 squares on a 4 x 4 bin', 4, 4, 12],
    ['40 squares on a 6 x 6 bin', 6, 6, 40],
  ])(
    'finds a bin no larger than this one for %s, and the pockets stand in it',
    (_, width, depth, n) => {
      useDesignerStore.getState().setParams({ width, depth, cutouts: squares(n) });
      const input = { summary: 'Pack', set: [{ path: 'fit.1', value: {} }] };
      const packed = prepareCutoutChanges(params(), input, cutoutRules(DESIGN_RULES));
      if (packed.kind !== 'preview') throw new Error(JSON.stringify(packed));
      const room = packed.room ?? [];
      const size = {
        width: room.find((c) => c.path === 'width')?.value ?? width,
        depth: room.find((c) => c.path === 'depth')?.value ?? depth,
      };
      expect(size.width).toBeLessThanOrEqual(width);
      expect(size.depth).toBeLessThanOrEqual(depth);
      expect(holds(packed.params, size)).toBe(true);
    }
  );

  it('names no smaller bin that the pockets do not stand in once an op after the fit moves them', () => {
    useDesignerStore.getState().setParams({ width: 6, depth: 5, cutouts: squares(2) });
    const input = {
      summary: 'Pack and center',
      set: [
        { path: 'fit.1', value: {} },
        { path: 'center.1', value: { axis: 'both' } },
      ],
    };
    const packed = prepareCutoutChanges(params(), input, cutoutRules(DESIGN_RULES));
    if (packed.kind !== 'preview') throw new Error(JSON.stringify(packed));
    if (packed.room === undefined) return;
    const size = {
      width: packed.room.find((c) => c.path === 'width')?.value ?? 6,
      depth: packed.room.find((c) => c.path === 'depth')?.value ?? 5,
    };
    expect(holds(packed.params, size)).toBe(true);
  });

  it('finds the smallest bin where a deeper start packs mixed pockets tighter', () => {
    // A 1 unit wide start packs these into 5 units; starting 4 deep turns them into 1 x 4.
    const sizes = [
      [57, 28],
      [57, 17],
      [45, 31],
    ];
    useDesignerStore.getState().setParams({
      width: 6,
      depth: 6,
      cutouts: sizes.map(([width, depth], i) =>
        pocket(`m${i}`, 2 + i * 3, 2 + i * 3, { width, depth })
      ),
    });
    const packed = prepareCutoutChanges(
      params(),
      { summary: 'Pack', set: [{ path: 'fit.1', value: {} }] },
      cutoutRules(DESIGN_RULES)
    );
    if (packed.kind !== 'preview') throw new Error(JSON.stringify(packed));
    const [width, depth] = (packed.room ?? []).map((change) => change.value);
    expect(width * depth).toBe(4);
  });

  it('finds the smaller bin that a turned pocket fits, deeper than the first probe', () => {
    // 70 mm across fits neither way on a 1 x 1 floor, but turned it fits a 1 x 2 one.
    useDesignerStore.getState().setParams({
      width: 1,
      depth: 3,
      cutouts: [pocket('long', 2, 2, { width: 70, depth: 10 })],
    });
    const packed = prepareCutoutChanges(
      params(),
      { summary: 'Pack', set: [{ path: 'fit.1', value: {} }] },
      cutoutRules(DESIGN_RULES)
    );
    expect(packed).toMatchObject({
      kind: 'preview',
      room: [
        { path: 'width', value: 1 },
        { path: 'depth', value: 2 },
      ],
    });
  });

  it('gives an op the place of a pocket that an earlier change set, so it names the room', () => {
    useDesignerStore.getState().setParams({ cutouts: [pocket('a', 5, 5)] });
    const input = {
      summary: 'Widen, place, then center',
      set: [
        { path: 'a.width', value: 150 },
        { path: 'a.x', value: 2 },
        { path: 'center.1', value: { axis: 'x' } },
      ],
    };
    expect(prepareCutoutChanges(params(), input, cutoutRules(DESIGN_RULES))).toMatchObject({
      kind: 'refused',
      data: { path: 'center.1', room: [{ path: 'width' }, { path: 'depth' }] },
    });
  });

  it('keeps a pocket that an op moved in the collision checks after a change sets its x', () => {
    useDesignerStore.getState().setParams({ cutouts: [pocket('a', 5, 5), pocket('b', 40, 5)] });
    const input = {
      summary: 'Center, then line up',
      set: [
        { path: 'center.1', value: { ids: ['a'], axis: 'y' } },
        { path: 'a.x', value: 40 },
        { path: 'a.y', value: 5 },
      ],
    };
    expect(prepareCutoutChanges(params(), input, cutoutRules(DESIGN_RULES))).toMatchObject({
      kind: 'refused',
      data: { reason: expect.stringContaining('run into each other') },
    });
  });

  it('packs for the smallest bin, and the design tool takes the bin that it names', () => {
    useDesignerStore.getState().setParams({
      width: 6,
      depth: 5,
      cutouts: [pocket('a', 150, 120), pocket('b', 40, 90)],
    });
    const input = { summary: 'Pack', set: [{ path: 'fit.1', value: {} }] };
    const packed = prepareCutoutChanges(params(), input, cutoutRules(DESIGN_RULES));
    if (packed.kind !== 'preview') throw new Error(JSON.stringify(packed));
    const room = packed.room ?? [];
    expect(room.map((change) => change.path)).toEqual(['width', 'depth']);
    const shrunk = prepareDesignChanges(
      packed.params,
      { summary: 'Shrink', target: 'open', set: room },
      DESIGN_RULES
    );
    if (shrunk.kind !== 'preview') throw new Error(JSON.stringify(shrunk));
    // At that size, the pockets sit on the floor, and a second fit names no smaller bin.
    expect(cutoutRules(DESIGN_RULES).offFloor(shrunk.params).ids).toEqual([]);
    const again = prepareCutoutChanges(shrunk.params, input, cutoutRules(DESIGN_RULES));
    expect(again).toMatchObject({ kind: 'preview' });
    expect(again).not.toHaveProperty('room');
  });

  it('places the pockets once propose_design_changes takes the room that the refusal names', () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      pocket(`p${i}`, 2 + i, 2, { width: 40, depth: 25 })
    );
    useDesignerStore.getState().setParams({ cutouts: many });
    const input = { summary: 'Pack them', set: [{ path: 'arrange.1', value: {} }] };
    const refused = prepareCutoutChanges(params(), input, cutoutRules(DESIGN_RULES));
    if (refused.kind !== 'refused' || refused.data.outcome !== 'refused') throw new Error('fits');
    const room = refused.data.room ?? [];
    expect(room.map((change) => change.path)).toEqual(['width', 'depth']);
    const grown = prepareDesignChanges(
      params(),
      { summary: 'Make room', target: 'open', set: room },
      DESIGN_RULES
    );
    if (grown.kind !== 'preview') throw new Error(JSON.stringify(grown));
    expect(prepareCutoutChanges(grown.params, input, cutoutRules(DESIGN_RULES))).toMatchObject({
      kind: 'preview',
    });
  });
});

describe('a flip', () => {
  const corner = (x: number, y: number) => ({
    x,
    y,
    handleIn: null,
    handleOut: null,
    symmetric: false,
  });
  // An L with its foot at the right, 20 x 20 mm.
  const hook = (id: string, x: number, y: number, extra: Partial<Cutout> = {}): Cutout => ({
    ...pocket(id, x, y, { shape: 'path', width: 20, depth: 20 }),
    path: [
      corner(x, y),
      corner(x + 20, y),
      corner(x + 20, y + 5),
      corner(x + 5, y + 5),
      corner(x + 5, y + 20),
      corner(x, y + 20),
    ],
    ...extra,
  });
  const flip = (list: Cutout[], ids: string[], axis = 'horizontal') => {
    useDesignerStore.getState().setParams({ cutouts: list });
    return prepareCutoutChanges(
      params(),
      { summary: 'Flip', set: [{ path: 'flip.1', value: { ids, axis } }] },
      cutoutRules(DESIGN_RULES)
    );
  };

  it('mirrors an outline in place, and lists it as a change', () => {
    const done = flip([hook('h', 10, 10)], ['h']);
    if (done.kind !== 'preview') throw new Error(JSON.stringify(done));
    const after = cutouts(done.params)[0];
    expect(after.path?.map(({ x, y }) => [x, y])).toEqual([
      [30, 10],
      [10, 10],
      [10, 15],
      [25, 15],
      [25, 30],
      [30, 30],
    ]);
    expect([after.x, after.y]).toEqual([10, 10]);
    expect(done.changes.map((change) => change.path)).toEqual(['flip.1', 'cutouts.h']);
  });

  it('refuses a flip in place that runs an outline into its neighbor', () => {
    // The neighbor stands in the open corner of the L, where the flip puts the upright.
    const neighbor = pocket('n', 21, 21, { width: 8, depth: 8 });
    expect(flip([hook('h', 10, 10), neighbor], ['h'])).toMatchObject({
      kind: 'refused',
      data: { path: 'flip.1', reason: expect.stringContaining('run into each other') },
    });
  });

  it.each(['radial', 'staggered'] as const)('refuses a %s repeat', (mode) => {
    const array = {
      mode,
      cols: 2,
      rows: 2,
      pitchX: 12,
      pitchY: 12,
      count: 3,
      radius: 15,
      startAngle: 0,
      rotateToCenter: false,
    };
    const round = pocket('c', 30, 30, { shape: 'circle', width: 6, depth: 6, array });
    expect(flip([round], ['c'])).toMatchObject({
      kind: 'refused',
      data: { path: 'flip.1', reason: expect.stringContaining('Flatten to cutouts') },
    });
  });

  it('refuses a drawn outline that is its own mirror image', () => {
    const tee = {
      ...hook('t', 10, 10),
      path: [corner(10, 30), corner(20, 10), corner(30, 30)],
    };
    expect(flip([tee], ['t'])).toMatchObject({
      kind: 'refused',
      data: { reason: expect.stringContaining('own mirror image') },
    });
    expect(flip([tee], ['t'], 'vertical')).toMatchObject({ kind: 'preview' });
  });

  it('takes a half turn as a change where one side of the pocket differs', () => {
    const split = { a: { x: 0, y: -5 }, b: { x: 0, y: 5 }, cutDepth: 4 };
    expect(flip([pocket('s', 10, 10, { split })], ['s'])).toMatchObject({ kind: 'preview' });
  });

  it('takes a flip that only moves a scoop to the other side, and refuses one that keeps it', () => {
    const scooped = (left: boolean, right: boolean) =>
      pocket('s', 10, 10, {
        scoopRadiusW: 3,
        scoopEdges: { left, right, front: false, back: false },
      });
    const done = flip([scooped(true, false)], ['s']);
    if (done.kind !== 'preview') throw new Error(JSON.stringify(done));
    expect(cutouts(done.params)[0].scoopEdges).toMatchObject({ left: false, right: true });
    expect(flip([scooped(true, true)], ['s'])).toMatchObject({
      kind: 'refused',
      data: { reason: expect.stringContaining('own mirror image') },
    });
  });

  it('refuses a pocket that no flip can mirror, and one that looks the same after it', () => {
    const reason = (text: string) => ({
      kind: 'refused',
      data: { path: 'flip.1', reason: expect.stringContaining(text) },
    });
    expect(flip([hook('h', 10, 10, { locked: true })], ['h'])).toMatchObject(reason('locked'));
    expect(flip([pocket('k', 10, 10, { shape: 'knifeSlot' })], ['k'])).toMatchObject(
      reason('knife slot')
    );
    expect(flip([pocket('m', 10, 10, { shape: 'mesh' })], ['m'])).toMatchObject(reason('mesh'));
    expect(flip([pocket('r', 10, 10)], ['r'])).toMatchObject(reason('own mirror image'));
    expect(flip([pocket('r', 10, 10)], ['r'], 'vertical')).toMatchObject(
      reason('own mirror image')
    );
    expect(flip([pocket('t', 10, 10, { shape: 'text' })], ['t'])).toMatchObject(reason('Text'));
    // The lock of one member holds the whole group.
    const group = [
      hook('g1', 10, 10, { groupId: 'g' }),
      hook('g2', 40, 10, { groupId: 'g', locked: true }),
    ];
    expect(flip(group, ['g1'])).toMatchObject(reason('"g2" is locked'));
  });
});
