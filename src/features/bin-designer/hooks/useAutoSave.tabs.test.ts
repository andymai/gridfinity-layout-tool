// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { err, storageUnavailable } from '@/core/result';
import type { DesignId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import type { BinParams } from '@/features/bin-designer/types';
import { expectOk, resetAllStores } from '@/test/testUtils';

const SAVE_MS = 5000;

async function loadTab() {
  vi.resetModules();
  const { useDesignerStore } = await import('@/features/bin-designer/store');
  const { useToastStore } = await import('@/core/store/toast');
  const { useAutoSave } = await import('@/features/bin-designer/hooks/useAutoSave');
  const { renameOpenDesign, settleDesignSaves } =
    await import('@/features/bin-designer/hooks/designSaveGate');
  const { storeOpenDesign } = await import('@/features/bin-designer/utils/storeOpenDesign');
  const storage = await import('@/features/bin-designer/storage/DesignerStorage');
  const versions = await import('@/features/bin-designer/storage/DesignVersionService');
  const writeOver = await import('@/features/bin-designer/utils/writeOverDesign');
  const preview = await import('@/features/bin-designer/store/designPreview');
  const design = () => useDesignerStore.getState();
  return {
    design,
    preview: preview.useDesignPreviewStore,
    writeOver,
    renameOpenDesign,
    storeOpenDesign,
    storage,
    versions,
    useDesignerStore,
    mount: () => renderHook(() => useAutoSave()),
    edit: (change: Partial<BinParams>) => act(() => design().setParams(change)),
    save: () => act(() => settleDesignSaves()),
    toasts: () => useToastStore.getState().toasts.map(({ message }) => message),
  };
}

type Tab = Awaited<ReturnType<typeof loadTab>>;

describe('useAutoSave with one design open in two tabs', () => {
  let id: DesignId;
  let a: Tab;
  let b: Tab;

  async function openTab(): Promise<Tab> {
    const tab = await loadTab();
    tab.useDesignerStore.setState((state) => ({
      generation: { ...state.generation, status: 'complete' },
    }));
    tab.design().loadDesign(expectOk(await tab.storage.loadDesign(id)));
    tab.mount();
    return tab;
  }

  const stored = async () => expectOk(await b.storage.loadDesign(id)).params;
  const keptCopies = async () => {
    const kept = expectOk(await b.versions.listDesignVersions(id));
    return Promise.all(
      kept.map(async (version) => expectOk(await b.versions.readDesignVersion(version.id)).params)
    );
  };

  beforeEach(async () => {
    resetAllStores();
    localStorage.clear();
    const setup = await loadTab();
    const params = { ...DEFAULT_BIN_PARAMS, height: 3, wallThickness: 1.2 };
    const design = { name: 'Shared', params, thumbnail: null, exportFileNameConfig: null };
    id = expectOk(await setup.storage.saveDesign(design)).id;
    a = await openTab();
    b = await openTab();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    cleanup();
    await a.save();
    await b.save();
    await b.storage.clearDesigns();
  });

  it('shows the save of the other tab and keeps it in the next edit', async () => {
    a.edit({ height: 6 });
    await waitFor(() => expect(b.design().params.height).toBe(6), { timeout: SAVE_MS });
    b.edit({ wallThickness: 1.6 });
    await waitFor(async () => expect(await stored()).toMatchObject({ wallThickness: 1.6 }), {
      timeout: SAVE_MS,
    });
    expect(await stored()).toMatchObject({ height: 6, wallThickness: 1.6 });
    await waitFor(() => expect(a.design().params.wallThickness).toBe(1.6));
    expect([...a.toasts(), ...b.toasts()]).toEqual([]);
    expect(await keptCopies()).toEqual([]);
  });

  it('does not write the design again when it shows the save of the other tab', async () => {
    const writes = vi.spyOn(b.storage, 'updateDesignParams');
    a.edit({ height: 6 });
    await a.save();
    await waitFor(() => expect(b.design().params.height).toBe(6));
    await b.save();
    expect(writes).not.toHaveBeenCalled();
    expect(b.design().saveStatus).toBe('saved');
  });

  it('keeps both edits and tells the person when both tabs have one', async () => {
    b.edit({ wallThickness: 1.6 });
    a.edit({ height: 6 });
    await a.save();
    await b.save();
    expect(await stored()).toMatchObject({ height: 3, wallThickness: 1.6 });
    expect(await keptCopies()).toMatchObject([{ height: 6, wallThickness: 1.2 }]);
    expect(b.toasts()).toEqual([expect.stringContaining('Shared')]);
  });

  it('leaves the save of the other tab in place when no copy of it can be kept', async () => {
    vi.spyOn(b.versions, 'createDesignVersion').mockResolvedValue(
      err(storageUnavailable('indexedDB'))
    );
    b.edit({ wallThickness: 1.6 });
    a.edit({ height: 6 });
    await a.save();
    await b.save();
    expect(await stored()).toMatchObject({ height: 6, wallThickness: 1.2 });
    expect(b.design().params.wallThickness).toBe(1.6);
  });

  it('keeps no copy when both tabs made the same edit', async () => {
    b.edit({ height: 6 });
    a.edit({ height: 6 });
    await a.save();
    await b.save();
    expect(await keptCopies()).toEqual([]);
    expect(b.toasts()).toEqual([]);
  });

  it('shows a save that the other tab made while the designer was closed', async () => {
    cleanup();
    await b.save();
    a.mount();
    a.edit({ height: 6 });
    await a.save();
    expect(b.design().params.height).toBe(3);
    b.mount();
    await waitFor(() => expect(b.design().params.height).toBe(6));
  });

  it('keeps both edits when the designer opens again before the last save has ended', async () => {
    b.edit({ wallThickness: 1.6 });
    a.edit({ height: 6 });
    await a.save();
    cleanup();
    b.mount();
    await b.save();
    expect(b.design().params).toMatchObject({ height: 3, wallThickness: 1.6 });
    b.edit({ height: 4 });
    await b.save();
    expect(await stored()).toMatchObject({ height: 4, wallThickness: 1.6 });
    expect(await keptCopies()).toMatchObject([{ height: 6, wallThickness: 1.2 }]);
  });

  it('shows the edit that a retry stores while the designer opens again', async () => {
    b.edit({ wallThickness: 1.6 });
    a.edit({ height: 6 });
    await a.save();
    const writes = vi.spyOn(b.storage, 'updateDesignParams');
    writes.mockResolvedValueOnce(err(storageUnavailable('indexedDB')));
    cleanup();
    await b.save();
    const retry = b.storeOpenDesign();
    await vi.waitFor(() => expect(writes).toHaveBeenCalledTimes(2), { interval: 0 });
    b.mount();
    await act(() => retry);
    await b.save();
    expect(b.design().params).toEqual(await stored());
  });

  it.each(['before', 'after'])(
    'keeps a new name given just %s the design is read again',
    async (moment) => {
      const rename = () => {
        b.design().setDesignName('Renamed');
        return b.renameOpenDesign(id, 'Renamed');
      };
      act(() => b.preview.setState({ session: {} as never }));
      a.edit({ height: 6 });
      await a.save();
      const early = moment === 'before' ? rename() : null;
      act(() => b.preview.setState({ session: null }));
      await (early ?? rename());
      await waitFor(() => expect(b.design().params.height).toBe(6));
      expect(b.design().designName).toBe('Renamed');
    }
  );

  it('keeps the export settings that the other tab saved', async () => {
    const config = { ...a.design().exportFileNameConfig, format: '3mf' as const };
    act(() => a.design().setExportFileNameConfig(config));
    await a.save();
    for (const wallThickness of [1.6, 2]) {
      b.edit({ wallThickness });
      await b.save();
    }
    expect(expectOk(await b.storage.loadDesign(id)).exportFileNameConfig).toEqual(config);
  });

  it('waits for an open preview to go before it shows the save of the other tab', async () => {
    const loads = vi.spyOn(b.storage, 'loadDesign');
    act(() => b.preview.setState({ session: {} as never }));
    a.edit({ height: 6 });
    await a.save();
    await expect(waitFor(() => expect(loads).toHaveBeenCalled())).rejects.toThrow();
    act(() => b.preview.setState({ session: null }));
    await waitFor(() => expect(b.design().params.height).toBe(6));
  });

  it('takes settings that this tab copied to the design for no change of another tab', async () => {
    const design = b.writeOver.asBin(expectOk(await b.storage.loadDesign(id)));
    if (!design) throw new Error('not a bin');
    await act(() => b.writeOver.writeParams(design, { ...design.params, height: 6 }));
    b.edit({ wallThickness: 1.6 });
    await b.save();
    expect(await stored()).toMatchObject({ height: 6, wallThickness: 1.6 });
    expect(await keptCopies()).toEqual([]);
  });

  it('takes two saves of its own that overlap for no change of another tab', async () => {
    b.edit({ height: 5 });
    const first = b.save();
    b.edit({ height: 7 });
    await Promise.all([first, b.save()]);
    expect(await stored()).toMatchObject({ height: 7 });
    expect(await keptCopies()).toEqual([]);
    expect(b.design().history.past).toHaveLength(2);
  });
});
