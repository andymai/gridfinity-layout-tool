// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store/toast';
import { designId } from '@/core/types';
import type { DesignId } from '@/core/types';
import { DEFAULT_BIN_PARAMS } from '@/features/bin-designer/constants/defaults';
import {
  _resetDesignSaveGate,
  holdUnsavedEdit,
  settleDesignSaves,
} from '@/features/bin-designer/hooks/designSaveGate';
import { useAutoSave } from '@/features/bin-designer/hooks/useAutoSave';
import { useDesignerUrlSync } from '@/features/bin-designer/hooks/useDesignerUrlSync';
import {
  clearDesigns,
  createVariant,
  getActiveDesignId,
  listDesigns,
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
import type { RestoreDesign } from '@/features/bin-designer/utils/undoableDelete';

vi.mock('@/features/bin-designer/utils/thumbnail', () => ({
  captureThumbnailAtPreset: vi.fn(() => null),
}));

const editor = () => useDesignerStore.getState();
const stored = async (id: DesignId): Promise<SavedDesign> => expectOk(await loadDesign(id));
const setWidth = (width: number): void => editor().setParam('width', width);
const listed = (): string[] => loadRegistry().map(({ name }) => name);
const names = async (): Promise<string[]> =>
  expectOk(await listDesigns())
    .map(({ name }) => name)
    .sort();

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

    it('opens the design that changed last, and stores the edits made to it', async () => {
      const cups = await design('Cups');
      expectOk(await updateDesignName(bits.id, 'Drill bits'));
      const restore = expectOk(await deleteDesignWithUndo(vice.id));
      expect(editor()).toMatchObject({ currentDesignId: bits.id, designName: 'Drill bits' });
      expect(getActiveDesignId()).toBe(bits.id);

      act(() => setWidth(5));
      expect(await settleDesignSaves()).toBe(true);
      expect((await stored(bits.id)).params?.width).toBe(5);
      expect((await stored(cups.id)).params?.width).toBe(DEFAULT_BIN_PARAMS.width);

      expectOk(await restore());
      expect(editor().currentDesignId).toBe(bits.id);
      expect((await stored(vice.id)).params?.width).toBe(DEFAULT_BIN_PARAMS.width);
      expect(popstates).toBe(0);
    });

    it('opens no design that the same delete removes', async () => {
      const cups = await design('Cups');
      const ids = new Set([vice.id, cups.id]);
      const restores = [
        expectOk(await deleteDesignWithUndo(vice.id, ids)),
        expectOk(await deleteDesignWithUndo(cups.id, ids)),
      ];
      expect(editor().currentDesignId).toBe(bits.id);

      for (const restore of restores.reverse()) expectOk(await restore());
      expect(editor().currentDesignId).toBe(vice.id);
      expect(await names()).toEqual(['Bits', 'Cups', 'Vice']);
    });

    it('opens a new bin when none is left, which goes again with Undo', async () => {
      expectOk(await deleteDesignWithUndo(bits.id));
      expect(editor().currentDesignId).toBe(vice.id);
      const restore = expectOk(await deleteDesignWithUndo(vice.id));
      expect(editor().designName).toBe('Untitled Bin');
      expect(await names()).toEqual(['Untitled Bin']);
      expect(listed()).toEqual(['Untitled Bin']);

      expectOk(await restore());
      expect(editor()).toMatchObject({ currentDesignId: vice.id, designName: 'Vice' });
      expect(await names()).toEqual(['Vice']);
      expect(listed()).toEqual(['Vice']);
    });

    it('keeps the new bin and its edits when the person works on it', async () => {
      expectOk(await deleteDesignWithUndo(bits.id));
      const restore = expectOk(await deleteDesignWithUndo(vice.id));
      const newId = editor().currentDesignId;
      act(() => setWidth(7));
      expectOk(await restore());
      expect(editor().currentDesignId).toBe(newId);
      expect(await settleDesignSaves()).toBe(true);
      expect(await names()).toEqual(['Untitled Bin', 'Vice']);
      expect(expectOk(await loadDesign(designId(newId ?? ''))).params?.width).toBe(7);
    });

    it('stays on another design that the person opened', async () => {
      const cups = await design('Cups');
      const restore = expectOk(await deleteDesignWithUndo(vice.id));
      expect(editor().currentDesignId).not.toBe(vice.id);
      const other = editor().currentDesignId === cups.id ? bits : cups;
      act(() => editor().loadDesign(other));
      expectOk(await restore());
      expect(editor().currentDesignId).toBe(other.id);
      expect((await stored(vice.id)).name).toBe('Vice');
    });

    it('stays on the design that opened, once the person edited it and came back to it', async () => {
      const restore = expectOk(await deleteDesignWithUndo(vice.id));
      const cups = await design('Cups');
      act(() => setWidth(7));
      expect(await settleDesignSaves()).toBe(true);
      act(() => editor().loadDesign(cups));
      const edited = await stored(bits.id);
      act(() => editor().loadDesign(edited));
      expectOk(await restore());
      expect(editor()).toMatchObject({ currentDesignId: bits.id, params: { width: 7 } });
    });

    it.each([
      ['stored', false],
      ['refused', true],
    ])(
      'keeps the content of each design when the person switches and storage %s the last edit',
      async (_, isRefused) => {
        const other = { ...bits, params: { ...DEFAULT_BIN_PARAMS, width: 7 } };
        act(() => setWidth(5));
        const put = vi.spyOn(IDBObjectStore.prototype, 'put');
        if (isRefused) {
          put.mockImplementation(() => {
            throw new DOMException('No room', 'QuotaExceededError');
          });
        }
        const deleting = deleteDesignWithUndo(vice.id);
        act(() => editor().loadDesign(other));
        const restore = expectOk(await deleting);
        put.mockRestore();
        expectOk(await restore());
        expect(await stored(vice.id)).toMatchObject({ name: 'Vice', params: { width: 5 } });
        expect(editor().currentDesignId).toBe(bits.id);
      }
    );

    it('leaves no new bin behind when the person starts a draft during the delete', async () => {
      expectOk(await deleteDesignWithUndo(bits.id));
      const real = IDBObjectStore.prototype.put;
      const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (
        this: IDBObjectStore,
        ...args
      ) {
        act(() => editor().newDesign('bin'));
        return real.apply(this, args);
      });
      const restore = expectOk(await deleteDesignWithUndo(vice.id));
      put.mockRestore();
      expect(await names()).toEqual([]);
      expect(listed()).toEqual([]);
      expectOk(await restore());
      expect(await names()).toEqual(['Vice']);
      expect(editor().currentDesignId).toBeNull();
    });

    it('brings back an edit that storage refused before the delete', async () => {
      act(() => setWidth(5));
      const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
        throw new DOMException('No room', 'QuotaExceededError');
      });
      const restore = expectOk(await deleteDesignWithUndo(vice.id));
      put.mockRestore();
      expect(editor().currentDesignId).toBe(bits.id);

      expectOk(await restore());
      expect((await stored(vice.id)).params?.width).toBe(5);
      expect(editor()).toMatchObject({ currentDesignId: vice.id, params: { width: 5 } });
    });

    it('brings back a name that storage refused before the delete', async () => {
      act(() => editor().setDesignName('Clamp'));
      const restore = expectOk(await deleteDesignWithUndo(vice.id));
      expect(expectOk(await restore()).name).toBe('Clamp');
      expect((await stored(vice.id)).name).toBe('Clamp');
    });

    it('brings back the edits made while the delete ran', async () => {
      const real = IDBObjectStore.prototype.delete;
      const remove = vi.spyOn(IDBObjectStore.prototype, 'delete').mockImplementationOnce(function (
        this: IDBObjectStore,
        ...args
      ) {
        act(() => {
          setWidth(5);
          editor().setDesignName('Clamp');
        });
        return real.apply(this, args);
      });
      const restore = expectOk(await deleteDesignWithUndo(vice.id));
      remove.mockRestore();
      expect(editor().currentDesignId).toBe(bits.id);
      const back = expectOk(await restore());
      expect(back).toMatchObject({ name: 'Clamp', params: { width: 5 } });
      expect(back).toEqual(await stored(vice.id));
    });

    it('says why no other design opened, and starts a new bin', async () => {
      const real = IDBObjectStore.prototype.getAll;
      let reads = 0;
      const getAll = vi.spyOn(IDBObjectStore.prototype, 'getAll').mockImplementation(function (
        this: IDBObjectStore,
        ...args
      ) {
        reads += 1;
        if (reads > 1) throw new DOMException('Gone', 'InvalidStateError');
        return real.apply(this, args);
      });
      const restore = expectOk(await deleteDesignWithUndo(vice.id));
      getAll.mockRestore();
      expect(editor()).toMatchObject({ currentDesignId: null, designName: 'Untitled Bin' });
      expect(useToastStore.getState().toasts.at(-1)?.type).toBe('error');

      expectOk(await restore());
      expect(editor().currentDesignId).toBe(vice.id);
    });

    it('shows the design that is open in the address', async () => {
      window.history.replaceState(null, '', `/designer?id=${vice.id}`);
      const sync = renderHook(() => useDesignerUrlSync());
      let restore: RestoreDesign | null = null;
      await act(async () => {
        restore = expectOk(await deleteDesignWithUndo(vice.id));
      });
      expect(window.location.search).toBe(`?id=${bits.id}`);
      await act(async () => {
        if (restore) expectOk(await restore());
      });
      expect(window.location.search).toBe(`?id=${vice.id}`);
      expect(editor().currentDesignId).toBe(vice.id);
      sync.unmount();
    });

    it('changes nothing in the designer for a design that is not open', async () => {
      act(() => setWidth(5));
      const before = editor();
      const restore = expectOk(await deleteDesignWithUndo(bits.id));
      expectOk(await restore());
      expect(editor()).toBe(before);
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
      expect((await stored(bits.id)).params?.width).toBe(5);
      expect((await stored(vice.id)).params?.width).toBe(DEFAULT_BIN_PARAMS.width);
    });

    it('brings back an edit that the closed designer could not store', async () => {
      autosave.unmount();
      act(() => setWidth(5));
      const { params, exportFileNameConfig: config } = editor();
      holdUnsavedEdit({ designId: vice.id, params, config });
      window.history.replaceState(null, '', '/');
      const restore = expectOk(await deleteDesignWithUndo(vice.id));
      expect(editor().currentDesignId).toBe(bits.id);
      expectOk(await restore());
      expect((await stored(vice.id)).params?.width).toBe(5);
      expect(window.location.pathname).toBe('/');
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
