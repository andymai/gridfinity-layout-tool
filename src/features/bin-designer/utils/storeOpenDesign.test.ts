// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { err, storageQuotaExceeded, storageUnavailable } from '@/core/result';
import { useToastStore } from '@/core/store/toast';
import type { DesignId } from '@/core/types';
import { useImportBinDesign } from '@/features/bin-designer/components/ImportBinDialog/useImportBinDesign';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import { EXAMPLE_DESIGNS } from '@/features/bin-designer/data/examples';
import {
  _resetDesignSaveGate,
  holdUnsavedEdit,
  settleDesignSaves,
} from '@/features/bin-designer/hooks/designSaveGate';
import { useAutoSave } from '@/features/bin-designer/hooks/useAutoSave';
import * as DesignerStorage from '@/features/bin-designer/storage/DesignerStorage';
import { DESIGNS_STORE, runOnDb } from '@/features/bin-designer/storage/designerDb';
import { useDesignerStore } from '@/features/bin-designer/store';
import { loadRegistry } from '@/features/bin-designer/store/customBinRegistry';
import { subscribe } from '@/features/bin-designer/sync/designerEvents';
import type { DesignerEvent } from '@/features/bin-designer/sync/designerEvents';
import type { SavedDesign } from '@/features/bin-designer/types';
import { _resetSaversForTests, saveEdits } from '@/shared/pwa/saveBeforeReload';
import type { CommunityDesign } from '@/shared/types/community';
import { isoStampAfter } from '@/shared/utils/editStamp';
import { expectOk, resetAllStores } from '@/test/testUtils';
import { communityToDesign } from '@/features/bin-designer/utils/communityToDesign';
import { exampleToDesign } from '@/features/bin-designer/utils/exampleToDesign';

vi.mock('@/i18n', async () => await import('@/test/mocks/i18nEcho'));
vi.mock('@/shared/api/communityAttribution', () => ({ recordCommunityOpen: vi.fn() }));

const importMesh = vi.hoisted(() => vi.fn());
vi.mock('@/shared/generation/bridge', () => ({
  bridgeManager: { acquire: async () => ({ importMesh }), release: () => undefined },
}));

const COMMUNITY = {
  id: 'Parent123456',
  authorName: 'Jo',
  name: 'Screw Bin',
  params: DEFAULT_BIN_PARAMS,
  lineage: null,
} as CommunityDesign;

async function pendingStl() {
  const sizeMm = { x: 83.5, y: 41.5, z: 25.4 };
  importMesh.mockResolvedValue({
    ok: true,
    asset: { name: 'widget_bin', data: 'AAAA', triangleCount: 12, sizeMm, outlines: [] },
    positions: new Float32Array(9),
    indices: new Uint32Array(3),
    volumeMm3: 25000,
  });
  const { result } = renderHook(() => useImportBinDesign(vi.fn()));
  act(() => result.current.handleFile(new File([new Uint8Array(100)], 'widget_bin.stl')));
  await waitFor(() => expect(result.current.pending).not.toBeNull());
  return result;
}

const importStl = async (): Promise<void> => {
  const result = await pendingStl();
  await act(() => result.current.save());
};

const openExample = () => exampleToDesign(EXAMPLE_DESIGNS[0], (key) => key);
const open = () => useDesignerStore.getState();
const toasts = () => useToastStore.getState().toasts.map((toast) => toast.message);
const mineHeight = async () =>
  expectOk(await DesignerStorage.listDesigns()).find((d) => d.name === 'Mine')?.params?.height;
const failWrites = () =>
  vi.spyOn(DesignerStorage, 'updateDesignParams').mockResolvedValue(err(storageQuotaExceeded()));

function heightsAtSave(): (number | undefined)[] {
  const heights: (number | undefined)[] = [];
  const save = DesignerStorage.saveDesign;
  vi.spyOn(DesignerStorage, 'saveDesign').mockImplementation(async (design) => {
    heights.push(await mineHeight());
    return save(design);
  });
  return heights;
}

describe('opening another design while the open one has an unsaved edit', () => {
  let mine: DesignId;

  beforeEach(async () => {
    resetAllStores();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    _resetDesignSaveGate();
    _resetSaversForTests();
    localStorage.clear();
    await DesignerStorage.clearDesigns();
    const params = { ...DEFAULT_BIN_PARAMS, width: 2, depth: 2, height: 6 };
    const design = { name: 'Mine', params, thumbnail: null, exportFileNameConfig: null };
    const saved = expectOk(await DesignerStorage.saveDesign(design));
    mine = saved.id;
    DesignerStorage.setActiveDesignId(saved.id);
    open().loadDesign(saved);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    cleanup();
    await settleDesignSaves();
  });

  describe.each([
    ['a community design', () => act(async () => void (await communityToDesign(COMMUNITY)))],
    ['an example', () => act(async () => void (await openExample()))],
    ['an STL file', importStl],
  ])('%s', (_name, openOther) => {
    it('stores the edit before it saves and opens the new design', async () => {
      renderHook(() => useAutoSave());
      act(() => open().setParams({ height: 7 }));
      const heights = heightsAtSave();
      await openOther();
      expect(heights).toEqual([7]);
      expect(open().currentDesignId).not.toBe(mine);
      expect(toasts()).not.toContain('header.saveFailed');
    });

    it('keeps the open design and its edit when the edit cannot be stored', async () => {
      renderHook(() => useAutoSave());
      act(() => open().setParams({ height: 7 }));
      failWrites();
      const save = vi.spyOn(DesignerStorage, 'saveDesign');
      await openOther();
      expect(save).not.toHaveBeenCalled();
      expect(open()).toMatchObject({ currentDesignId: mine, params: { height: 7 } });
      expect(DesignerStorage.getActiveDesignId()).toBe(mine);
      expect(toasts()).toEqual(['header.saveFailed']);
    });

    it('tries again to store an edit that failed as the designer closed', async () => {
      const designer = renderHook(() => useAutoSave());
      act(() => open().setParams({ height: 7 }));
      const writes = failWrites();
      designer.unmount();
      await settleDesignSaves();

      await openOther();
      expect(open()).toMatchObject({ currentDesignId: mine, params: { height: 7 } });
      expect(toasts()).toEqual(['header.saveFailed']);
      expect(await saveEdits()).toBe(false);

      writes.mockRestore();
      const heights = heightsAtSave();
      await openOther();
      expect(heights).toEqual([7]);
      expect(loadRegistry().find((entry) => entry.id === mine)?.height).toBe(7);
      expect(open().currentDesignId).not.toBe(mine);
      expect(await saveEdits()).toBe(true);
    });
  });

  describe('an edit refused as the designer closed', () => {
    const NEWER = { ...DEFAULT_BIN_PARAMS, width: 5, depth: 2, height: 9 };
    const storedMine = async () => expectOk(await DesignerStorage.loadDesign(mine));
    let stopListening = (): void => undefined;

    async function closeWithRefusedEdit(): Promise<void> {
      const designer = renderHook(() => useAutoSave());
      act(() => open().setParams({ height: 7 }));
      const writes = failWrites();
      designer.unmount();
      await settleDesignSaves();
      writes.mockRestore();
    }

    async function storeInSecondTab(changes: Partial<SavedDesign>): Promise<void> {
      const stored = await storedMine();
      const updatedAt = isoStampAfter(stored.updatedAt, Date.now() + 1000);
      await runOnDb((db) => db.put(DESIGNS_STORE, { ...stored, ...changes, updatedAt }));
    }

    async function pullNewer(): Promise<void> {
      const pulled = await DesignerStorage.savePulledDesign(mine, (stored) =>
        stored ? { ...stored, params: NEWER, remoteModifiedAt: Date.now() + 1000 } : null
      );
      expectOk(pulled);
    }

    function putsOfMine(): DesignerEvent[] {
      const puts: DesignerEvent[] = [];
      stopListening = subscribe((event) => {
        if (event.type === 'put' && event.id === mine) puts.push(event);
      });
      return puts;
    }

    afterEach(() => stopListening());

    describe.each([
      ['an example', () => openExample()],
      ['a community design', () => communityToDesign(COMMUNITY)],
    ])('before %s opens', (_name, openOther) => {
      it.each([
        ['a second tab', () => storeInSecondTab({ params: NEWER })],
        ['sync', pullNewer],
      ])('leaves a newer copy from %s as it is', async (_source, storeNewer) => {
        await closeWithRefusedEdit();
        await storeNewer();
        const newer = await storedMine();
        const puts = putsOfMine();
        expectOk(await openOther());
        expect(await storedMine()).toEqual(newer);
        expect(newer.params).toMatchObject({ width: 5, height: 9 });
        expect(puts).toEqual([]);
        expect(open().currentDesignId).not.toBe(mine);
        expect(await saveEdits()).toBe(true);
      });
    });

    it('is stored when the second tab only renamed the design', async () => {
      await closeWithRefusedEdit();
      await storeInSecondTab({ name: 'Renamed' });
      expectOk(await openExample());
      expect(await storedMine()).toMatchObject({ name: 'Renamed', params: { height: 7 } });
    });

    it('keeps an export name that the second tab set, and stores the height', async () => {
      await closeWithRefusedEdit();
      const exportFileNameConfig = { ...open().exportFileNameConfig, customName: 'Drawer' };
      await storeInSecondTab({ exportFileNameConfig });
      expectOk(await openExample());
      expect(await storedMine()).toMatchObject({ exportFileNameConfig, params: { height: 7 } });
    });

    it.each([
      ['leaves a newer copy as it is', { params: NEWER }, { width: 5, height: 9 }],
      ['is stored over the copy it was made on', null, { width: 2, height: 7 }],
    ])('%s when storage could not be read at the close', async (_name, changes, size) => {
      const unread = err(storageUnavailable('indexedDB', new Error('closed')));
      const reads = vi.spyOn(DesignerStorage, 'loadDesign').mockResolvedValue(unread);
      await closeWithRefusedEdit();
      reads.mockRestore();
      if (changes) await storeInSecondTab(changes);
      expectOk(await openExample());
      expect((await storedMine()).params).toMatchObject(size);
    });

    it('leaves the newer copy as it is after a retry that failed too', async () => {
      await closeWithRefusedEdit();
      await storeInSecondTab({ params: NEWER });
      const writes = failWrites();
      await openExample();
      expect(open().currentDesignId).toBe(mine);
      writes.mockRestore();
      expectOk(await openExample());
      expect((await storedMine()).params).toMatchObject({ width: 5, height: 9 });
    });

    it('gives way to the newer copy in the editor when the new design cannot be saved', async () => {
      await closeWithRefusedEdit();
      await storeInSecondTab({ params: NEWER, name: 'Newer' });
      vi.spyOn(DesignerStorage, 'saveDesign').mockResolvedValue(err(storageQuotaExceeded()));
      await openExample();
      expect(open()).toMatchObject({
        currentDesignId: mine,
        designName: 'Newer',
        params: { width: 5, height: 9 },
      });
    });
  });

  it('shows the name that the retry stored when the new design cannot be saved', async () => {
    await DesignerStorage.updateDesignName(mine, '2×2×6 Bin');
    open().setDesignName('2×2×6 Bin');
    open().setParams({ height: 7 });
    const { params, exportFileNameConfig: config } = open();
    holdUnsavedEdit({ designId: mine, params, config });
    vi.spyOn(DesignerStorage, 'saveDesign').mockResolvedValue(err(storageQuotaExceeded()));
    await openExample();
    expect(open()).toMatchObject({ currentDesignId: mine, designName: '2×2×7 Bin' });
  });

  it('drops an STL file whose dialog was cancelled while the edit was stored', async () => {
    renderHook(() => useAutoSave());
    act(() => open().setParams({ height: 7 }));
    const result = await pendingStl();
    const save = vi.spyOn(DesignerStorage, 'saveDesign');
    await act(async () => {
      const saving = result.current.save();
      result.current.cancel();
      await saving;
    });
    expect(save).not.toHaveBeenCalled();
    expect(open().currentDesignId).toBe(mine);
    expect(await mineHeight()).toBe(7);
  });

  it('locks the controls of an STL file until the edit is stored or has failed', async () => {
    renderHook(() => useAutoSave());
    act(() => open().setParams({ height: 7 }));
    const result = await pendingStl();
    failWrites();
    importMesh.mockClear();
    let saving: Promise<void> | undefined;
    act(() => {
      saving = result.current.save();
    });
    expect(result.current.importing).toBe(true);
    act(() => result.current.setAxisRotation('x', 90));
    expect(importMesh).not.toHaveBeenCalled();
    await act(async () => saving);
    expect(result.current.importing).toBe(false);
    expect(result.current.pending).not.toBeNull();
  });
});
