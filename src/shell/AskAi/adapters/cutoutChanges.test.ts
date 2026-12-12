import { beforeEach, describe, expect, it } from 'vitest';
import type { BrowserCall, PreparedCall } from '@/agent/client/session';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useSettingsStore } from '@/core/store/settings';
import type { DesignCallData } from '@/features/ask-ai/utils/designCalls';
import { useDesignerStore, useGhostPockets } from '@/features/bin-designer';
import { closeDesignerDb } from '@/features/bin-designer/storage/DesignerStorage';
import { useDesignPreviewStore } from '@/features/bin-designer/store/designPreview';
import type { Cutout } from '@/features/bin-designer/types';
import { resetAllStores } from '@/test/testUtils';
import {
  applyCutoutCall,
  clearCutoutCallPreview,
  prepareCutoutCall,
  previewCutoutCall,
} from './cutoutChanges';
import { designOwner } from './designerChanges';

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
  it('gives the card the thinnest plastic of a small arrange gap, at the nozzle of the print settings', async () => {
    const [p1] = cutouts();
    if (p1 === undefined) throw new Error('no pocket');
    useDesignerStore.getState().setParams({ cutouts: [p1, { ...p1, id: 'p2', x: 40 }] });
    const pack = () => prepared(call([{ path: 'arrange.1', value: { gap: 1 } }]));
    expect((await pack()).data).toMatchObject({ thinMm: expect.closeTo(1, 6) });
    const { printSettings } = useSettingsStore.getState().settings;
    useSettingsStore
      .getState()
      .updateSetting('printSettings', { ...printSettings, nozzleSizeMm: 0.6 });
    expect((await pack()).settled).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('under the 1.2 mm that prints well'),
    });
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

    expect(applyCutoutCall(card)).toEqual({ outcome: 'applied', added: 1, changed: 1, removed: 0 });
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
    expect(applyCutoutCall(card)).toMatchObject({ outcome: 'refused', path: null });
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
    expect(applyCutoutCall(card)).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('not a solid bin'),
    });
    useDesignerStore.getState().setParams({ base: { ...params.base, solid: true } });
    useDesignerStore.setState({ currentDesignId: 'd2' });
    expect(applyCutoutCall(card)).toMatchObject({ outcome: 'refused' });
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
    const result = applyCutoutCall(packed);
    expect(result).toMatchObject({ outcome: 'applied', added: 0, changed: 0, removed: 0 });
    expect(result).toHaveProperty('room');
    expect(useDesignerStore.getState().params).toBe(before);
    expect(useDesignerStore.getState().history.past).toHaveLength(steps);
  });

  it('ends its preview at Apply, as a write would', async () => {
    useDesignerStore.getState().setParams({ width: 4, depth: 4 });
    const packed = await prepared(call([{ path: 'fit.1', value: {} }]));
    previewCutoutCall(packed);
    expect(useDesignPreviewStore.getState().session?.phase).toBe('open');
    applyCutoutCall(packed);
    expect(useDesignPreviewStore.getState().session?.phase).not.toBe('open');
    expect(useGhostPockets.getState().ghosts).toBeNull();
  });

  it('refuses when the smaller bin changed since the card showed it', async () => {
    useDesignerStore.getState().setParams({ width: 4, depth: 4 });
    const packed = await prepared(call([{ path: 'fit.1', value: {} }]));
    useDesignerStore.getState().updateCutout('p1', { width: 40 });
    expect(applyCutoutCall(packed)).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('changed since the card'),
    });
  });
});
