import { beforeEach, describe, expect, it } from 'vitest';
import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import { prepareCutoutChanges } from '@/agent/reader/cutoutChanges';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import type { DesignCallData } from '@/features/ask-ai/utils/designCalls';
import { useDesignerStore, useGhostPockets } from '@/features/bin-designer';
import { createDefaultCutout } from '@/features/bin-designer/components/panel/CutoutsSection/cutoutHelpers';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { closeDesignerDb } from '@/features/bin-designer/storage/DesignerStorage';
import { MAX_RAISED_SHAPES, maxEntryChamfer } from '@/features/bin-designer/types';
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
  store().setParams({ ...DEFAULT_BIN_PARAMS, raisedShapes: [peg('r1')] });
  useDesignerStore.setState({ history: { past: [], future: [] } });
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
