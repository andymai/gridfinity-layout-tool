import { beforeEach, describe, expect, it } from 'vitest';
import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import { prepareCutoutChanges } from '@/agent/reader/cutoutChanges';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import type { DesignCallData } from '@/features/ask-ai/utils/designCalls';
import { useDesignerStore, useGhostPockets } from '@/features/bin-designer';
import { createDefaultCutout } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutHelpers';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { closeDesignerDb } from '@/features/bin-designer/storage/DesignerStorage';
import {
  defaultEntryChamfer,
  MAX_RAISED_SHAPES,
  maxEntryChamfer,
} from '@/features/bin-designer/types';
import type { BinParams, Cutout } from '@/features/bin-designer/types';
import { raisedShapesLock } from '@/features/bin-designer/utils/controlLocks';
import { getEnglishText } from '@/i18n';
import { cutoutInterior } from '@/shared/utils/binDimensions';
import { raisedShapeMaxHeightMm } from '@/shared/utils/raisedShapes';
import { resetAllStores } from '@/test/testUtils';
import { applyCutoutCall, prepareCutoutCall, previewCutoutCall } from './cutoutChanges';
import { cutoutRules } from './cutoutRules';
import { designOwner, DESIGN_RULES } from './designerChanges';

type Settings = Record<string, unknown>;

const peg = (id: string, extra: Partial<Cutout> = {}): Cutout => ({
  ...createDefaultCutout(id, 'circle', 10, 10, 8, 8),
  cutDepth: 10,
  label: '',
  ...extra,
});

const repeat = (cols: number, rows: number, pitch: number) => ({
  mode: 'grid' as const,
  cols,
  rows,
  pitchX: pitch,
  pitchY: pitch,
  count: 1,
  radius: 0,
  startAngle: 0,
  rotateToCenter: false,
});

const store = () => useDesignerStore.getState();
const params = (): Settings => store().params as unknown as Settings;
const raised = (): Cutout[] => store().params.raisedShapes ?? [];

const prepare = (set: { path: string; value: unknown }[], on: Settings = params()) =>
  prepareCutoutChanges(on, { summary: 'Pegs', board: 'raised', set }, cutoutRules(DESIGN_RULES));

const refusal = (set: { path: string; value: unknown }[], on?: Settings) => {
  const done = prepare(set, on);
  if (done.kind !== 'refused') throw new Error('not refused');
  return done.data as { readonly path: string | null; readonly reason: string };
};

beforeEach(async () => {
  resetAllStores();
  useHistoryStore.getState().clear();
  closeDesignerDb();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase('gridfinity-designer-v1');
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
  useDesignerStore.setState({ currentDesignId: 'd1', designName: 'Pegs', itemKind: 'bin' });
  // setParams merges, and the defaults have no cellMask to clear a custom footprint with.
  store().setParams({ ...DEFAULT_BIN_PARAMS, cellMask: undefined, raisedShapes: [peg('r1')] });
  useDesignerStore.setState({ history: { past: [], future: [] } });
});

describe('a raised change on a bin with an odd width', () => {
  it('moves the shape and keeps the width', () => {
    store().setParams({ width: 6.6 });
    expect(prepare([{ path: 'r1.x', value: 20 }])).toMatchObject({
      kind: 'preview',
      params: { width: 6.6 },
      rows: [{ kind: 'change', id: 'r1' }],
    });
  });
});

describe('the raised rules', () => {
  it('add, change and remove a raised shape as the raised board does', () => {
    const rules = cutoutRules(DESIGN_RULES).raised;
    store().setParams({
      raisedShapes: [peg('a', { groupId: 'g' }), peg('b', { groupId: 'g', x: 30 })],
      cutoutGroupNames: { g: 'Pair' },
    });
    store().setCutoutEditorOpen(true, 'raised');

    const viaRules = rules.update(params(), 'a', { x: 4, cutDepth: 6 });
    store().updateCutout('a', { x: 4, cutDepth: 6 });
    expect(viaRules.raisedShapes).toEqual(store().params.raisedShapes);

    const added = rules.add(
      params(),
      { shape: 'circle', x: 40, y: 2, width: 8, depth: 8, height: 5 },
      'n'
    );
    store().addCutout(createDefaultCutout('n', 'circle', 40, 2, 8, 8));
    expect(added.raisedShapes).toEqual(store().params.raisedShapes);

    const removed = rules.remove(params(), 'a');
    store().removeCutout('a');
    for (const key of ['raisedShapes', 'cutoutGroupNames', 'cutouts']) {
      expect(removed[key], key).toEqual((store().params as unknown as Settings)[key]);
    }
    expect(store().params.cutoutGroupNames).toBeUndefined();
  });
});

describe('raised shape changes', () => {
  it('adds a peg with its height, top round and flare, and leaves the pockets alone', () => {
    const done = prepare([
      {
        path: 'new.1',
        value: {
          shape: 'circle',
          x: 30,
          y: 10,
          width: 6,
          depth: 6,
          height: 8,
          topRound: 2,
          flare: 1,
        },
      },
      { path: 'r1.height', value: 12 },
    ]);
    if (done.kind !== 'preview') throw new Error(JSON.stringify(done));
    expect(Object.keys(done.patch)).toEqual(['raisedShapes']);
    expect(done.rows.map((row) => row.kind)).toEqual(['change', 'add']);
    expect(done.changes.map((change) => change.path)).toEqual(
      done.rows.map((row) => `raisedShapes.${row.id}`)
    );
    const made = done.rows[1]?.after;
    expect(made).toMatchObject({ cutDepth: 8, scoopRadiusW: 2, scoopRadiusD: 2, chamferWidth: 1 });
    expect(done.rows[0]?.after?.cutDepth).toBe(12);
    expect(done.params.cutouts).toEqual(store().params.cutouts);
  });

  it('gives a new shape the height of a click, and refuses one past the ceiling with its height', () => {
    const most = raisedShapeMaxHeightMm(store().params);
    const done = prepare([
      { path: 'new.1', value: { shape: 'rectangle', x: 30, y: 10, width: 6, depth: 6 } },
    ]);
    if (done.kind !== 'preview') throw new Error(JSON.stringify(done));
    expect(done.rows[0]?.after?.cutDepth).toBe(
      createDefaultCutout('click', 'circle', 0, 0, 8, 8).cutDepth
    );
    const tooTall = String(Math.round(most * 100) / 100);
    expect(refusal([{ path: 'r1.height', value: most + 1 }])).toEqual({
      outcome: 'refused',
      path: 'r1.height',
      reason: expect.stringContaining(`to ${tooTall} on this bin`),
    });
    expect(
      refusal([
        {
          path: 'new.1',
          value: { shape: 'circle', x: 1, y: 1, width: 4, depth: 4, height: most + 1 },
        },
      ]).path
    ).toBe('new.1');
  });

  it('refuses on a solid bin with the lock that the panel shows', () => {
    const solid = {
      ...params(),
      style: 'solid',
      base: { ...store().params.base, solid: true },
    } as Settings;
    const lock = raisedShapesLock(solid as unknown as BinParams, getEnglishText);
    expect(lock).toBeTruthy();
    const reason = refusal([{ path: 'r1', value: null }], solid).reason;
    expect(reason).toContain(String(lock));
    // read_my_design names the raised-shapes lock on a standard bin only.
    expect(reason).toContain('read_my_design gives the style, the base and the floor pattern.');
  });

  it('keeps the pocket heads and the pocket options to the pockets', () => {
    expect(refusal([{ path: 'arrange.1', value: {} }]).reason).toContain('for pockets only');
    expect(refusal([{ path: 'r1.clearance', value: 1 }]).reason).toContain(
      'not a field of a raised shape'
    );
    expect(refusal([{ path: 'p9.x', value: 1 }]).reason).toContain(
      'lists the raised shapes apart from the pockets'
    );
  });

  it('refuses a shape, or a copy of its repeat, past the floor', () => {
    const { innerW } = cutoutInterior(store().params);
    expect(refusal([{ path: 'r1.x', value: innerW - 2 }]).reason).toContain('past the floor');
    expect(
      refusal([
        {
          path: 'r1.repeat',
          value: { mode: 'grid', cols: 40, rows: 1, pitchX: 12, pitchY: 12 },
        },
      ]).path
    ).toBe('r1.repeat');
  });

  it('keeps a round peg round about its middle when a call sets one side', () => {
    const sized = (set: Readonly<Record<string, number>>, extra: Partial<Cutout> = {}) => {
      store().setParams({ raisedShapes: [peg('r1', extra)] });
      const done = prepare(
        Object.entries(set).map(([field, value]) => ({ path: `r1.${field}`, value }))
      );
      if (done.kind !== 'preview') throw new Error(JSON.stringify(done));
      return done.rows[0]?.after;
    };
    const round = { x: 8, y: 8, width: 12, depth: 12 };
    expect(sized({ width: 12 })).toMatchObject(round);
    expect(sized({ depth: 12 })).toMatchObject(round);
    expect(sized({ width: 12, x: 20 })).toMatchObject({ ...round, x: 20 });
    const ellipse = { x: 8, y: 11, width: 12, depth: 6 };
    expect(sized({ width: 12, depth: 6 })).toMatchObject(ellipse);
    expect(sized({ depth: 6, width: 12 })).toMatchObject(ellipse);
    expect(sized({ width: 12 }, { depth: 6 })).toMatchObject({ x: 10, y: 10, width: 12, depth: 6 });
    expect(sized({ width: 12 }, { shape: 'rectangle' })).toMatchObject({
      x: 10,
      width: 12,
      depth: 8,
    });
  });

  it('says how to place a round peg that a larger diameter puts past the wall', () => {
    store().setParams({ raisedShapes: [peg('r1', { x: 0 })] });
    const wider = { path: 'r1.width', value: 12 };
    expect(refusal([wider]).reason).toContain(
      'Give x and y values that keep the whole shape on it'
    );
    const placed = [wider, { path: 'r1.x', value: 0 }, { path: 'r1.y', value: 8 }];
    expect(prepare(placed).kind).toBe('preview');
  });

  it('checks the floor when a hidden shape shows again, and hides one past the floor', () => {
    const { innerW } = cutoutInterior(store().params);
    store().setParams({ raisedShapes: [peg('r1', { x: innerW - 2, hidden: true })] });
    expect(refusal([{ path: 'r1.hidden', value: false }])).toMatchObject({ path: 'r1' });
    expect(refusal([{ path: 'r1.hidden', value: false }]).reason).toContain('past the floor');

    store().setParams({ raisedShapes: [peg('r1', { x: innerW - 2 })] });
    expect(prepare([{ path: 'r1.hidden', value: true }]).kind).toBe('preview');
  });

  it('refuses a shape on a cell that a custom footprint cuts away, as the board does', () => {
    // The default 2 x 2 bin in half cells, with its right column cut away.
    const cells = Array.from({ length: 16 }, (_, i): 0 | 1 => (i % 4 === 3 ? 0 : 1));
    store().setParams({ cellMask: { cols: 4, rows: 4, cells } });
    const { innerW } = cutoutInterior(store().params);
    expect(refusal([{ path: 'r1.x', value: innerW - 12 }]).reason).toContain('past the floor');
    expect(prepare([{ path: 'r1.x', value: innerW / 2 - 12 }]).kind).toBe('preview');
  });

  it('holds the flare and the top round to the limits of their controls', () => {
    const most = Math.round(maxEntryChamfer(10) * 100) / 100;
    expect(refusal([{ path: 'r1.flare', value: most + 1 }]).reason).toBe(
      `flare is in mm, from 0 to ${most} at this height.`
    );
    expect(refusal([{ path: 'r1.topRound', value: 5 }]).reason).toContain('from 0 to 4');
  });

  it('removes a raised shape by its id, and holds the count to the most a design stores', () => {
    const done = prepare([{ path: 'r1', value: null }]);
    if (done.kind !== 'preview') throw new Error(JSON.stringify(done));
    expect(done.rows.map((row) => [row.kind, row.id])).toEqual([['remove', 'r1']]);
    expect(done.patch).toEqual({ raisedShapes: undefined });

    const full = {
      ...params(),
      raisedShapes: Array.from({ length: MAX_RAISED_SHAPES }, (_, i) =>
        peg(`r${i}`, { width: 2, depth: 2, x: 2, y: 2 })
      ),
    };
    expect(
      refusal([{ path: 'new.1', value: { shape: 'circle', x: 1, y: 1, width: 4, depth: 4 } }], full)
        .reason
    ).toBe(`A design holds ${MAX_RAISED_SHAPES} raised shapes at most.`);
  });
});

describe('a raised change on the open design', () => {
  let seq = 0;
  const call = (set: { path: string; value: unknown }[]): BrowserCall => ({
    id: `toolu_r${++seq}`,
    name: 'propose_cutout_changes',
    input: { summary: 'Add a peg', board: 'raised', set },
  });
  const prepared = async (browser: BrowserCall): Promise<PreparedCall> => {
    const result = await prepareCutoutCall(browser);
    if (result === null) throw new Error('not a pocket call');
    return result;
  };

  it('shows ghosts on the raised board of a hollow bin, and applies them as one undo step', async () => {
    const card = await prepared(
      call([{ path: 'new.1', value: { shape: 'rectangle', x: 30, y: 10, width: 6, depth: 4 } }])
    );
    expect(card.settled).toBeUndefined();
    expect(card.data).toMatchObject({ tool: 'design', pockets: true, designId: 'd1' });
    previewCutoutCall(card);
    const ghosts = useGhostPockets.getState().ghosts;
    expect(ghosts?.target).toBe('raised');
    const newId = ghosts?.added[0]?.id;
    expect(newId).toBeDefined();

    expect(await applyCutoutCall(card)).toMatchObject({ outcome: 'applied', added: 1 });
    expect(raised().map((c) => c.id)).toEqual(['r1', newId]);
    expect(store().params.cutouts).toEqual([]);
    expect(designOwner.canUndo(card.id)).toBe(true);
    designOwner.undo(card.id);
    expect(raised().map((c) => c.id)).toEqual(['r1']);
    expect((card.data as DesignCallData).changes[0]?.path).toBe(`raisedShapes.${newId}`);
  });

  it('says that nothing changes when the floor already has the shapes', async () => {
    const card = await prepared(call([{ path: 'r1.x', value: 10 }]));
    expect(card.settled).toMatchObject({
      outcome: 'refused',
      reason: 'The floor already has these raised shapes, so nothing would change.',
    });
  });
});

describe('raised shape limits over a whole call', () => {
  it('refuses a repeat on a member of a group, which repeats with its whole group', () => {
    store().setParams({
      raisedShapes: [
        peg('a', { groupId: 'g', array: repeat(2, 1, 12) }),
        peg('b', { groupId: 'g', x: 30, array: repeat(2, 1, 12) }),
      ],
    });
    for (const value of [null, repeat(3, 1, 12)]) {
      const refused = refusal([{ path: 'a.repeat', value }]);
      expect(refused.path).toBe('a.repeat');
      expect(refused.reason).toContain('whole group');
    }
  });

  it('checks a moved member against the repeat of its whole group, as the worker builds it', () => {
    const { innerW } = cutoutInterior(store().params);
    store().setParams({
      raisedShapes: [
        peg('a', { groupId: 'g', array: repeat(3, 1, 12) }),
        peg('b', { groupId: 'g', x: 30 }),
      ],
    });
    expect(refusal([{ path: 'b.x', value: innerW - 10 }]).reason).toContain('past the floor');
    expect(prepare([{ path: 'b.x', value: innerW - 40 }]).kind).toBe('preview');
  });

  it('refuses to show more repeat copies than a design holds, and shows fewer', () => {
    const small = (id: string, at: number) =>
      peg(id, { x: at, y: at, width: 2, depth: 2, hidden: true, array: repeat(14, 15, 5) });
    store().setParams({ raisedShapes: [small('a', 1), small('b', 3)] });
    const both = refusal([
      { path: 'a.hidden', value: false },
      { path: 'b.hidden', value: false },
    ]);
    expect(both.reason).toContain('400');
    expect(prepare([{ path: 'a.hidden', value: false }]).kind).toBe('preview');
  });

  it('checks a top round against the height that a later change in the call leaves', () => {
    const refused = refusal([
      { path: 'r1.topRound', value: 3 },
      { path: 'r1.height', value: 2 },
    ]);
    expect(refused.path).toBe('r1.topRound');
    expect(refused.reason).toContain('from 0 to 2');
    const done = prepare([
      { path: 'r1.height', value: 2 },
      { path: 'r1.topRound', value: 2 },
    ]);
    expect(done.kind).toBe('preview');
  });

  it('refuses a top round on a member of a subtract group, which builds a square top', () => {
    store().setParams({
      raisedShapes: [
        peg('a', { groupId: 'g', groupOp: 'subtract' }),
        peg('b', { groupId: 'g', groupOp: 'subtract', x: 14 }),
      ],
    });
    const refused = refusal([{ path: 'a.topRound', value: 1 }]);
    expect(refused.path).toBe('a.topRound');
    expect(refused.reason).toContain('union');
  });

  it('takes the limit that a refusal names, which reads rounded', () => {
    const over = refusal([
      { path: 'r1.height', value: 2.05 },
      { path: 'r1.flare', value: 1.86 },
    ]);
    expect(over.reason).toContain('from 0 to 1.85');
    const done = prepare([
      { path: 'r1.height', value: 2.05 },
      { path: 'r1.flare', value: 1.85 },
    ]);
    expect(done.kind).toBe('preview');
  });

  it('gives a new shape the default flare of its own height, as the control limits it', () => {
    const done = prepare([
      {
        path: 'new.1',
        value: { shape: 'circle', x: 30, y: 10, width: 6, depth: 6, height: 0.5 },
      },
    ]);
    if (done.kind !== 'preview') throw new Error(JSON.stringify(done.data));
    const flare = done.rows[0]?.after?.chamferWidth ?? 0;
    expect(flare).toBe(defaultEntryChamfer(6, 0.5));
    expect(flare).toBeLessThanOrEqual(maxEntryChamfer(0.5));
  });
});

describe('raised shape checks on the third review', () => {
  it('counts each shown member of a repeated group with the repeat that the group builds', () => {
    const member = (id: string, extra: Partial<Cutout>) =>
      peg(id, { width: 2, depth: 2, x: 1, y: 1, groupId: 'g', ...extra });
    store().setParams({
      raisedShapes: [
        member('a', { array: repeat(14, 15, 5) }),
        member('b', { x: 3, hidden: true }),
      ],
    });
    expect(refusal([{ path: 'b.hidden', value: false }]).reason).toContain('400');
  });

  it('takes a new shape as tall as the bin stands, past the old fixed cap', () => {
    store().setParams({ height: 50, heightUnitMm: 12 });
    const max = raisedShapeMaxHeightMm(store().params);
    expect(max).toBeGreaterThan(500);
    const done = prepare([
      { path: 'new.1', value: { shape: 'circle', x: 30, y: 10, width: 8, depth: 8, height: 520 } },
    ]);
    expect(done.kind).toBe('preview');
  });

  it('refuses a top round on a rectangle whose top edges are all off, which builds no round', () => {
    store().setParams({
      raisedShapes: [
        peg('r1', {
          shape: 'rectangle',
          scoopEdges: { left: false, right: false, front: false, back: false },
        }),
      ],
    });
    const refused = refusal([{ path: 'r1.topRound', value: 1 }]);
    expect(refused.path).toBe('r1.topRound');
    expect(refused.reason).toContain('edge');
    expect(prepare([{ path: 'r1.topRound', value: 0 }]).kind).toBe('preview');
  });

  it('words a repeat refusal for raised shapes, not pockets', () => {
    const reason = refusal([
      { path: 'r1.repeat', value: { mode: 'grid', cols: 30, rows: 30, pitchX: 1, pitchY: 1 } },
    ]).reason;
    expect(reason).toContain('raised shape');
    expect(reason).not.toMatch(/pocket/i);
  });
});
