// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DesignId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import {
  _resetDesignSaveGate,
  settleDesignSaves,
} from '@/features/bin-designer/hooks/designSaveGate';
import { useAutoSave } from '@/features/bin-designer/hooks/useAutoSave';
import {
  clearDesigns,
  createVariant,
  loadDesign,
  saveDesign,
  updateDesignName,
  updateDesignParams,
} from '@/features/bin-designer/storage/DesignerStorage';
import {
  createDesignVersion,
  listDesignVersions,
} from '@/features/bin-designer/storage/DesignVersionService';
import { loadRegistry, registerDesign } from '@/features/bin-designer/store/customBinRegistry';
import { useDesignerStore } from '@/features/bin-designer/store/designer';
import type { SavedDesign } from '@/features/bin-designer/types';
import { _resetSaversForTests } from '@/shared/pwa/saveBeforeReload';
import { expectErr, expectOk, resetAllStores } from '@/test/testUtils';
import { deleteDesignWithUndo } from './undoableDelete';

vi.mock('@/features/bin-designer/utils/thumbnail', () => ({
  captureThumbnailAtPreset: vi.fn(() => null),
}));

const editor = () => useDesignerStore.getState();
const stored = async (id: DesignId): Promise<SavedDesign> => expectOk(await loadDesign(id));
const setWidth = (width: number): void => editor().setParam('width', width);
const listed = (): string[] => loadRegistry().map(({ name }) => name);

async function design(name: string): Promise<SavedDesign> {
  const content = { params: DEFAULT_BIN_PARAMS, thumbnail: 'data:image/png;base64,AA' };
  const saved = expectOk(
    await saveDesign({ ...content, name, exportFileNameConfig: null, tags: ['tools'] })
  );
  registerDesign(saved);
  return saved;
}

describe('deleteDesignWithUndo', () => {
  let vice: SavedDesign;
  let bits: SavedDesign;
  let popstates: number;
  const count = (): void => void (popstates += 1);

  beforeEach(async () => {
    resetAllStores();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    _resetDesignSaveGate();
    _resetSaversForTests();
    localStorage.clear();
    await clearDesigns();
    vice = await design('Vice');
    bits = await design('Bits');
    window.history.replaceState(null, '', '/designer');
    popstates = 0;
    window.addEventListener('popstate', count);
  });

  afterEach(async () => {
    window.removeEventListener('popstate', count);
    cleanup();
    await settleDesignSaves();
    window.history.replaceState(null, '', '/');
  });

  it('brings back the same design with its history and its place in the list of bins', async () => {
    const content = { name: 'First', params: DEFAULT_BIN_PARAMS };
    expectOk(await createDesignVersion(vice.id, 'First', content, null));
    const restore = expectOk(await deleteDesignWithUndo(vice.id));
    expect(expectErr(await loadDesign(vice.id)).code).toBe('STORAGE_NOT_FOUND');
    expect(listed()).not.toContain('Vice');

    const { updatedAt } = expectOk(await restore());
    expect(await stored(vice.id)).toEqual({ ...vice, updatedAt });
    expect(updatedAt > vice.updatedAt).toBe(true);
    expect(expectOk(await listDesignVersions(vice.id)).map(({ name }) => name)).toEqual(['First']);
    expect(listed()).toContain('Vice');
    expect(editor().currentDesignId).toBeNull();
    expect(popstates).toBe(0);
  });

  it('gives an error for a design that is gone already', async () => {
    expectOk(await deleteDesignWithUndo(vice.id));
    expect(expectErr(await deleteDesignWithUndo(vice.id)).code).toBe('STORAGE_NOT_FOUND');
  });

  it('brings back a design that others follow, and they follow it again', async () => {
    const small = expectOk(await createVariant(vice.id, 'Small', { dimensions: { height: 9 } }));
    const restore = expectOk(await deleteDesignWithUndo(vice.id));
    expect((await stored(small.id)).name).toBe('Small');

    expectOk(await restore());
    const params = { ...DEFAULT_BIN_PARAMS, width: 5 };
    expectOk(await updateDesignParams(vice.id, params));
    expect((await stored(small.id)).params).toMatchObject({ width: 5, height: 9 });
  });

  it('gives a variant the changes that its parent got meanwhile', async () => {
    const small = expectOk(await createVariant(vice.id, 'Small', { dimensions: { height: 9 } }));
    const restore = expectOk(await deleteDesignWithUndo(small.id));
    expectOk(await updateDesignParams(vice.id, { ...DEFAULT_BIN_PARAMS, width: 5 }));
    expectOk(await restore());
    expect((await stored(small.id)).params).toMatchObject({ width: 5, height: 9 });
  });

  describe('of the design in the open designer', () => {
    let autosave: { unmount: () => void };

    beforeEach(() => {
      act(() => editor().loadDesign(vice));
      autosave = renderHook(() => useAutoSave());
    });

    it('brings back an edit that was not stored yet', async () => {
      act(() => setWidth(5));
      const restore = expectOk(await deleteDesignWithUndo(vice.id));
      expectOk(await restore());
      expect((await stored(vice.id)).params?.width).toBe(5);
    });

    it('stores the edits and the name that it got while it was deleted', async () => {
      const restore = expectOk(await deleteDesignWithUndo(vice.id));
      act(() => {
        setWidth(5);
        editor().setDesignName('Clamp');
      });
      expect(await settleDesignSaves()).toBe(true);
      const back = expectOk(await restore());

      expect(await stored(vice.id)).toMatchObject({ name: 'Clamp', params: { width: 5 } });
      expect(back).toEqual(await stored(vice.id));
      expect(editor()).toMatchObject({ currentDesignId: vice.id, saveStatus: 'saved' });
      expect(popstates).toBe(0);
    });

    it('stores later edits as before', async () => {
      const restore = expectOk(await deleteDesignWithUndo(vice.id));
      expectOk(await restore());
      act(() => setWidth(6));
      expect(await settleDesignSaves()).toBe(true);
      expect((await stored(vice.id)).params?.width).toBe(6);
    });

    it('opens it again when another design is open by then', async () => {
      const restore = expectOk(await deleteDesignWithUndo(vice.id));
      act(() => editor().loadDesign(bits));
      expectOk(await restore());
      expect(window.location.search).toBe(`?id=${vice.id}`);
      expect(popstates).toBe(1);
    });

    it('stays on the page that the reader went to', async () => {
      const restore = expectOk(await deleteDesignWithUndo(vice.id));
      act(() => editor().loadDesign(bits));
      window.history.replaceState(null, '', '/');
      expectOk(await restore());
      expect(window.location.pathname).toBe('/');
      expect((await stored(vice.id)).name).toBe('Vice');
    });

    it('stays on an edited bin that has no saved design', async () => {
      const restore = expectOk(await deleteDesignWithUndo(vice.id));
      act(() => {
        editor().newDesign('bin');
        setWidth(7);
      });
      useDesignerStore.setState({ currentDesignId: null });
      expectOk(await restore());
      expect(window.location.search).toBe('');
      expect(editor().params.width).toBe(7);
    });

    it('stores an edit after the designer closed', async () => {
      const restore = expectOk(await deleteDesignWithUndo(vice.id));
      act(() => setWidth(5));
      autosave.unmount();
      expect(await settleDesignSaves()).toBe(true);
      expectOk(await restore());
      expect((await stored(vice.id)).params?.width).toBe(5);
    });
  });

  it('does not take the name that another design got in the open designer', async () => {
    act(() => editor().loadDesign(bits));
    const restore = expectOk(await deleteDesignWithUndo(vice.id));
    expectOk(await updateDesignName(bits.id, 'Drill bits'));
    expectOk(await restore());
    expect((await stored(vice.id)).name).toBe('Vice');
    expect((await stored(bits.id)).name).toBe('Drill bits');
  });
});
