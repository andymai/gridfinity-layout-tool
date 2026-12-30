import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { BrowserCall } from '@/agent/client/session';
import { isOk } from '@/core/result';
import type { DesignId } from '@/core/types';
import { exportDataOf } from '@/features/ask-ai/utils/exportCalls';
import {
  deleteDesign,
  saveDesign,
  updateDesignParams,
  useDesignerStore,
} from '@/features/bin-designer';
import type { BinParams } from '@/features/bin-designer';
import {
  _resetDesignSaveGate,
  registerOpenDesignFlush,
  trackDesignWrite,
} from '@/features/bin-designer/hooks/designSaveGate';
import { closeDesignerDb } from '@/features/bin-designer/storage/DesignerStorage';
import { resetAllStores } from '@/test/testUtils';
import { applyDesignsExportCall, prepareDesignsExportCall } from './designsExport';

function deleteDb(name: string): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

async function savedDesign(name: string): Promise<DesignId> {
  const saved = await saveDesign({
    name,
    params: useDesignerStore.getState().params,
    thumbnail: null,
    exportFileNameConfig: null,
  });
  if (!isOk(saved)) throw new Error('no design');
  return saved.value.id;
}

const call = (input: unknown): BrowserCall => ({ id: 'toolu_1', name: 'open_export', input });

// A STEP export leaves out a design with a mesh pocket.
const withMeshPocket = (params: BinParams): BinParams => ({
  ...params,
  cutouts: [
    {
      id: 'c1',
      shape: 'mesh',
      meshId: 'm1',
      x: 5,
      y: 5,
      width: 20,
      depth: 10,
      cutDepth: 5,
      rotation: 0,
      cornerRadius: 0,
      label: '',
      groupId: null,
    },
  ],
  meshAssets: {
    m1: {
      name: 'wrench',
      hash: '8'.repeat(64),
      triangleCount: 1,
      sizeMm: { x: 20, y: 10, z: 5 },
      bytes: 1,
    },
  },
});

/** An edit of the open design that the designer has yet to write, as autosave holds one. */
function editWaitsToSave(write: () => Promise<boolean>): void {
  let held = true;
  registerOpenDesignFlush(() => {
    if (!held) return;
    held = false;
    trackDesignWrite(write());
  });
}

describe('the export of saved designs from a chat', () => {
  beforeEach(async () => {
    resetAllStores();
    useDesignerStore.getState().closeBatchExport();
    closeDesignerDb();
    await deleteDb('gridfinity-designer-v1');
  });
  afterEach(() => _resetDesignSaveGate());

  it("opens the export window with the card's designs and format", async () => {
    const ids = [await savedDesign('Pegs'), await savedDesign('Whisks')];
    const card = await prepareDesignsExportCall(
      call({ kind: 'designs', designIds: ids, format: '3mf' })
    );
    expect(card.settled).toBeUndefined();
    expect(exportDataOf(card)?.export).toMatchObject({ designs: 2, skipped: 0, format: '3mf' });
    expect(await applyDesignsExportCall(card)).toEqual({
      outcome: 'opened',
      button: 'header',
      kind: 'designs',
      name: '',
      format: '3mf',
      split: null,
      designs: 2,
      skipped: 0,
    });
    expect(useDesignerStore.getState().ui.batchExport).toEqual({ designIds: ids, format: '3mf' });
  });

  it('starts at the format that the designs last used', async () => {
    const id = await savedDesign('Pegs');
    const card = await prepareDesignsExportCall(call({ kind: 'designs', designIds: [id] }));
    expect(exportDataOf(card)?.export).toMatchObject({ format: 'stl' });
  });

  it('refuses an id that the device does not hold', async () => {
    const card = await prepareDesignsExportCall(call({ kind: 'designs', designIds: ['gone'] }));
    expect(card.settled).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('no saved design with the id "gone"'),
    });
  });

  it('opens nothing when a design of the card is gone at the button', async () => {
    const ids = [await savedDesign('Pegs'), await savedDesign('Whisks')];
    const card = await prepareDesignsExportCall(call({ kind: 'designs', designIds: ids }));
    await deleteDesign(ids[1]);
    expect(await applyDesignsExportCall(card)).toMatchObject({ outcome: 'refused' });
    expect(useDesignerStore.getState().ui.batchExport).toBeNull();
  });

  it('reads the designs after the edits that wait to save', async () => {
    const ids = [await savedDesign('Pegs'), await savedDesign('Whisks')];
    const params = useDesignerStore.getState().params;
    editWaitsToSave(async () => isOk(await updateDesignParams(ids[0], withMeshPocket(params))));
    const card = await prepareDesignsExportCall(
      call({ kind: 'designs', designIds: ids, format: 'step' })
    );
    expect(exportDataOf(card)?.export).toMatchObject({ designs: 1, skipped: 1 });
  });

  it('opens nothing when an edit that waits to save leaves a design of the card out', async () => {
    const ids = [await savedDesign('Pegs'), await savedDesign('Whisks')];
    const card = await prepareDesignsExportCall(
      call({ kind: 'designs', designIds: ids, format: 'step' })
    );
    const params = useDesignerStore.getState().params;
    editWaitsToSave(async () => isOk(await updateDesignParams(ids[0], withMeshPocket(params))));
    expect(await applyDesignsExportCall(card)).toMatchObject({ outcome: 'refused' });
    expect(useDesignerStore.getState().ui.batchExport).toBeNull();
  });

  it('refuses when an edit of the open design does not save', async () => {
    const ids = [await savedDesign('Pegs')];
    editWaitsToSave(() => Promise.resolve(false));
    const card = await prepareDesignsExportCall(call({ kind: 'designs', designIds: ids }));
    expect(card.settled).toMatchObject({
      outcome: 'refused',
      reason: expect.stringContaining('did not save'),
    });
  });

  it('opens nothing after a Stop', async () => {
    const ids = [await savedDesign('Pegs')];
    const card = await prepareDesignsExportCall(call({ kind: 'designs', designIds: ids }));
    const stop = new AbortController();
    stop.abort();
    await expect(applyDesignsExportCall(card, stop.signal)).rejects.toThrow();
    expect(useDesignerStore.getState().ui.batchExport).toBeNull();
  });
});
