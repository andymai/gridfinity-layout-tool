import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useSettingsStore } from '@/core/store/settings';
import type { DesignCallData } from '@/features/ask-ai/utils/designCalls';
import { useDesignerStore, useGhostPockets } from '@/features/bin-designer';
import { closeDesignerDb } from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import type { Cutout } from '@/features/bin-designer/types';
import type * as BinDesignChecks from '@/features/bin-designer/utils/binDesignChecks';
import { resetAllStores } from '@/test/testUtils';
import {
  applyCutoutCall,
  clearCutoutCallPreview,
  prepareCutoutCall,
  previewCutoutCall,
} from './cutoutChanges';
import { designOwner } from './designerChanges';
import { hostBuilds } from '@/features/bin-designer/utils/buildHost';
import { waitForAppliedBuild } from './appliedBuild';
import { offFloorIds } from '@/features/bin-designer/components/panel/CutoutsSection/packIntoBin';
import { cutoutInterior } from '@/shared/utils/binDimensions';

const checks = vi.hoisted(() => ({ fail: false }));
vi.mock('@/features/bin-designer/utils/binDesignChecks', async (importOriginal) => {
  const real = await importOriginal<typeof BinDesignChecks>();
  return {
    ...real,
    checkBinDesignMembers: (...args: Parameters<typeof real.checkBinDesignMembers>) => {
      if (checks.fail) throw new Error('check failed');
      return real.checkBinDesignMembers(...args);
    },
  };
});

let seq = 0;
const call = (set: { path: string; value: unknown }[]): BrowserCall => ({
  id: `toolu_${++seq}`,
  name: 'propose_cutout_changes',
  input: { summary: 'Add a pocket', set },
});

async function prepared(browser: BrowserCall): Promise<PreparedCall> {
  const result = await prepareCutoutCall(browser);
  if (result === null) throw new Error('not a pocket call');
  return result;
}

const cutouts = (): Cutout[] => useDesignerStore.getState().params.cutouts;
const added = { shape: 'rectangle', x: 30, y: 2, width: 10, depth: 8 };

beforeEach(async () => {
  checks.fail = false;
  resetAllStores();
  useHistoryStore.getState().clear();
  closeDesignerDb();
  await new Promise<void>((resolve) => {
    const req = indexedDB.deleteDatabase('gridfinity-designer-v1');
    req.onsuccess = req.onerror = req.onblocked = () => resolve();
  });
  const params = useDesignerStore.getState().params;
  useDesignerStore.setState({ currentDesignId: 'd1', designName: 'Tray', itemKind: 'bin' });
  useDesignerStore.getState().setParams({
    style: 'solid',
    base: { ...params.base, solid: true },
    cutouts: [
      {
        id: 'p1',
        shape: 'rectangle',
        x: 2,
        y: 2,
        width: 20,
        depth: 10,
        cutDepth: 5,
        rotation: 0,
        cornerRadius: 0,
        label: '',
        groupId: null,
      },
    ],
  });
  useDesignerStore.setState({ history: { past: [], future: [] } });
});

describe('pocket changes on the open design', () => {
  it('lists the thin plastic of a small arrange gap as an added finding, at the nozzle of the print settings', async () => {
    const [p1] = cutouts();
    if (p1 === undefined) throw new Error('no pocket');
    useDesignerStore.getState().setParams({ cutouts: [p1, { ...p1, id: 'p2', x: 40 }] });
    const pack = () => prepared(call([{ path: 'arrange.1', value: { gap: 1 } }]));
    const data = (await pack()).data as DesignCallData;
    expect(data).not.toHaveProperty('thinMm');
    expect(data.findings).toContainEqual(
      expect.objectContaining({
        code: 'pocketThinWall',
        mm: expect.closeTo(1, 6),
        added: true,
      })
    );
    const { printSettings } = useSettingsStore.getState().settings;
    useSettingsStore
      .getState()
      .updateSetting('printSettings', { ...printSettings, nozzleSizeMm: 0.6 });
    expect((await pack()).settled).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('under the 1.2 mm that prints well'),
    });
  });

  it('says how to place a round pocket that a larger diameter puts past the left wall', async () => {
    const [p1] = cutouts();
    if (p1 === undefined) throw new Error('no pocket');
    const disc = { ...p1, shape: 'circle' as const, width: 20, depth: 20, x: 0.5, y: 10 };
    useDesignerStore.getState().setParams({ cutouts: [disc] });
    const settled = async (set: { path: string; value: unknown }[]) =>
      (await prepared(call(set))).settled;
    expect(await settled([{ path: 'p1.width', value: 24 }])).toMatchObject({
      outcome: 'refused',
      path: 'p1.width',
      reason: expect.stringContaining(
        'give x and y values that keep the whole pocket on the floor'
      ),
    });
    expect(await settled([{ path: 'p1.width', value: 90 }])).toMatchObject({
      outcome: 'refused',
      path: 'p1.width',
      reason: expect.stringMatching(/At 3 x 3 grid units, which holds them.*give x and y values/),
    });
    const placed = [
      { path: 'p1.width', value: 24 },
      { path: 'p1.x', value: 0.5 },
    ];
    expect((await prepared(call(placed))).data).toMatchObject({ tool: 'design', pockets: true });
  });

  it('shows the change as ghosts, and applies it as one undo step under the ids the card showed', async () => {
    const card = await prepared(
      call([
        { path: 'new.1', value: added },
        { path: 'p1.x', value: 4 },
      ])
    );
    const data = card.data as DesignCallData;
    expect(data).toMatchObject({ tool: 'design', pockets: true, designId: 'd1' });
    previewCutoutCall(card);
    const ghosts = useGhostPockets.getState().ghosts;
    expect(ghosts?.moved.map((c) => [c.id, c.x])).toEqual([['p1', 4]]);
    const newId = ghosts?.added[0]?.id;
    expect(newId).toBeDefined();
    expect(useDesignPreviewStore.getState().session?.phase).toBe('open');

    expect(await applyCutoutCall(card, true)).toEqual({
      outcome: 'applied',
      added: 1,
      changed: 1,
      removed: 0,
      findings: [],
    });
    const unhost = hostBuilds();
    try {
      const { generation } = useDesignerStore.getState();
      useDesignerStore.setState({
        generation: { ...generation, status: 'complete', builtEpoch: generation.epoch },
      });
      const build = await waitForAppliedBuild(card.id, new AbortController().signal);
      expect(build).toMatchObject({ state: 'built' });
    } finally {
      unhost();
    }
    // The card can show again before the answer comes; it previews nothing new.
    previewCutoutCall(card);
    expect(useGhostPockets.getState().ghosts).toBeNull();
    expect(cutouts().map((c) => c.id)).toEqual(['p1', newId]);
    expect(useGhostPockets.getState().ghosts).toBeNull();
    expect(designOwner.canUndo(card.id)).toBe(true);
    designOwner.undo(card.id);
    expect(cutouts().map((c) => [c.id, c.x])).toEqual([['p1', 2]]);
  });

  it('ends the ghosts with the preview, and on a clear', async () => {
    const card = await prepared(call([{ path: 'p1', value: null }]));
    previewCutoutCall(card);
    expect(useGhostPockets.getState().ghosts?.removed).toEqual(['p1']);
    clearCutoutCallPreview();
    expect(useGhostPockets.getState().ghosts).toBeNull();
    previewCutoutCall(card);
    // A hand edit ends the design preview, and the ghosts go with it.
    useDesignerStore.getState().updateCutout('p1', { label: 'Hand' });
    expect(useGhostPockets.getState().ghosts).toBeNull();
    previewCutoutCall(card);
    useDesignerStore.getState().undo();
    expect(useGhostPockets.getState().ghosts).toBeNull();
  });

  it('refuses at Apply when the pockets changed since the card, and writes nothing', async () => {
    const card = await prepared(call([{ path: 'p1.x', value: 6 }]));
    useDesignerStore.getState().updateCutout('p1', { width: 15 });
    const before = useDesignerStore.getState().params;
    expect(await applyCutoutCall(card)).toMatchObject({ outcome: 'refused', path: null });
    expect(useDesignerStore.getState().params).toBe(before);
  });

  it('refuses at once on a bin that is not solid, and on another design at Apply', async () => {
    const params = useDesignerStore.getState().params;
    useDesignerStore.getState().setParams({ base: { ...params.base, solid: false } });
    expect(await prepared(call([{ path: 'p1.x', value: 6 }]))).toMatchObject({
      settled: { outcome: 'refused', reason: expect.stringContaining('not a solid bin') },
    });
    useDesignerStore.getState().setParams({ base: { ...params.base, solid: true } });
    const card = await prepared(call([{ path: 'p1.x', value: 6 }]));
    useDesignerStore.getState().setParams({ base: { ...params.base, solid: false } });
    expect(await applyCutoutCall(card)).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('not a solid bin'),
    });
    useDesignerStore.getState().setParams({ base: { ...params.base, solid: true } });
    useDesignerStore.setState({ currentDesignId: 'd2' });
    expect(await applyCutoutCall(card)).toMatchObject({ outcome: 'refused' });
  });

  it('moves no pocket when Stop comes before the write', async () => {
    const card = await prepared(call([{ path: 'p1.x', value: 6 }]));
    const before = useDesignerStore.getState().params;
    await expect(applyCutoutCall(card, true, AbortSignal.abort())).rejects.toThrow();
    expect(useDesignerStore.getState().params).toBe(before);
  });
});

describe('the checks of a pocket change', () => {
  const thin = { shape: 'rectangle' as const, x: 22.5, y: 2, width: 10, depth: 10 };

  it('checks the proposed design, and marks what the live design lacks', async () => {
    const card = await prepared(call([{ path: 'new.1', value: thin }]));
    expect((card.data as DesignCallData).findings).toEqual([
      expect.objectContaining({ code: 'pocketThinWall', added: true }),
    ]);
    expect(await applyCutoutCall(card)).toMatchObject({
      outcome: 'applied',
      findings: [expect.objectContaining({ code: 'pocketThinWall', added: true })],
    });
  });

  it('does not mark a finding that the live design has already', async () => {
    const [p1] = cutouts();
    if (p1 === undefined) throw new Error('no pocket');
    useDesignerStore.getState().setParams({ cutouts: [p1, { ...p1, ...thin, id: 'p2' }] });
    const card = await prepared(call([{ path: 'p1.label', value: 'Bits' }]));
    expect((card.data as DesignCallData).findings).toEqual([
      expect.objectContaining({ code: 'pocketThinWall', added: false }),
    ]);
    expect(await applyCutoutCall(card)).toMatchObject({
      findings: [expect.objectContaining({ code: 'pocketThinWall', added: false })],
    });
  });

  it('gives checksFailed, never an empty list, when the checks throw', async () => {
    checks.fail = true;
    const card = await prepared(call([{ path: 'new.1', value: thin }]));
    expect(card.data).toMatchObject({ checksFailed: true });
    expect(card.data).not.toHaveProperty('findings');
    const applied = await applyCutoutCall(card);
    expect(applied).toMatchObject({ outcome: 'applied', checksFailed: true });
    expect(applied).not.toHaveProperty('findings');
  });
});

describe('a fit that moves nothing', () => {
  it('shows its smaller bin, and Apply names it without a write or an undo step', async () => {
    // p1 already sits where the packing puts it, in a bin larger than it needs.
    useDesignerStore.getState().setParams({ width: 4, depth: 4 });
    const packed = await prepared(call([{ path: 'fit.1', value: {} }]));
    const before = useDesignerStore.getState().params;
    const steps = useDesignerStore.getState().history.past.length;
    expect(packed.data).not.toBeNull();
    expect(packed.settled).toBeUndefined();
    const result = await applyCutoutCall(packed);
    expect(result).toMatchObject({ outcome: 'applied', added: 0, changed: 0, removed: 0 });
    expect(result).toHaveProperty('room');
    expect(useDesignerStore.getState().params).toBe(before);
    expect(useDesignerStore.getState().history.past).toHaveLength(steps);
  });

  it('says that the bin is already the smallest when the fit finds its own size', async () => {
    useDesignerStore.getState().setParams({ width: 4, depth: 4 });
    const packed = await prepared(call([{ path: 'fit.1', value: {} }]));
    const room = ((await applyCutoutCall(packed)) as { room?: { path: string; value: number }[] })
      .room;
    const size = (path: string): number | undefined =>
      room?.find((change) => change.path === path)?.value;
    expect(size('width')).toBeDefined();
    useDesignerStore.getState().setParams({ width: size('width'), depth: size('depth') });
    const again = await prepared(call([{ path: 'fit.1', value: {} }]));
    expect(again.settled).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('the bin is already the smallest that holds them'),
    });
  });

  it('ends its preview at Apply, as a write would', async () => {
    useDesignerStore.getState().setParams({ width: 4, depth: 4 });
    const packed = await prepared(call([{ path: 'fit.1', value: {} }]));
    previewCutoutCall(packed);
    expect(useDesignPreviewStore.getState().session?.phase).toBe('open');
    await applyCutoutCall(packed);
    expect(useDesignPreviewStore.getState().session?.phase).not.toBe('open');
    expect(useGhostPockets.getState().ghosts).toBeNull();
  });

  it('refuses when the smaller bin changed since the card showed it', async () => {
    useDesignerStore.getState().setParams({ width: 4, depth: 4 });
    const packed = await prepared(call([{ path: 'fit.1', value: {} }]));
    useDesignerStore.getState().updateCutout('p1', { width: 40 });
    expect(await applyCutoutCall(packed)).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('changed since the card'),
    });
  });
});

describe('a turned pocket', () => {
  // A cradle runs its arc across its width, so a long one lies along x only when turned.
  const turned = (width: number, depth: number) => {
    useDesignerStore.getState().setParams({ width: 5, depth: 2, cutouts: [] });
    const { innerW, innerD } = cutoutInterior(useDesignerStore.getState().params);
    return {
      shape: 'rectangle' as const,
      x: innerW / 2 - width / 2,
      y: innerD / 2 - depth / 2,
      width,
      depth,
      rotation: 90,
      cradle: true,
    };
  };

  it('takes a corner below the floor when the turned pocket lies on the floor', async () => {
    const pocket = turned(30, 150);
    expect(pocket.y).toBeLessThan(0);
    const card = await prepared(call([{ path: 'new.1', value: pocket }]));
    expect(card.settled).toBeUndefined();
    expect(await applyCutoutCall(card, true)).toMatchObject({ outcome: 'applied', added: 1 });
    expect(cutouts()).toEqual([expect.objectContaining({ rotation: 90, y: pocket.y })]);
    expect(offFloorIds(useDesignerStore.getState().params).size).toBe(0);
  });

  it('moves a turned pocket to such a corner by a field', async () => {
    const pocket = turned(30, 150);
    useDesignerStore.getState().setParams({
      cutouts: [{ ...pocket, id: 'c1', cutDepth: 5, cornerRadius: 0, label: '', groupId: null }],
    });
    const card = await prepared(call([{ path: 'c1.y', value: pocket.y - 1 }]));
    expect(card.settled).toBeUndefined();
  });

  it('refuses a corner below the floor when the pocket is not turned', async () => {
    const pocket = { ...turned(30, 150), rotation: 0 };
    const card = await prepared(call([{ path: 'new.1', value: pocket }]));
    expect(card.settled).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('would start off the floor'),
    });
  });
});
