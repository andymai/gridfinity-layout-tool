import { beforeEach, describe, expect, it } from 'vitest';
import type { BrowserCall } from '@/agent/client/session';
import { isOk } from '@/core/result';
import type { DesignId } from '@/core/types';
import { exportDataOf } from '@/features/ask-ai/utils/exportCalls';
import { deleteDesign, saveDesign, useDesignerStore } from '@/features/bin-designer';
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

describe('the export of saved designs from a chat', () => {
  beforeEach(async () => {
    resetAllStores();
    useDesignerStore.getState().closeBatchExport();
    closeDesignerDb();
    await deleteDb('gridfinity-designer-v1');
  });

  it("opens the export window with the card's designs and format", async () => {
    const ids = [await savedDesign('Pegs'), await savedDesign('Whisks')];
    const card = await prepareDesignsExportCall(
      call({ kind: 'designs', designIds: ids, format: '3mf' })
    );
    expect(card.settled).toBeUndefined();
    expect(exportDataOf(card)?.export).toMatchObject({ designs: 2, skipped: 0, format: '3mf' });
    expect(await applyDesignsExportCall(card)).toEqual({
      outcome: 'opened',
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

  it('opens nothing after a Stop', async () => {
    const ids = [await savedDesign('Pegs')];
    const card = await prepareDesignsExportCall(call({ kind: 'designs', designIds: ids }));
    const stop = new AbortController();
    stop.abort();
    await expect(applyDesignsExportCall(card, stop.signal)).rejects.toThrow();
    expect(useDesignerStore.getState().ui.batchExport).toBeNull();
  });
});
