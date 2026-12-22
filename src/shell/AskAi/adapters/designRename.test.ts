import { beforeEach, describe, expect, it, vi } from 'vitest';
import { isOk } from '@/core/result';
import { designId } from '@/core/types';
import { saveDesign, useDesignerStore } from '@/features/bin-designer';
import { closeDesignerDb, loadDesign } from '@/features/bin-designer/storage/DesignerStorage';
import { loadRegistry, upsertRegistryEntry } from '@/features/bin-designer/store/customBinRegistry';
import { resetAllStores } from '@/test/testUtils';
import { designRenamer } from './designRename';

function deleteDb(name: string): Promise<void> {
  return new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(name);
    req.onsuccess = () => resolve();
    req.onerror = () => resolve();
    req.onblocked = () => resolve();
  });
}

async function savedDesign(name: string): Promise<string> {
  const saved = await saveDesign({
    name,
    params: useDesignerStore.getState().params,
    thumbnail: null,
    exportFileNameConfig: null,
  });
  if (!isOk(saved)) throw new Error('no design');
  upsertRegistryEntry({
    id: saved.value.id,
    name,
    width: 2,
    depth: 1,
    height: 6,
    updatedAt: '2026-01-01T00:00:00.000Z',
  });
  return saved.value.id;
}

describe('designRenamer', () => {
  beforeEach(async () => {
    resetAllStores();
    localStorage.clear();
    closeDesignerDb();
    await deleteDb('gridfinity-designer-v1');
  });

  it('renames the saved design, its registry entry and the open designer, as the design list does', async () => {
    const id = await savedDesign('Vice Grips');
    useDesignerStore.setState({ currentDesignId: designId(id), designName: 'Vice Grips' });
    const listener = vi.fn();
    const stop = designRenamer.subscribe(listener);
    const renamed = await designRenamer.rename(id, 'Vice Grips 5', 'Vice Grips');
    stop();
    expect(isOk(renamed) && renamed.value).toBe(true);
    const loaded = await loadDesign(designId(id));
    expect(isOk(loaded) && loaded.value.name).toBe('Vice Grips 5');
    expect(designRenamer.nameOf(id)).toBe('Vice Grips 5');
    expect(useDesignerStore.getState().designName).toBe('Vice Grips 5');
    expect(listener).toHaveBeenCalled();
  });

  it('adds a design that the registry does not hold, so its new name reads back', async () => {
    const saved = await saveDesign({
      name: 'Copy of Vice Grips',
      params: useDesignerStore.getState().params,
      thumbnail: null,
      exportFileNameConfig: null,
    });
    if (!isOk(saved)) throw new Error('no design');
    const id = saved.value.id;
    expect(designRenamer.nameOf(id)).toBeNull();
    expect(isOk(await designRenamer.rename(id, 'Hex keys', 'Copy of Vice Grips'))).toBe(true);
    expect(designRenamer.nameOf(id)).toBe('Hex keys');
  });

  it('leaves the open designer alone when it shows another design', async () => {
    const id = await savedDesign('Vice Grips');
    useDesignerStore.setState({ currentDesignId: designId('other'), designName: 'Other' });
    await designRenamer.rename(id, 'Vice Grips 5', 'Vice Grips');
    expect(useDesignerStore.getState().designName).toBe('Other');
  });

  it('keeps a name that changed since the card read it, and says so', async () => {
    const id = await savedDesign('Renamed by hand');
    const renamed = await designRenamer.rename(id, 'Vice Grips 5', 'Vice Grips');
    expect(isOk(renamed) && renamed.value).toBe(false);
    const loaded = await loadDesign(designId(id));
    expect(isOk(loaded) && loaded.value.name).toBe('Renamed by hand');
    expect(designRenamer.nameOf(id)).toBe('Renamed by hand');
  });

  it("keeps the registry entry's updatedAt, which the linked meshes are cached on", async () => {
    const id = await savedDesign('Vice Grips');
    await designRenamer.rename(id, 'Vice Grips 5', 'Vice Grips');
    expect(loadRegistry().find((ref) => ref.id === id)).toMatchObject({
      name: 'Vice Grips 5',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
  });

  it('fails for a design that the device does not hold', async () => {
    const renamed = await designRenamer.rename('gone', 'X', 'Y');
    expect(isOk(renamed)).toBe(false);
    expect(designRenamer.nameOf('gone')).toBeNull();
  });
});
