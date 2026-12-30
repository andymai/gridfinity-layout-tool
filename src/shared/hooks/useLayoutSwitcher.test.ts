import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useLayoutSwitcher } from '@/shared/hooks/useLayoutSwitcher';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import { queueLibraryWrite } from '@/core/store/libraryWrites';
import { useSelectionStore } from '@/core/store/selection';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useToastStore } from '@/core/store/toast';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { createDefaultLayout, SHARED_PREVIEW_ID } from '@/core/constants';
import { resetAllStores, expectOk, expectErr } from '@/test/testUtils';
import * as storage from '@/core/storage';
import type { SwitchResult } from '@/core/storage';
import type { LayoutLibrary, LayoutEntry, Layout, LayoutId } from '@/core/types';
import {
  binId,
  categoryId,
  gridUnits,
  heightUnits,
  layerId,
  layoutId as toLayoutId,
} from '@/core/types';
import {
  err,
  layoutLibraryLimit,
  ok,
  storageNewerCopy,
  storageNotFound,
  storageUnavailable,
  storageNotSaved,
} from '@/core/result';
import {
  isStoredCopy,
  notePulledCopy,
  noteStoredCopy,
  readOpenLayout,
} from '@/core/store/openLayoutSaves';
import { PREVIEW_KEPT, previewEdited } from '@/shared/utils/previewEdits';
import { layoutCommands } from '@/test/layoutCommands';

const LIMIT_MESSAGE =
  'Layout limit reached (500). Delete a layout you no longer need, then try again.';

function toastMessages(): string[] {
  return useToastStore.getState().toasts.map((toast) => toast.message);
}

// Mock the storage module
vi.mock('@/core/storage', () => {
  const mockPreview = {
    drawerWidth: 10,
    drawerDepth: 8,
    drawerHeight: 12,
    binCount: 0,
    layerCount: 1,
  };

  return {
    // Storage functions
    saveLayoutSync: vi.fn(),
    saveLayoutAsync: vi.fn().mockResolvedValue({ ok: true, value: undefined }),
    loadLayoutSync: vi.fn(),
    loadLayoutAsync: vi.fn(),
    loadLibraryAsync: vi.fn().mockResolvedValue(null),
    deleteLayoutSync: vi.fn(),
    saveLibrary: vi.fn(),
    computeLayoutPreview: vi.fn(() => mockPreview),
    getLayoutStorageKey: vi.fn((id: string) => `gridfinity-layout-${id}`),

    // New atomic functions
    saveLayoutWithMetadata: vi
      .fn()
      .mockImplementation(
        (layoutId: string, layout: unknown, library: { entries: Array<{ id: string }> }) => {
          const entry = library.entries.find((e: { id: string }) => e.id === layoutId);
          if (!entry) {
            return Promise.resolve({ ok: false, error: { code: 'STORAGE_NOT_FOUND' } });
          }
          return Promise.resolve({
            ok: true,
            value: {
              layoutId,
              entry: { ...entry, modifiedAt: Date.now(), preview: mockPreview },
              library,
            },
          });
        }
      ),
    createLayoutEntry: vi.fn().mockImplementation(
      (
        layout: {
          name: string;
          layers: Array<{ id: string }>;
          categories: Array<{ id: string }>;
        },
        library: { entries: unknown[] },
        options?: { activate?: boolean }
      ) => {
        const layoutId = 'new-layout-id';
        const entry = {
          id: layoutId,
          name: layout.name,
          createdAt: Date.now(),
          modifiedAt: Date.now(),
          preview: mockPreview,
        };
        return Promise.resolve({
          ok: true,
          value: {
            layoutId,
            entry,
            library: {
              ...library,
              entries: [...library.entries, entry],
              ...(options?.activate ? { activeLayoutId: layoutId } : {}),
            },
            layout,
          },
        });
      }
    ),
    deleteLayoutToRestore: vi.fn().mockResolvedValue({ ok: true, value: null }),
    deleteLayoutWithEntry: vi
      .fn()
      .mockImplementation(
        (layoutId: string, library: { entries: Array<{ id: string }>; activeLayoutId: string }) => {
          const remainingEntries = library.entries.filter((e: { id: string }) => e.id !== layoutId);
          const newActiveId =
            library.activeLayoutId === layoutId ? remainingEntries[0]?.id : undefined;
          return Promise.resolve({
            ok: true,
            value: {
              library: { ...library, entries: remainingEntries },
              newActiveId,
            },
          });
        }
      ),
    duplicateLayoutEntry: vi
      .fn()
      .mockImplementation(
        (sourceId: string, library: { entries: Array<{ id: string; name: string }> }) => {
          const sourceEntry = library.entries.find((e: { id: string }) => e.id === sourceId);
          if (!sourceEntry) {
            return Promise.resolve({ ok: false, error: { code: 'STORAGE_NOT_FOUND' } });
          }
          const layoutId = 'duplicated-layout-id';
          const newEntry = {
            id: layoutId,
            name: `${sourceEntry.name} (copy)`,
            createdAt: Date.now(),
            modifiedAt: Date.now(),
            preview: mockPreview,
          };
          return Promise.resolve({
            ok: true,
            value: {
              layoutId,
              entry: newEntry,
              library: { ...library, entries: [...library.entries, newEntry] },
              layout: { name: newEntry.name, layers: [], categories: [] },
            },
          });
        }
      ),
    switchActiveLayout: vi
      .fn()
      .mockImplementation(
        (_unsaved: unknown, toId: string, library: { entries: Array<{ id: string }> }) => {
          const targetEntry = library.entries.find((e: { id: string }) => e.id === toId);
          if (!targetEntry) {
            return Promise.resolve({ ok: false, error: { code: 'STORAGE_NOT_FOUND' } });
          }
          return Promise.resolve({
            ok: true,
            value: {
              library: { ...library, activeLayoutId: toId },
              targetLayout: {
                name: 'Target Layout',
                layers: [{ id: 'layer-1' }],
                categories: [{ id: 'cat-1' }],
              },
              targetEntry,
            },
          });
        }
      ),
    saveLibraryOverStored: vi
      .fn()
      .mockImplementation((library: unknown) => Promise.resolve({ ok: true, value: library })),
    renameLayoutEntry: vi
      .fn()
      .mockImplementation(
        (
          layoutId: string,
          newName: string,
          library: { entries: Array<{ id: string; name: string }> }
        ) => {
          const updatedEntries = library.entries.map((e: { id: string; name: string }) =>
            e.id === layoutId ? { ...e, name: newName } : e
          );
          return {
            ok: true,
            value: { library: { ...library, entries: updatedEntries }, renamed: true },
          };
        }
      ),
    computePreview: vi.fn(() => mockPreview),
  };
});

vi.mock('@/shared/utils/validation', async () => {
  const actual = await vi.importActual('@/shared/utils/validation');
  return {
    ...actual,
    validateLayoutIntegrity: vi.fn(() => ({ valid: true })),
  };
});

// Mock ML tracking
vi.mock('@/shared/analytics/useMLTracking', () => ({
  mlTracking: {
    trackSnapshot: vi.fn(),
    trackQuality: vi.fn(),
    trackPlacement: vi.fn(),
    trackLabel: vi.fn(),
    trackBulk: vi.fn(),
    trackPurpose: vi.fn(),
    trackSession: vi.fn(),
    incrementEdit: vi.fn(),
    markActivity: vi.fn(),
    recordAction: vi.fn(),
  },
}));

const TEST_LAYOUT_ID = toLayoutId('test-layout-id');
const SECOND_LAYOUT_ID = toLayoutId('second-layout-id');

function createTestLayout(name = 'Test Layout'): Layout {
  const layout = createDefaultLayout();
  layout.name = name;
  return layout;
}

function createTestEntry(id: LayoutId, name: string): LayoutEntry {
  return {
    id,
    name,
    createdAt: Date.now(),
    modifiedAt: Date.now(),
    preview: {
      drawerWidth: gridUnits(10),
      drawerDepth: gridUnits(8),
      drawerHeight: heightUnits(12),
      binCount: 0,
      layerCount: 1,
    },
  };
}

function createTestLibrary(entries: LayoutEntry[]): LayoutLibrary {
  return {
    version: '1.0',
    activeLayoutId: entries[0]?.id ?? toLayoutId(''),
    settings: {},
    entries,
  };
}

describe('useLayoutSwitcher', () => {
  beforeEach(() => {
    vi.clearAllMocks();

    // Reset all stores using shared utility for complete isolation
    resetAllStores();

    // Set up test-specific state
    const defaultLayout = createDefaultLayout();
    useLayoutStore.setState({
      layout: defaultLayout,
      activeLayoutId: TEST_LAYOUT_ID,
    });

    useLibraryStore.setState({
      library: createTestLibrary([
        createTestEntry(TEST_LAYOUT_ID, 'Test Layout'),
        createTestEntry(SECOND_LAYOUT_ID, 'Second Layout'),
      ]),
      isLoaded: true,
    });

    useSelectionStore.setState({
      selectedBinIds: [],
      activeLayerId: defaultLayout.layers[0]?.id ?? layerId(''),
      activeCategoryId: defaultLayout.categories[0]?.id ?? categoryId(''),
    });

    useToastStore.setState({ toasts: [] });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('switchLayout', () => {
    it('switches to target layout successfully', async () => {
      const targetLayout = createTestLayout('Second Layout');
      vi.mocked(storage.loadLayoutAsync).mockResolvedValue(targetLayout);

      const { result } = renderHook(() => useLayoutSwitcher());

      let switchResult: Awaited<ReturnType<typeof result.current.switchLayout>>;
      await act(async () => {
        switchResult = await result.current.switchLayout(SECOND_LAYOUT_ID);
      });

      expectOk(switchResult!);
      expect(useLayoutStore.getState().activeLayoutId).toBe(SECOND_LAYOUT_ID);
    });

    it('returns error for non-existent layout', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      let switchResult: Awaited<ReturnType<typeof result.current.switchLayout>>;
      await act(async () => {
        switchResult = await result.current.switchLayout(toLayoutId('non-existent-id'));
      });

      const error = expectErr(switchResult!);
      expect(error.code).toBe('LAYOUT_INVALID_OPERATION');
    });

    it('returns error when layout fails to load', async () => {
      // Mock switchActiveLayout to return an error (target layout not found) - use Once to not affect other tests
      vi.mocked(storage.switchActiveLayout).mockResolvedValueOnce({
        ok: false,
        error: storageNotFound(`gridfinity-layout-${SECOND_LAYOUT_ID}`),
      });

      const { result } = renderHook(() => useLayoutSwitcher());

      let switchResult: Awaited<ReturnType<typeof result.current.switchLayout>>;
      await act(async () => {
        switchResult = await result.current.switchLayout(SECOND_LAYOUT_ID);
      });

      const error = expectErr(switchResult!);
      expect(error.code).toBe('STORAGE_NOT_FOUND');
    });

    // A switch writes the open layout before it can fail, so storage may then
    // hold that copy and not the pulled one.
    it('stops counting the open layout as stored once a switch writes it', async () => {
      const openId = useLayoutStore.getState().activeLayoutId;
      if (openId === null) throw new Error('no open layout');
      const pulled = useLayoutStore.getState().layout;
      notePulledCopy(openId, Date.now(), pulled);
      act(() => {
        layoutCommands.setName('edited');
      });
      vi.mocked(storage.switchActiveLayout).mockResolvedValueOnce(
        err(storageUnavailable('indexedDB'))
      );
      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.switchLayout(SECOND_LAYOUT_ID);
      });
      act(() => {
        useLayoutStore.setState({ layout: pulled });
      });

      expect(useLayoutStore.getState().activeLayoutId).toBe(openId);
      expect(isStoredCopy(readOpenLayout())).toBe(false);
    });

    it('saves current layout before switching', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.switchLayout(SECOND_LAYOUT_ID);
      });

      // switchActiveLayout saves the current layout atomically
      expect(storage.switchActiveLayout).toHaveBeenCalledWith(
        { id: TEST_LAYOUT_ID, layout: expect.any(Object) },
        SECOND_LAYOUT_ID,
        expect.any(Object)
      );
    });

    it('saves nothing when nobody edited the layout that closes', async () => {
      noteStoredCopy(TEST_LAYOUT_ID, useLayoutStore.getState().layout);
      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.switchLayout(SECOND_LAYOUT_ID);
      });

      expect(storage.switchActiveLayout).toHaveBeenCalledWith(
        null,
        SECOND_LAYOUT_ID,
        expect.any(Object)
      );
    });

    // The editor stays live while storage works, so an edit can land in that time.
    const editDuringSwitch = (changes: Partial<SwitchResult> = {}): void => {
      const stub = vi.mocked(storage.switchActiveLayout).getMockImplementation();
      vi.mocked(storage.switchActiveLayout).mockImplementationOnce(async (...args) => {
        if (!stub) throw new Error('no stub');
        const switched = expectOk(await stub(...args));
        const { layout } = useLayoutStore.getState();
        useLayoutStore.setState({ layout: { ...layout, name: 'Late edit' } });
        return ok({ ...switched, ...changes });
      });
    };
    const switchTo = async (): Promise<boolean> => {
      const { result } = renderHook(() => useLayoutSwitcher());
      let switched = false;
      await act(async () => {
        switched = (await result.current.switchLayout(SECOND_LAYOUT_ID)).ok;
      });
      return switched;
    };

    it('saves an edit made during the switch, and opens the target as the last round read it', async () => {
      editDuringSwitch({ targetLayout: createTestLayout('Old target') });
      expect(await switchTo()).toBe(true);
      expect(storage.switchActiveLayout).toHaveBeenLastCalledWith(
        { id: TEST_LAYOUT_ID, layout: expect.objectContaining({ name: 'Late edit' }) },
        SECOND_LAYOUT_ID,
        expect.anything()
      );
      expect(useLayoutStore.getState()).toMatchObject({
        activeLayoutId: SECOND_LAYOUT_ID,
        layout: { name: 'Target Layout' },
      });
    });

    // Another tab's entry would let the late save pass the check for a newer copy.
    it('saves a late edit from the entry of its own copy, not from a later one', async () => {
      const { library } = useLibraryStore.getState();
      const [entry, second] = library.entries;
      const savedEntry = { ...entry, modifiedAt: 500 };
      editDuringSwitch({
        savedEntry,
        library: { ...library, entries: [{ ...entry, modifiedAt: 900 }, second] },
      });
      expect(await switchTo()).toBe(true);
      const [, , from] = vi.mocked(storage.switchActiveLayout).mock.lastCall ?? [];
      expect(from?.entries.find(({ id }) => id === TEST_LAYOUT_ID)?.modifiedAt).toBe(500);
    });

    it('stays on the layout and its preview when an edit made during the switch does not save', async () => {
      const clear = vi.spyOn(useSharedPreviewStore.getState(), 'clearSharedLayoutPreview');
      const failing = err(storageUnavailable('indexedDB'));
      const stub = vi.mocked(storage.switchActiveLayout).getMockImplementation();
      if (!stub) throw new Error('no stub');
      vi.mocked(storage.switchActiveLayout)
        .mockImplementationOnce(async (...args) => {
          const switched = await stub(...args);
          const { layout } = useLayoutStore.getState();
          useLayoutStore.setState({ layout: { ...layout, name: 'Late edit' } });
          return switched;
        })
        .mockResolvedValueOnce(failing);
      expect(await switchTo()).toBe(false);
      expect(useLayoutStore.getState()).toMatchObject({
        activeLayoutId: TEST_LAYOUT_ID,
        layout: { name: 'Late edit' },
      });
      expect(useLibraryStore.getState().library.activeLayoutId).toBe(TEST_LAYOUT_ID);
      expect(clear).not.toHaveBeenCalled();
      const [stored] = vi.mocked(storage.saveLibraryOverStored).mock.lastCall ?? [];
      expect(stored?.activeLayoutId).toBe(TEST_LAYOUT_ID);
    });

    it('clears selection on switch', async () => {
      useSelectionStore.setState({ selectedBinIds: [binId('bin-1'), binId('bin-2')] });

      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.switchLayout(SECOND_LAYOUT_ID);
      });

      expect(useSelectionStore.getState().selectedBinIds).toEqual([]);
    });

    it('clears undo history on switch', async () => {
      // Set up initial history state
      useHistoryStore.setState({
        past: [{ layout: createDefaultLayout(), commandType: 'bin.add' as const }],
        future: [{ layout: createDefaultLayout(), commandType: 'bin.add' as const }],
        canUndo: true,
        canRedo: true,
      });

      const { result } = renderHook(() => useLayoutSwitcher());

      // Verify history state before
      expect(useHistoryStore.getState().past.length).toBe(1);
      expect(useHistoryStore.getState().future.length).toBe(1);

      await act(async () => {
        await result.current.switchLayout(SECOND_LAYOUT_ID);
      });

      // Verify history was cleared after switch
      expect(useHistoryStore.getState().past).toEqual([]);
      expect(useHistoryStore.getState().future).toEqual([]);
      expect(useHistoryStore.getState().canUndo).toBe(false);
      expect(useHistoryStore.getState().canRedo).toBe(false);
    });

    it('sets active layer and category from new layout', async () => {
      // Mock switchActiveLayout to return a specific layout
      const targetLayout = createTestLayout('Second');
      targetLayout.layers = [
        { id: layerId('new-layer'), name: 'New Layer', height: heightUnits(5) },
      ];
      targetLayout.categories = [{ id: categoryId('new-cat'), name: 'New Cat', color: '#fff' }];

      vi.mocked(storage.switchActiveLayout).mockResolvedValueOnce({
        ok: true,
        value: {
          library: useLibraryStore.getState().library,
          targetLayout,
          targetEntry: createTestEntry(SECOND_LAYOUT_ID, 'Second Layout'),
        },
      });

      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.switchLayout(SECOND_LAYOUT_ID);
      });

      expect(useSelectionStore.getState().activeLayerId).toBe('new-layer');
      expect(useSelectionStore.getState().activeCategoryId).toBe('new-cat');
    });

    it('clears sharedLayoutPreview state when switching', async () => {
      // Set up shared layout preview state
      const mockLayout = createTestLayout('Shared');
      useSharedPreviewStore.setState({
        sharedPreview: {
          layout: mockLayout,
          originalName: 'Shared Layout',
          authorName: null,
          cloudShareId: null,
          permission: null,
        },
      });

      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.switchLayout(SECOND_LAYOUT_ID);
      });

      expect(useSharedPreviewStore.getState().sharedPreview).toBeNull();
    });

    describe('with an edited preview open', () => {
      beforeEach(() => {
        const shared = createTestLayout('Shared');
        useSharedPreviewStore.getState().setSharedLayoutPreview(shared, 'Shared');
        useLayoutStore.setState({
          activeLayoutId: SHARED_PREVIEW_ID,
          layout: { ...shared, name: 'Edited' },
        });
      });

      const answer = (leave: boolean): void =>
        useSharedPreviewStore.getState().leaveQuestion?.(leave);

      it.each(['switchLayout', 'createNewLayout'] as const)(
        'asks before %s, and keeps the preview on a no',
        async (action) => {
          const { result } = renderHook(() => useLayoutSwitcher());
          const start = () => result.current[action](SECOND_LAYOUT_ID);
          await act(async () => {
            const kept = start();
            answer(false);
            expect(await kept).toEqual(err(PREVIEW_KEPT));
          });
          expect(storage.switchActiveLayout).not.toHaveBeenCalled();
          expect(storage.createLayoutEntry).not.toHaveBeenCalled();
          expect(useLayoutStore.getState().layout.name).toBe('Edited');
          expect(toastMessages()).toEqual([]);

          await act(async () => {
            const left = start();
            answer(true);
            await left;
          });
          expect(useSharedPreviewStore.getState().sharedPreview).toBeNull();
        }
      );

      const editAgain = (): void =>
        useLayoutStore.setState((state) => ({ layout: { ...state.layout, name: 'Later' } }));

      it.each([
        ['switchLayout', 'switchActiveLayout'],
        ['createNewLayout', 'createLayoutEntry'],
      ] as const)('%s keeps an edit that lands while storage works', async (action, write) => {
        const mock = vi.mocked<(...args: never[]) => unknown>(storage[write]);
        const works = mock.getMockImplementation();
        mock.mockImplementationOnce((...args) => {
          editAgain();
          return works?.(...args);
        });
        vi.mocked(storage.saveLibraryOverStored).mockClear();
        const { result } = renderHook(() => useLayoutSwitcher());
        await act(async () => {
          const left = result.current[action](SECOND_LAYOUT_ID);
          answer(true);
          expect(await left).toEqual(err(PREVIEW_KEPT));
        });
        expect(useLayoutStore.getState().layout.name).toBe('Later');
        expect(useSharedPreviewStore.getState().sharedPreview).not.toBeNull();
        expect(previewEdited()).toBe(true);
        expect(toastMessages()).toEqual([]);
        // A reload opens the layout that was active before.
        expect(vi.mocked(storage.saveLibraryOverStored).mock.lastCall?.[0]).toMatchObject({
          activeLayoutId: TEST_LAYOUT_ID,
        });
      });

      it('creates no layout when an edit lands before its turn to write', async () => {
        const { result } = renderHook(() => useLayoutSwitcher());
        await act(async () => {
          const otherWrite = queueLibraryWrite(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
            editAgain();
          });
          const left = result.current.createNewLayout();
          answer(true);
          expect(await left).toEqual(err(PREVIEW_KEPT));
          await otherWrite;
        });
        expect(storage.createLayoutEntry).not.toHaveBeenCalled();
        expect(useLayoutStore.getState().layout.name).toBe('Later');
      });

      it('keeps a preview that opened, with an edit, during the last save of the other layout', async () => {
        const preview = useLayoutStore.getState();
        const open = createTestLayout('Open');
        useLayoutStore.setState({ activeLayoutId: TEST_LAYOUT_ID, layout: open });
        const save = vi.mocked<(...args: never[]) => unknown>(storage.saveLayoutWithMetadata);
        const saves = save.getMockImplementation();
        const { result } = renderHook(() => useLayoutSwitcher());
        const create = vi.mocked<(...args: never[]) => unknown>(storage.createLayoutEntry);
        const creates = create.getMockImplementation();
        create.mockImplementationOnce((...args) => {
          useLayoutStore.setState({ layout: { ...open, name: 'Late edit' } });
          save.mockImplementationOnce((...saved) => {
            useLayoutStore.setState({
              activeLayoutId: preview.activeLayoutId,
              layout: preview.layout,
            });
            return saves?.(...saved);
          });
          return creates?.(...args);
        });
        await act(async () => {
          expect(await result.current.createNewLayout()).toEqual(err(PREVIEW_KEPT));
        });
        expect(useLayoutStore.getState().layout.name).toBe('Edited');
        expect(useSharedPreviewStore.getState().sharedPreview).not.toBeNull();
      });

      it('asks again after a switch that failed', async () => {
        vi.mocked(storage.switchActiveLayout).mockResolvedValueOnce(err(storageNotSaved()));
        const { result } = renderHook(() => useLayoutSwitcher());
        await act(async () => {
          const left = result.current.switchLayout(SECOND_LAYOUT_ID);
          answer(true);
          expect((await left).ok).toBe(false);
        });
        expect(previewEdited()).toBe(true);
        expect(toastMessages()).toHaveLength(1);
      });

      it('stays open when the layout behind it is deleted', async () => {
        vi.mocked(storage.deleteLayoutWithEntry).mockResolvedValueOnce(
          ok({ library: useLibraryStore.getState().library, newActiveId: SECOND_LAYOUT_ID })
        );
        const { result } = renderHook(() => useLayoutSwitcher());
        await act(async () => {
          expectOk(await result.current.deleteLayout(TEST_LAYOUT_ID));
        });
        expect(useSharedPreviewStore.getState().leaveQuestion).toBeNull();
        expect(useLayoutStore.getState().layout.name).toBe('Edited');
        expect(toastMessages()).toEqual(['Deleted "Test Layout"']);
      });
    });

    it('skips saving when current layout is __shared_preview__', async () => {
      // Set current layout ID to shared preview
      useLayoutStore.setState({ activeLayoutId: SHARED_PREVIEW_ID });

      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.switchLayout(SECOND_LAYOUT_ID);
      });

      // Should have called with __shared_preview__ as fromId but that's ok
      // The important thing is switchActiveLayout handles this properly
      expect(storage.switchActiveLayout).toHaveBeenCalled();
    });
  });

  describe('createNewLayout', () => {
    it('stops when the save of the open layout still finds a later save after the catch-up', async () => {
      const refused = err(storageNewerCopy('gridfinity-layout-test'));
      vi.mocked(storage.saveLayoutWithMetadata)
        .mockResolvedValueOnce(refused)
        .mockResolvedValueOnce(refused);
      const { result } = renderHook(() => useLayoutSwitcher());

      let created: Awaited<ReturnType<typeof result.current.createNewLayout>> | undefined;
      await act(async () => {
        created = await result.current.createNewLayout('New');
      });

      expect(created && expectErr(created).code).toBe('STORAGE_NEWER_COPY');
      expect(storage.saveLayoutWithMetadata).toHaveBeenCalledTimes(2);
      expect(storage.createLayoutEntry).not.toHaveBeenCalled();
      expect(useLayoutStore.getState().activeLayoutId).toBe(TEST_LAYOUT_ID);
    });

    it('stops when the open layout does not save', async () => {
      vi.mocked(storage.saveLayoutWithMetadata).mockResolvedValueOnce(
        err(storageUnavailable('indexedDB'))
      );
      const { result } = renderHook(() => useLayoutSwitcher());
      await act(async () => {
        expectErr(await result.current.createNewLayout('New'));
      });
      expect(storage.createLayoutEntry).not.toHaveBeenCalled();
      expect(useLayoutStore.getState().activeLayoutId).toBe(TEST_LAYOUT_ID);
    });

    it('saves an edit made while the new layout is written', async () => {
      const create = vi.mocked(storage.createLayoutEntry).getMockImplementation();
      vi.mocked(storage.createLayoutEntry).mockImplementationOnce(async (...args) => {
        const created = await create?.(...args);
        const { layout } = useLayoutStore.getState();
        useLayoutStore.setState({ layout: { ...layout, name: 'Late edit' } });
        if (!created) throw new Error('no stub');
        return created;
      });
      const { result } = renderHook(() => useLayoutSwitcher());
      await act(async () => {
        expectOk(await result.current.createNewLayout('New'));
      });
      expect(storage.saveLayoutWithMetadata).toHaveBeenCalledWith(
        TEST_LAYOUT_ID,
        expect.objectContaining({ name: 'Late edit' }),
        expect.anything()
      );
      expect(useLayoutStore.getState().layout.name).toBe('New');
      expect(useLibraryStore.getState().library.activeLayoutId).toBe('new-layout-id');
      // The late save writes the library too, and a reload opens the layout that it names.
      const [, , written] = vi.mocked(storage.saveLayoutWithMetadata).mock.lastCall ?? [];
      expect(written?.activeLayoutId).toBe('new-layout-id');
    });

    it('saves a late edit from the entry of its own copy, not from another tab', async () => {
      const create = vi.mocked(storage.createLayoutEntry).getMockImplementation();
      const own = useLibraryStore.getState().library.entries[0].modifiedAt;
      vi.mocked(storage.createLayoutEntry).mockImplementationOnce(async (...args) => {
        if (!create) throw new Error('no stub');
        const created = expectOk(await create(...args));
        const { layout } = useLayoutStore.getState();
        useLayoutStore.setState({ layout: { ...layout, name: 'Late edit' } });
        const entries = created.library.entries.map((entry) =>
          entry.id === TEST_LAYOUT_ID ? { ...entry, modifiedAt: own + 900 } : entry
        );
        return ok({ ...created, library: { ...created.library, entries } });
      });
      const { result } = renderHook(() => useLayoutSwitcher());
      await act(async () => {
        await result.current.createNewLayout('New');
      });
      const [, , from] = vi.mocked(storage.saveLayoutWithMetadata).mock.lastCall ?? [];
      expect(from?.entries.find(({ id }) => id === TEST_LAYOUT_ID)?.modifiedAt).toBe(own);
    });

    it('opens the new layout with the entry of its own copy, not a later one from another tab', async () => {
      const create = vi.mocked(storage.createLayoutEntry).getMockImplementation();
      const save = vi.mocked(storage.saveLayoutWithMetadata).getMockImplementation();
      let own: number | undefined;
      vi.mocked(storage.createLayoutEntry).mockImplementationOnce(async (...args) => {
        if (!create) throw new Error('no stub');
        const created = await create(...args);
        own = expectOk(created).library.entries.find(
          ({ id }) => id === 'new-layout-id'
        )?.modifiedAt;
        const { layout } = useLayoutStore.getState();
        useLayoutStore.setState({ layout: { ...layout, name: 'Late edit' } });
        vi.mocked(storage.saveLayoutWithMetadata).mockImplementationOnce(async (...saving) => {
          if (!save) throw new Error('no stub');
          const saved = expectOk(await save(...saving));
          const entries = saved.library.entries.map((entry) =>
            entry.id === 'new-layout-id' ? { ...entry, modifiedAt: entry.modifiedAt + 900 } : entry
          );
          return ok({ ...saved, library: { ...saved.library, entries } });
        });
        return created;
      });
      const { result } = renderHook(() => useLayoutSwitcher());
      await act(async () => {
        expectOk(await result.current.createNewLayout('New'));
      });
      const { entries } = useLibraryStore.getState().library;
      expect(own).toBeDefined();
      expect(entries.find(({ id }) => id === 'new-layout-id')?.modifiedAt).toBe(own);
    });

    it('lists the new layout, and stays, when a late edit does not save', async () => {
      const own = useLibraryStore.getState().library.entries[0].modifiedAt;
      const create = vi.mocked(storage.createLayoutEntry).getMockImplementation();
      vi.mocked(storage.createLayoutEntry).mockImplementationOnce(async (...args) => {
        const created = await create?.(...args);
        const { layout } = useLayoutStore.getState();
        useLayoutStore.setState({ layout: { ...layout, name: 'Late edit' } });
        vi.mocked(storage.saveLayoutWithMetadata).mockResolvedValueOnce(
          err(storageUnavailable('indexedDB'))
        );
        if (!created) throw new Error('no stub');
        const { library } = expectOk(created);
        const entries = library.entries.map((entry) =>
          entry.id === TEST_LAYOUT_ID ? { ...entry, modifiedAt: own + 900 } : entry
        );
        return ok({ ...expectOk(created), library: { ...library, entries } });
      });
      const { result } = renderHook(() => useLayoutSwitcher());
      await act(async () => {
        expectErr(await result.current.createNewLayout('New'));
      });
      expect(useLayoutStore.getState().layout.name).toBe('Late edit');
      const { activeLayoutId, entries } = useLibraryStore.getState().library;
      expect(activeLayoutId).toBe(TEST_LAYOUT_ID);
      expect(entries.map(({ name }) => name)).toContain('New');
      // Another tab's entry here would let the next save go over that tab's work.
      expect(entries.find(({ id }) => id === TEST_LAYOUT_ID)?.modifiedAt).toBe(own);
      const [stored] = vi.mocked(storage.saveLibraryOverStored).mock.lastCall ?? [];
      expect(stored?.activeLayoutId).toBe(TEST_LAYOUT_ID);
    });

    function previewShare(permission: 'view' | 'edit'): void {
      useSharedPreviewStore.setState({
        sharedPreview: {
          layout: createTestLayout('Shared'),
          originalName: 'Shared Layout',
          authorName: null,
          cloudShareId: 'share-1',
          permission,
        },
      });
    }

    it.each(['view', 'edit'] as const)(
      'leaves the %s shared preview when it opens the new layout',
      async (permission) => {
        previewShare(permission);
        const { result } = renderHook(() => useLayoutSwitcher());

        await act(async () => {
          expectOk(await result.current.createNewLayout('New'));
        });

        expect(useSharedPreviewStore.getState().sharedPreview).toBeNull();
      }
    );

    it('keeps the shared preview when the creation fails', async () => {
      previewShare('edit');
      vi.mocked(storage.createLayoutEntry).mockResolvedValueOnce(
        err(storageNotFound('gridfinity-layout-new'))
      );
      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.createNewLayout('New');
      });

      expect(useSharedPreviewStore.getState().sharedPreview?.cloudShareId).toBe('share-1');
    });

    it('creates new layout and switches to it', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      let createResult: Awaited<ReturnType<typeof result.current.createNewLayout>> | undefined;
      await act(async () => {
        createResult = await result.current.createNewLayout('My New Layout');
      });

      if (!createResult) throw new Error('createNewLayout never resolved');
      const value = expectOk(createResult);
      expect(value).toBeDefined();
      expect(useLayoutStore.getState().layout.name).toBe('My New Layout');
    });

    it('saves current layout before creating new', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.createNewLayout('New');
      });

      // Should have saved current layout first using atomic save
      expect(storage.saveLayoutWithMetadata).toHaveBeenCalledWith(
        TEST_LAYOUT_ID,
        expect.any(Object),
        expect.any(Object)
      );
    });

    it('creates the entry as the active layout, so library-keyed features follow the switch', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.createNewLayout('New');
      });

      expect(storage.createLayoutEntry).toHaveBeenCalledWith(
        expect.any(Object),
        expect.any(Object),
        expect.objectContaining({ activate: true })
      );
      expect(useLibraryStore.getState().library.activeLayoutId).toBe('new-layout-id');
    });

    it('adds entry to library', async () => {
      const entriesBefore = useLibraryStore.getState().library.entries.length;

      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.createNewLayout('New layout');
      });

      expect(useLibraryStore.getState().library.entries.length).toBe(entriesBefore + 1);
    });

    it('shows success toast', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.createNewLayout('New');
      });

      const toasts = useToastStore.getState().toasts;
      expect(toasts.some((t) => t.message.includes('created'))).toBe(true);
    });

    it('starts one creation while another is still pending, from any caller', async () => {
      const keyboard = renderHook(() => useLayoutSwitcher());
      const layoutManager = renderHook(() => useLayoutSwitcher());

      let results: Awaited<ReturnType<typeof keyboard.result.current.createNewLayout>>[] = [];
      await act(async () => {
        results = await Promise.all([
          keyboard.result.current.createNewLayout(),
          layoutManager.result.current.createNewLayout(),
          keyboard.result.current.createNewLayout(),
        ]);
      });

      expect(storage.createLayoutEntry).toHaveBeenCalledTimes(1);
      expect(results.map((r) => expectOk(r))).toEqual([
        'new-layout-id',
        'new-layout-id',
        'new-layout-id',
      ]);
    });

    it('starts a new creation once the pending one settles', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.createNewLayout();
      });
      await act(async () => {
        await result.current.createNewLayout();
      });

      expect(storage.createLayoutEntry).toHaveBeenCalledTimes(2);
    });

    it('says the layout limit is reached when the library is full', async () => {
      vi.mocked(storage.createLayoutEntry).mockResolvedValueOnce(err(layoutLibraryLimit(500, 500)));
      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.createNewLayout('New');
      });

      expect(toastMessages()).toEqual([LIMIT_MESSAGE]);
    });

    it('keeps the plain failure message for any other error', async () => {
      vi.mocked(storage.createLayoutEntry).mockResolvedValueOnce(
        err(storageNotFound('gridfinity-layout-new'))
      );
      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.createNewLayout('New');
      });

      expect(toastMessages()).toEqual(['Failed to create layout']);
    });

    it('uses default name if none provided', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.createNewLayout();
      });

      expect(useLayoutStore.getState().layout.name).toBe('Untitled layout');
    });
  });

  describe('deleteLayout', () => {
    it('deletes layout successfully', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      let deleteResult: Awaited<ReturnType<typeof result.current.deleteLayout>>;
      await act(async () => {
        deleteResult = await result.current.deleteLayout(SECOND_LAYOUT_ID);
      });

      expectOk(deleteResult!);
      // Uses atomic delete which handles storage and library together
      expect(storage.deleteLayoutWithEntry).toHaveBeenCalledWith(
        SECOND_LAYOUT_ID,
        expect.any(Object)
      );
    });

    it('cannot delete the only layout', async () => {
      useLibraryStore.setState({
        library: createTestLibrary([createTestEntry(TEST_LAYOUT_ID, 'Only Layout')]),
        isLoaded: true,
      });

      const { result } = renderHook(() => useLayoutSwitcher());

      let deleteResult: Awaited<ReturnType<typeof result.current.deleteLayout>>;
      await act(async () => {
        deleteResult = await result.current.deleteLayout(TEST_LAYOUT_ID);
      });

      const error = expectErr(deleteResult!);
      expect(error.code).toBe('LAYOUT_LAST_ENTITY');
    });

    it('switches to another layout when deleting active', async () => {
      // Ensure we start with TEST_LAYOUT_ID as active
      expect(useLayoutStore.getState().activeLayoutId).toBe(TEST_LAYOUT_ID);

      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.deleteLayout(TEST_LAYOUT_ID);
      });

      // After deleting the active layout, deleteLayoutWithEntry returns newActiveId
      // which triggers switchLayout, which calls switchActiveLayout and importLayout
      expect(storage.deleteLayoutWithEntry).toHaveBeenCalledWith(
        TEST_LAYOUT_ID,
        expect.any(Object)
      );

      // switchActiveLayout should have been called to switch to the new active layout
      expect(storage.switchActiveLayout).toHaveBeenCalledWith(
        { id: TEST_LAYOUT_ID, layout: expect.any(Object) },
        SECOND_LAYOUT_ID,
        expect.any(Object)
      );

      // importLayout should have set activeLayoutId to SECOND_LAYOUT_ID
      const currentActiveId = useLayoutStore.getState().activeLayoutId;
      expect(currentActiveId).toBe(SECOND_LAYOUT_ID);
    });

    it('shows success toast', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.deleteLayout(SECOND_LAYOUT_ID);
      });

      expect(toastMessages()).toEqual(['Deleted "Second Layout"']);
    });

    it('names each deleted layout, the open one by its name in the editor', async () => {
      useLibraryStore.setState({
        library: createTestLibrary([
          createTestEntry(TEST_LAYOUT_ID, 'Old name'),
          createTestEntry(SECOND_LAYOUT_ID, 'Desk'),
          createTestEntry(toLayoutId('third-layout-id'), 'Third Layout'),
        ]),
      });
      useLayoutStore.setState({ layout: createTestLayout('Kitchen drawer') });
      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        expectOk(await result.current.deleteLayout(SECOND_LAYOUT_ID));
      });
      await act(async () => {
        expectOk(await result.current.deleteLayout(TEST_LAYOUT_ID));
      });

      expect([...toastMessages()].sort()).toEqual(['Deleted "Desk"', 'Deleted "Kitchen drawer"']);
    });

    it.each(['', '  '])('uses the default name for a layout with the name "%s"', async (name) => {
      useLibraryStore.setState({
        library: createTestLibrary([
          createTestEntry(TEST_LAYOUT_ID, 'Test Layout'),
          createTestEntry(SECOND_LAYOUT_ID, name),
        ]),
      });
      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        expectOk(await result.current.deleteLayout(SECOND_LAYOUT_ID));
      });

      expect(toastMessages()).toEqual(['Deleted "Untitled layout"']);
    });
  });

  describe('duplicateLayout', () => {
    it('duplicates layout successfully', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      let dupResult: Awaited<ReturnType<typeof result.current.duplicateLayout>>;
      await act(async () => {
        dupResult = await result.current.duplicateLayout(TEST_LAYOUT_ID);
      });

      const value = expectOk(dupResult!);
      expect(value).toBeDefined();
    });

    it('returns error for non-existent layout', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      let dupResult: Awaited<ReturnType<typeof result.current.duplicateLayout>>;
      await act(async () => {
        dupResult = await result.current.duplicateLayout(toLayoutId('non-existent'));
      });

      const error = expectErr(dupResult!);
      expect(error.code).toBe('LAYOUT_INVALID_OPERATION');
    });

    it('returns error when source layout fails to load', async () => {
      // Mock duplicateLayoutEntry to fail
      vi.mocked(storage.duplicateLayoutEntry).mockResolvedValueOnce({
        ok: false,
        error: storageNotFound(`gridfinity-layout-${TEST_LAYOUT_ID}`),
      });

      const { result } = renderHook(() => useLayoutSwitcher());

      let dupResult: Awaited<ReturnType<typeof result.current.duplicateLayout>>;
      await act(async () => {
        dupResult = await result.current.duplicateLayout(TEST_LAYOUT_ID);
      });

      const error = expectErr(dupResult!);
      expect(error.code).toBe('STORAGE_NOT_FOUND');
      expect(toastMessages()).toEqual(['Failed to duplicate layout']);
    });

    it('says the layout limit is reached when the library is full', async () => {
      vi.mocked(storage.duplicateLayoutEntry).mockResolvedValueOnce(
        err(layoutLibraryLimit(500, 500))
      );
      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.duplicateLayout(TEST_LAYOUT_ID);
      });

      expect(toastMessages()).toEqual([LIMIT_MESSAGE]);
    });

    it('saves duplicated layout with (copy) suffix', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.duplicateLayout(TEST_LAYOUT_ID);
      });

      // Uses atomic duplicate which handles naming
      expect(storage.duplicateLayoutEntry).toHaveBeenCalledWith(
        TEST_LAYOUT_ID,
        expect.any(Object),
        undefined
      );
    });
  });

  describe('renameLayout', () => {
    it('renames layout entry', () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      act(() => {
        result.current.renameLayout(TEST_LAYOUT_ID, 'Renamed Layout');
      });

      const entry = useLibraryStore.getState().getEntry(TEST_LAYOUT_ID);
      expect(entry?.name).toBe('Renamed Layout');
    });

    it('updates layout store name if renaming active layout', () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      act(() => {
        result.current.renameLayout(TEST_LAYOUT_ID, 'New Name');
      });

      expect(useLayoutStore.getState().layout.name).toBe('New Name');
    });

    it('does not update layout store if renaming inactive layout', () => {
      const originalName = useLayoutStore.getState().layout.name;

      const { result } = renderHook(() => useLayoutSwitcher());

      act(() => {
        result.current.renameLayout(SECOND_LAYOUT_ID, 'Other Name');
      });

      expect(useLayoutStore.getState().layout.name).toBe(originalName);
    });
  });

  describe('saveCurrentLayout', () => {
    it('saves layout to storage', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.saveCurrentLayout();
      });

      // Uses atomic save with metadata
      expect(storage.saveLayoutWithMetadata).toHaveBeenCalledWith(
        TEST_LAYOUT_ID,
        expect.any(Object),
        expect.any(Object)
      );
    });

    it('updates library entry', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());
      const beforeModifiedAt = useLibraryStore.getState().getEntry(TEST_LAYOUT_ID)?.modifiedAt;

      await act(async () => {
        await result.current.saveCurrentLayout();
      });

      const afterModifiedAt = useLibraryStore.getState().getEntry(TEST_LAYOUT_ID)?.modifiedAt;
      expect(afterModifiedAt).toBeGreaterThanOrEqual(beforeModifiedAt!);
    });

    it('does nothing if no activeLayoutId', async () => {
      useLayoutStore.setState({ activeLayoutId: null });

      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.saveCurrentLayout();
      });

      expect(storage.saveLayoutWithMetadata).not.toHaveBeenCalled();
    });
  });

  describe('importLayoutFromJSON', () => {
    it('imports layout and adds to library', async () => {
      const importedLayout = createTestLayout('Imported Layout');
      const entriesBefore = useLibraryStore.getState().library.entries.length;

      const { result } = renderHook(() => useLayoutSwitcher());

      let importResult: Awaited<ReturnType<typeof result.current.importLayoutFromJSON>>;
      await act(async () => {
        importResult = await result.current.importLayoutFromJSON(importedLayout);
      });

      expectOk(importResult!);
      expect(useLibraryStore.getState().library.entries.length).toBe(entriesBefore + 1);
    });

    it('saves imported layout to storage', async () => {
      const importedLayout = createTestLayout('Imported');

      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.importLayoutFromJSON(importedLayout);
      });

      // Uses createLayoutEntry which handles storage atomically
      expect(storage.createLayoutEntry).toHaveBeenCalledWith(
        importedLayout,
        expect.any(Object),
        expect.objectContaining({ name: 'Imported' })
      );
    });

    it('says the layout limit is reached when the library is full', async () => {
      vi.mocked(storage.createLayoutEntry).mockResolvedValueOnce(err(layoutLibraryLimit(500, 500)));
      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.importLayoutFromJSON(createTestLayout('Imported'));
      });

      expect(toastMessages()).toEqual([LIMIT_MESSAGE]);
    });

    it('adds forkedFrom metadata if provided', async () => {
      const importedLayout = createTestLayout('Forked');

      const { result } = renderHook(() => useLayoutSwitcher());

      let importResult: Awaited<ReturnType<typeof result.current.importLayoutFromJSON>>;
      await act(async () => {
        importResult = await result.current.importLayoutFromJSON(importedLayout, {
          name: 'Original Layout',
          author: 'Original Author',
        });
      });

      expectOk(importResult!);
      // createLayoutEntry should be called with forkedFrom in options
      expect(storage.createLayoutEntry).toHaveBeenCalledWith(
        importedLayout,
        expect.any(Object),
        expect.objectContaining({
          forkedFrom: { name: 'Original Layout', author: 'Original Author' },
        })
      );
    });

    it('shows success toast', async () => {
      const importedLayout = createTestLayout('Imported');

      const { result } = renderHook(() => useLayoutSwitcher());

      await act(async () => {
        await result.current.importLayoutFromJSON(importedLayout);
      });

      const toasts = useToastStore.getState().toasts;
      expect(toasts.some((t) => t.message.includes('Imported'))).toBe(true);
    });
  });

  describe('race condition prevention', () => {
    it('uses fresh layout state when switching (not stale closure)', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      // Modify the layout in the store after the hook was rendered
      // This simulates auto-save or another component updating the layout
      const modifiedLayout = createTestLayout('Modified Layout');
      modifiedLayout.drawer = { ...modifiedLayout.drawer, width: gridUnits(20) };

      // Update store directly (simulating external mutation)
      useLayoutStore.setState({ layout: modifiedLayout });

      await act(async () => {
        await result.current.switchLayout(SECOND_LAYOUT_ID);
      });

      // switchActiveLayout should have been called with the FRESH layout (width: 20)
      // not the stale closure value from when the hook was rendered
      expect(storage.switchActiveLayout).toHaveBeenCalledWith(
        { id: TEST_LAYOUT_ID, layout: modifiedLayout },
        SECOND_LAYOUT_ID,
        expect.any(Object)
      );
    });

    it('uses fresh library state when switching (not stale closure)', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      // Add a new entry to library after hook was rendered
      // This simulates another operation adding a layout
      const newEntry = createTestEntry(toLayoutId('third-layout-id'), 'Third Layout');
      const currentLibrary = useLibraryStore.getState().library;
      act(() => {
        useLibraryStore.setState({
          library: {
            ...currentLibrary,
            entries: [...currentLibrary.entries, newEntry],
          },
        });
      });

      await act(async () => {
        await result.current.switchLayout(SECOND_LAYOUT_ID);
      });

      // switchActiveLayout should be called with the FRESH library (3 entries)
      expect(storage.switchActiveLayout).toHaveBeenCalledWith(
        { id: TEST_LAYOUT_ID, layout: expect.any(Object) },
        SECOND_LAYOUT_ID,
        expect.objectContaining({
          entries: expect.arrayContaining([expect.objectContaining({ id: 'third-layout-id' })]),
        })
      );
    });

    it('uses fresh library state when creating new layout', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      // Modify library after hook was rendered
      const currentLibrary = useLibraryStore.getState().library;
      act(() => {
        useLibraryStore.setState({
          library: {
            ...currentLibrary,
            settings: { authorName: 'Updated Author' },
          },
        });
      });

      await act(async () => {
        await result.current.createNewLayout('New layout');
      });

      // createLayoutEntry should be called with the FRESH library settings
      expect(storage.createLayoutEntry).toHaveBeenCalledWith(
        expect.any(Object),
        expect.objectContaining({
          settings: { authorName: 'Updated Author' },
        }),
        expect.objectContaining({
          author: 'Updated Author',
        })
      );
    });

    it('uses fresh library state when deleting layout', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      // Add a third entry after hook was rendered
      const currentLibrary = useLibraryStore.getState().library;
      const thirdEntry = createTestEntry(toLayoutId('third-layout-id'), 'Third Layout');
      act(() => {
        useLibraryStore.setState({
          library: {
            ...currentLibrary,
            entries: [...currentLibrary.entries, thirdEntry],
          },
        });
      });

      await act(async () => {
        await result.current.deleteLayout(SECOND_LAYOUT_ID);
      });

      // deleteLayoutWithEntry should be called with the FRESH library (3 entries)
      expect(storage.deleteLayoutWithEntry).toHaveBeenCalledWith(
        SECOND_LAYOUT_ID,
        expect.objectContaining({
          entries: expect.arrayContaining([expect.objectContaining({ id: 'third-layout-id' })]),
        })
      );
    });

    it('uses fresh library state when duplicating layout', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      // Modify library settings after hook was rendered
      const currentLibrary = useLibraryStore.getState().library;
      act(() => {
        useLibraryStore.setState({
          library: {
            ...currentLibrary,
            settings: { authorName: 'Fresh Author' },
          },
        });
      });

      await act(async () => {
        await result.current.duplicateLayout(TEST_LAYOUT_ID);
      });

      // duplicateLayoutEntry should be called with the FRESH library
      expect(storage.duplicateLayoutEntry).toHaveBeenCalledWith(
        TEST_LAYOUT_ID,
        expect.objectContaining({
          settings: { authorName: 'Fresh Author' },
        }),
        undefined
      );
    });

    it('uses fresh library state when importing layout', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());
      const importedLayout = createTestLayout('Imported');

      // Modify library settings after hook was rendered
      const currentLibrary = useLibraryStore.getState().library;
      act(() => {
        useLibraryStore.setState({
          library: {
            ...currentLibrary,
            settings: { authorName: 'Import Author' },
          },
        });
      });

      await act(async () => {
        await result.current.importLayoutFromJSON(importedLayout);
      });

      // createLayoutEntry should be called with the FRESH author
      expect(storage.createLayoutEntry).toHaveBeenCalledWith(
        importedLayout,
        expect.any(Object),
        expect.objectContaining({
          author: 'Import Author',
        })
      );
    });

    it('uses fresh state when renaming layout', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      // Add a new entry to library after hook was rendered
      const currentLibrary = useLibraryStore.getState().library;
      const newEntry = createTestEntry(toLayoutId('new-entry-id'), 'New Entry');
      act(() => {
        useLibraryStore.setState({
          library: {
            ...currentLibrary,
            entries: [...currentLibrary.entries, newEntry],
          },
        });
      });

      vi.mocked(storage.loadLayoutAsync).mockResolvedValueOnce(createTestLayout('New Entry'));
      act(() => {
        result.current.renameLayout(toLayoutId('new-entry-id'), 'Renamed Entry');
      });

      await vi.waitFor(() =>
        expect(storage.saveLayoutWithMetadata).toHaveBeenCalledWith(
          'new-entry-id',
          expect.objectContaining({ name: 'Renamed Entry' }),
          expect.objectContaining({
            entries: expect.arrayContaining([expect.objectContaining({ id: 'new-entry-id' })]),
          }),
          expect.any(Object)
        )
      );
    });

    it('saveCurrentLayout uses fresh state', async () => {
      const { result } = renderHook(() => useLayoutSwitcher());

      // Modify layout after hook was rendered
      const modifiedLayout = createTestLayout('Modified');
      modifiedLayout.drawer = { ...modifiedLayout.drawer, depth: gridUnits(15) };
      useLayoutStore.setState({ layout: modifiedLayout });

      await act(async () => {
        await result.current.saveCurrentLayout();
      });

      // saveLayoutWithMetadata should be called with the FRESH layout
      expect(storage.saveLayoutWithMetadata).toHaveBeenCalledWith(
        TEST_LAYOUT_ID,
        expect.objectContaining({
          drawer: expect.objectContaining({ depth: 15 }),
        }),
        expect.any(Object)
      );
    });
  });
});
