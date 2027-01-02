import { beforeEach, describe, expect, it } from 'vitest';
import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import { KNIFE_PRESET_IDS, KNIFE_SLOT_TEXT, formatProposeDesignChanges } from '@/agent/contract';
import type { ProposeDesignChangesData } from '@/agent/contract';
import { commandBus } from '@/core/cqrs';
import { createCqrsMutations } from '@/core/cqrs/integration/mutationsAdapter';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store';
import { binId, designId, gridUnits } from '@/core/types';
import type { DesignCallData } from '@/features/ask-ai/utils/designCalls';
import { keepPhotoOutlines } from '@/features/ask-ai/utils/photoOutlineStore';
import { useDesignerStore, useGhostPockets } from '@/features/bin-designer';
import { closeDesignerDb } from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import { defaultsForNewDesign } from '@/features/bin-designer/store/helpers';
import type { Cutout } from '@/features/bin-designer/types';
import { knifeSlotCutout } from '@/features/bin-designer/utils/knifeSlotCutout';
import { planKnifeRest } from '@/shared/utils/knifeRestPlan';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import { prepareCutoutCall } from './cutoutChanges';
import {
  applyDesignCall,
  clearDesignCallPreview,
  designOwner,
  prepareDesignCall,
  previewDesignCall,
} from './designerChanges';

let seq = 0;
const call = (
  set: { path: string; value: unknown }[],
  pockets: { path: string; value: unknown }[],
  extra: object = {}
): BrowserCall => ({
  id: `toolu_${++seq}`,
  name: 'propose_design_changes',
  input: { summary: 'Add a tape pocket', target: 'open', set, pockets, ...extra },
});

async function prepared(browser: BrowserCall): Promise<PreparedCall> {
  const result = await prepareDesignCall(browser);
  if (result === null) throw new Error('not a design call');
  return result;
}

const apply = (card: PreparedCall): Promise<ProposeDesignChangesData> =>
  applyDesignCall(card, createCqrsMutations(commandBus));

const params = () => useDesignerStore.getState().params;
const tape = { shape: 'circle', x: 10, y: 10, width: 66, depth: 66, cutDepth: 12 };
const hand: Cutout = {
  id: 'hand',
  shape: 'rectangle',
  x: 2,
  y: 2,
  width: 10,
  depth: 10,
  cutDepth: 5,
  rotation: 0,
  cornerRadius: 0,
  label: '',
  groupId: null,
};

beforeEach(async () => {
  resetAllStores();
  useHistoryStore.getState().clear();
  localStorage.clear();
  closeDesignerDb();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase('gridfinity-designer-v1');
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
  useDesignerStore.setState({ currentDesignId: 'd1', designName: 'Tape bin', itemKind: 'bin' });
  // The store keeps the last test's design, so the floor and its pockets reset here too.
  useDesignerStore.getState().setParams({
    width: 2,
    depth: 2,
    height: 6,
    style: 'standard',
    base: { ...params().base, solid: false },
    cutouts: [],
    raisedShapes: [],
    compartments: defaultsForNewDesign().compartments,
  });
  useDesignerStore.setState({ history: { past: [], future: [] } });
});

describe('a design change with pockets', () => {
  it('makes a compartment bin solid and adds the pocket in one card, one Apply and one Undo', async () => {
    expect(params().base.solid).toBe(false);
    const card = await prepared(
      call([{ path: 'style', value: 'solid' }], [{ path: 'new.1', value: tape }])
    );
    const data = card.data as DesignCallData;
    expect(card.settled).toBeUndefined();
    expect(data.changes.map((change) => change.path)).toContain('style');

    previewDesignCall(card);
    expect(useDesignPreviewStore.getState().session?.phase).toBe('open');
    const ghost = useGhostPockets.getState().ghosts?.added[0];
    expect(ghost).toMatchObject({ shape: 'circle', width: 66 });
    // The card, the ghost and Apply name one pocket.
    expect(data.pocketChanges?.map((change) => change.path)).toEqual([`cutouts.${ghost?.id}`]);

    const result = await apply(card);
    expect(result).toEqual({
      outcome: 'applied',
      created: false,
      resized: 0,
      unlinked: 0,
      pockets: { added: 1, changed: 0, removed: 0 },
      findings: [],
    });
    expect(params()).toMatchObject({ style: 'solid', base: { solid: true } });
    // The pocket takes the id that the card and its ghost showed.
    expect(params().cutouts.map((c) => c.id)).toEqual([ghost?.id]);
    expect(useDesignerStore.getState().history.past).toHaveLength(1);
    expect(useGhostPockets.getState().ghosts).toBeNull();
    // The card can show again before the answer comes; it ghosts nothing new.
    previewDesignCall(card);
    expect(useGhostPockets.getState().ghosts).toBeNull();
    expect(params().cutouts).toHaveLength(1);

    designOwner.undo(card.id);
    expect(params()).toMatchObject({ style: 'standard', base: { solid: false }, cutouts: [] });
  });

  it('makes the bin bigger and adds a pocket with the outline of a photo trace, in one card', async () => {
    const hook: [number, number][] = [
      [0, 0],
      [150, 0],
      [150, 30],
      [120, 30],
      [120, 10],
      [0, 10],
    ];
    keepPhotoOutlines(
      '3f9a2c',
      new Map([['t1', { units: 'mm', long: 150, slack: 0, points: hook }]])
    );

    const card = await prepared(
      call(
        [
          { path: 'style', value: 'solid' },
          { path: 'width', value: 5 },
        ],
        [{ path: 'new.1', value: { shape: 'path', trace: '3f9a2c.t1', x: 10, y: 10 } }]
      )
    );
    expect(card.settled).toBeUndefined();
    const result = await apply(card);

    expect(result).toMatchObject({
      outcome: 'applied',
      pockets: { added: 1, changed: 0, removed: 0 },
    });
    expect(params().width).toBe(5);
    expect(params().cutouts.at(-1)).toMatchObject({
      shape: 'path',
      x: 10,
      y: 10,
      width: 150,
      depth: 30,
    });
  });

  it('resizes the linked bins and adds the pockets, and one Undo reverts both histories', async () => {
    useDesignerStore
      .getState()
      .setParams({ style: 'solid', base: { ...params().base, solid: true } });
    useDesignerStore.setState({ history: { past: [], future: [] } });
    useLayoutStore.setState({
      layout: createTestLayout({
        bins: [
          createTestBin({
            id: binId('a'),
            width: gridUnits(2),
            depth: gridUnits(2),
            linkedDesignId: designId('d1'),
          }),
        ],
      }),
    });
    const card = await prepared(
      call([{ path: 'width', value: 3 }], [{ path: 'new.1', value: tape }])
    );
    expect((card.data as DesignCallData).plan).toMatchObject({ resize: 1 });
    expect(await apply(card)).toMatchObject({ resized: 1, pockets: { added: 1 } });
    expect(useLayoutStore.getState().layout.bins[0]).toMatchObject({ width: gridUnits(3) });
    expect(params().cutouts).toHaveLength(1);

    expect(designOwner.canUndo(card.id)).toBe(true);
    designOwner.undo(card.id);
    expect(params()).toMatchObject({ width: 2, cutouts: [] });
    expect(useLayoutStore.getState().layout.bins[0]).toMatchObject({ width: gridUnits(2) });
  });

  it('makes a new design with its pockets', async () => {
    const card = await prepared(
      call([{ path: 'style', value: 'solid' }], [{ path: 'new.1', value: tape }], {
        target: 'new',
        name: 'Tape tray',
      })
    );
    const result = await apply(card);
    expect(result).toEqual({
      outcome: 'applied',
      created: true,
      designId: new URLSearchParams(window.location.search).get('id'),
      resized: 0,
      unlinked: 0,
      pockets: { added: 1, changed: 0, removed: 0 },
      findings: [],
    });
    expect(formatProposeDesignChanges(result, 'Tape tray')).toContain('added 1');
  });

  it('refuses pockets on a bin that the settings leave without a solid floor', async () => {
    const card = await prepared(
      call([{ path: 'height', value: 7 }], [{ path: 'new.1', value: tape }])
    );
    expect(card.settled).toMatchObject({ outcome: 'refused', path: 'pockets' });
    expect(card.data).toBeNull();
  });

  it.each(['arrange.1', 'fit.1', 'applyFix.1', 'smooth.1'])(
    'leaves %s to its own pocket call',
    async (path) => {
      const card = await prepared(call([{ path: 'style', value: 'solid' }], [{ path, value: {} }]));
      expect(card.settled).toMatchObject({
        outcome: 'refused',
        path: `pockets.${path}`,
        reason: expect.stringContaining('propose_cutout_changes'),
      });
    }
  );

  it('names a pocket change that the pocket rules refuse by its place in pockets', async () => {
    const card = await prepared(
      call([{ path: 'style', value: 'solid' }], [{ path: 'nope.x', value: 4 }])
    );
    expect(card.settled).toMatchObject({ outcome: 'refused', path: 'pockets.nope.x' });
  });

  it('refuses at Apply when the pockets changed since the card, and writes nothing', async () => {
    const card = await prepared(
      call([{ path: 'style', value: 'solid' }], [{ path: 'new.1', value: tape }])
    );
    // A pocket drawn by hand while the card waited: the card no longer shows the floor.
    useDesignerStore.getState().setParams({
      style: 'solid',
      base: { ...params().base, solid: true },
      cutouts: [hand],
    });
    const before = params();
    expect(await apply(card)).toMatchObject({ outcome: 'refused', path: 'pockets' });
    expect(params()).toBe(before);
  });

  it('takes the room that a refused tool set names, with the same set, in one card', async () => {
    useDesignerStore
      .getState()
      .setParams({ style: 'solid', base: { ...params().base, solid: true } });
    const wrenches = {
      path: 'toolSet.1',
      value: { family: 'combinationWrench', units: 'metric', sizes: ['8', '10', '13', '17'] },
    };
    const alone = await prepareCutoutCall({
      id: 'toolu_alone',
      name: 'propose_cutout_changes',
      input: { summary: 'Add wrenches', set: [wrenches] },
    });
    const room = (alone?.settled as { room?: { path: string; value: unknown }[] } | undefined)
      ?.room;
    expect(room).toBeDefined();
    const card = await prepared(call(room ?? [], [wrenches]));
    expect(card.settled).toBeUndefined();
    const result = await apply(card);
    expect(result).toMatchObject({ outcome: 'applied', created: false });
    // Each wrench is a pocket, and the set adds more, such as its finger channel.
    expect((result as { pockets?: { added: number } }).pockets?.added).toBeGreaterThanOrEqual(4);
  });

  it('takes the room that a refused pocket of a traced tool names, with the same pocket, in one card', async () => {
    useDesignerStore
      .getState()
      .setParams({ style: 'solid', base: { ...params().base, solid: true } });
    const outline: [number, number][] = [
      [0, 0],
      [150, 0],
      [150, 30],
      [0, 30],
    ];
    keepPhotoOutlines(
      '3f9a2c',
      new Map([['t1', { units: 'mm', long: 150, slack: 0, points: outline }]])
    );
    const tool = { path: 'new.1', value: { shape: 'path', trace: '3f9a2c.t1', x: 10, y: 10 } };
    const alone = await prepareCutoutCall({
      id: 'toolu_tool',
      name: 'propose_cutout_changes',
      input: { summary: 'Add the tool', set: [tool] },
    });
    expect(alone?.settled).toMatchObject({
      outcome: 'refused',
      path: 'new.1',
      reason: expect.stringContaining('These changes put "new.1" past the floor. The bin needs'),
    });
    const room = (alone?.settled as { room?: { path: string; value: unknown }[] } | undefined)
      ?.room;
    expect(room).toBeDefined();

    const card = await prepared(call(room ?? [], [tool]));
    expect(card.settled).toBeUndefined();
    expect(await apply(card)).toMatchObject({
      outcome: 'applied',
      pockets: { added: 1, changed: 0, removed: 0 },
    });
    expect(params().width).toBeGreaterThan(2);
    expect(params().cutouts.at(-1)).toMatchObject({ shape: 'path', x: 10, y: 10, width: 150 });
  });

  it('adds a knife slot and turns on the handle rest in one card, and the rest has a plan', async () => {
    const paring = {
      shape: 'knifeSlot',
      preset: 'paring',
      handleSide: 'end',
      rotation: 90,
      x: 0,
      y: 48.35,
    };
    const card = await prepared(
      call(
        [
          { path: 'style', value: 'solid' },
          { path: 'depth', value: 3 },
          { path: 'height', value: 10 },
          { path: 'knifeRest.enabled', value: true },
        ],
        [{ path: 'new.1', value: paring }]
      )
    );
    expect(card.settled).toBeUndefined();

    previewDesignCall(card);
    const proposal = useDesignPreviewStore.getState().session?.proposal;
    expect(proposal?.cutouts.at(-1)).toMatchObject({
      shape: 'knifeSlot',
      knife: { openEnd: 'end' },
    });
    expect(proposal && planKnifeRest(proposal)).toMatchObject({ side: 'front' });

    expect(await apply(card)).toMatchObject({ outcome: 'applied', pockets: { added: 1 } });
    expect(params().knifeRest).toMatchObject({ enabled: true });
    expect(planKnifeRest(params())).toMatchObject({ side: 'front' });
  });

  it.each(KNIFE_PRESET_IDS)('names the slot that the %s preset cuts in the pocket text', (id) => {
    const slot = knifeSlotCutout({
      id: 'k',
      presetId: id,
      handleSide: 'end',
      x: 0,
      y: 0,
      quarterTurns: 0,
    });
    expect(KNIFE_SLOT_TEXT).toContain(`${id} ${slot?.width} x ${slot?.depth} x ${slot?.cutDepth}`);
  });

  it('clears an open preview only, so an applied one holds until its build lands', async () => {
    const card = await prepared(
      call([{ path: 'style', value: 'solid' }], [{ path: 'new.1', value: tape }])
    );
    previewDesignCall(card);
    const open = useDesignPreviewStore.getState().session;
    if (open === null) throw new Error('no preview');
    useDesignPreviewStore.setState({ session: { ...open, phase: 'applied' } });
    clearDesignCallPreview();
    expect(useDesignPreviewStore.getState().session?.phase).toBe('applied');
    useDesignPreviewStore.setState({ session: open });
    clearDesignCallPreview();
    expect(useDesignPreviewStore.getState().session).toBeNull();
  });

  it('ends the ghosts on a clear', async () => {
    const card = await prepared(
      call([{ path: 'style', value: 'solid' }], [{ path: 'new.1', value: tape }])
    );
    previewDesignCall(card);
    expect(useGhostPockets.getState().ghosts).not.toBeNull();
    clearDesignCallPreview();
    expect(useGhostPockets.getState().ghosts).toBeNull();
  });
});

describe('a design change with raised shapes', () => {
  const peg = { shape: 'circle', x: 20, y: 20, width: 10, depth: 10, height: 50 };
  const wall = { shape: 'rectangle', x: 40, y: 2, width: 2, depth: 30, height: 8 };
  const withRaised = (
    set: { path: string; value: unknown }[],
    raised: { path: string; value: unknown }[],
    extra: object = {}
  ): BrowserCall => ({
    id: `toolu_${++seq}`,
    name: 'propose_design_changes',
    input: { summary: 'Add pegs', target: 'open', set, raised, ...extra },
  });
  const shapes = (): readonly Cutout[] => params().raisedShapes ?? [];

  it('makes the bin taller and stands the shapes in it, in one card, one Apply and one Undo', async () => {
    // 50 mm is more than this bin holds before the change makes it taller.
    const low = await prepared(withRaised([], [{ path: 'new.1', value: peg }]));
    expect(low.settled).toMatchObject({ outcome: 'refused', path: 'raised.new.1' });

    const card = await prepared(
      withRaised(
        [{ path: 'height', value: 10 }],
        [
          { path: 'new.1', value: peg },
          { path: 'new.2', value: wall },
        ]
      )
    );
    expect(card.settled).toBeUndefined();
    const data = card.data as DesignCallData;
    expect(data.changes.map((change) => change.path)).toContain('height');

    previewDesignCall(card);
    const ghosts = useGhostPockets.getState().ghosts;
    expect(ghosts?.target).toBe('raised');
    const ids = ghosts?.added.map((shape) => shape.id);
    expect(data.pocketChanges?.map((change) => change.path)).toEqual(
      ids?.map((id) => `raisedShapes.${id}`)
    );

    expect(await apply(card)).toMatchObject({
      outcome: 'applied',
      raised: { added: 2, changed: 0, removed: 0 },
    });
    expect(params().height).toBe(10);
    expect(shapes().map((shape) => shape.id)).toEqual(ids);
    expect(useDesignerStore.getState().history.past).toHaveLength(1);

    designOwner.undo(card.id);
    expect(params().height).toBe(6);
    expect(shapes()).toEqual([]);
  });

  it('sets the compartments and stands a short wall in the same card', async () => {
    const card = await prepared(
      withRaised([], [{ path: 'new.1', value: wall }], {
        compartmentSizes: { columns: [null, null], rows: [null] },
      })
    );
    expect(card.settled).toBeUndefined();
    expect(await apply(card)).toMatchObject({ outcome: 'applied', raised: { added: 1 } });
    expect(params().compartments.cols).toBe(2);
    expect(shapes()).toHaveLength(1);
  });

  it('makes a new design with its raised shapes', async () => {
    const card = await prepared(
      withRaised([{ path: 'height', value: 10 }], [{ path: 'new.1', value: peg }], {
        target: 'new',
        name: 'Peg bin',
      })
    );
    expect((card.data as DesignCallData).pocketChanges).toHaveLength(1);
    expect(await apply(card)).toMatchObject({ created: true, raised: { added: 1 } });
  });

  it('refuses them on a bin that the settings make solid', async () => {
    const card = await prepared(
      withRaised([{ path: 'style', value: 'solid' }], [{ path: 'new.1', value: wall }])
    );
    expect(card.settled).toMatchObject({ outcome: 'refused', path: 'raised' });
  });

  it('refuses at Apply when the raised shapes changed since the card, and writes nothing', async () => {
    useDesignerStore.getState().setParams({ raisedShapes: [{ ...hand, id: 'p1' }] });
    const card = await prepared(
      withRaised([{ path: 'height', value: 10 }], [{ path: 'p1.height', value: 20 }])
    );
    expect(card.settled).toBeUndefined();
    useDesignerStore.getState().setParams({ raisedShapes: [{ ...hand, id: 'p1', x: 9 }] });
    expect(await apply(card)).toMatchObject({ outcome: 'refused', path: 'raised' });
    expect(params().height).toBe(6);
    expect(shapes()[0]).toMatchObject({ x: 9, cutDepth: 5 });
  });
});

describe('the checks of a design change with pockets', () => {
  const near = { shape: 'rectangle' as const, x: 12.5, y: 2, width: 10, depth: 10, cutDepth: 5 };
  const far = { shape: 'rectangle', x: 40, y: 40, width: 10, depth: 10, cutDepth: 5 };
  const thin = (added: boolean) => expect.objectContaining({ code: 'pocketThinWall', added });

  beforeEach(() => {
    useDesignerStore.getState().setParams({
      style: 'solid',
      base: { ...params().base, solid: true },
      cutouts: [hand],
    });
  });

  it('marks the thin plastic that a new pocket makes, and keeps it in the applied data', async () => {
    const card = await prepared(
      call([{ path: 'height', value: 7 }], [{ path: 'new.1', value: near }])
    );
    expect((card.data as DesignCallData).findings).toEqual([thin(true)]);
    expect(await apply(card)).toMatchObject({ outcome: 'applied', findings: [thin(true)] });
  });

  it('marks none of the findings that the live design has already', async () => {
    useDesignerStore.getState().setParams({ cutouts: [hand, { ...hand, ...near, id: 'b' }] });
    const card = await prepared(
      call([{ path: 'height', value: 7 }], [{ path: 'new.1', value: far }])
    );
    expect((card.data as DesignCallData).findings).toEqual([thin(false)]);
    expect(await apply(card)).toMatchObject({ findings: [thin(false)] });
  });

  it('marks each finding of a new design as added', async () => {
    useDesignerStore.getState().setParams({ cutouts: [hand, { ...hand, ...near, id: 'b' }] });
    const card = await prepared(
      call(
        [{ path: 'style', value: 'solid' }],
        [
          { path: 'new.1', value: { ...near, x: 2 } },
          { path: 'new.2', value: near },
        ],
        { target: 'new', name: 'Thin tray' }
      )
    );
    expect((card.data as DesignCallData).findings).toEqual([thin(true)]);
    expect(await apply(card)).toMatchObject({ created: true, findings: [thin(true)] });
  });
});
