import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { err, ok, storageNotFound, storageUnavailable } from '@/core/result';
import { createLayoutEntry } from '@/core/storage';
import { useLayoutStore } from '@/core/store/layout';
import { useLibraryStore } from '@/core/store/library';
import { useToastStore } from '@/core/store/toast';
import { designId } from '@/core/types';
import { useDesignerRouting } from '@/shared/hooks/useDesignerRouting';
import type { ItemKind } from '@/shared/types/item';
import { createTestBin, createTestLayout, expectOk, resetAllStores } from '@/test/testUtils';
import { DEFAULT_BIN_PARAMS } from '../constants/defaults';
import { saveDefaultParams } from '../storage/defaultParamsStorage';
import * as DesignerStorage from '../storage/DesignerStorage';
import { useDesignPreviewStore } from '../store/designPreview';
import type { DesignPreviewSession } from '../store/designPreview';
import { useDesignerStore } from '../store/designer';
import { TEXT_PRESETS } from '../types';
import type { SavedDesign } from '../types';
import {
  _resetDesignSaveGate,
  registerOpenDesignFlush,
  settleDesignSaves,
  trackDesignWrite,
} from './designSaveGate';
import { useDesignerInit } from './useDesignerInit';
import { useNewDesign } from './useNewDesign';

vi.mock('@/features/bin-designer/storage/DesignerStorage');

const design = (id: string, name = 'Untitled Bin'): SavedDesign => ({
  id: designId(id),
  name,
  params: { ...DEFAULT_BIN_PARAMS },
  thumbnail: null,
  exportFileNameConfig: null,
  createdAt: '2026-01-27T00:00:00.000Z',
  updatedAt: '2026-01-27T00:00:00.000Z',
});

const store = () => useDesignerStore.getState();
/** What storage holds for the open design besides the defaults. */
let record: Partial<SavedDesign> = {};
const messages = (): string[] => useToastStore.getState().toasts.map((toast) => toast.message);

describe('useNewDesign', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetAllStores();
    _resetDesignSaveGate();
    useDesignerStore.setState(useDesignerStore.getInitialState());
    window.history.replaceState(null, '', '/designer');
    vi.mocked(DesignerStorage.createNewDesign).mockResolvedValue(ok(design('fresh')));
    vi.mocked(DesignerStorage.loadDesign).mockImplementation((id) =>
      Promise.resolve(ok({ ...design(id), ...record }))
    );
    record = {};
    localStorage.clear();
    useDesignPreviewStore.setState({ session: null });
  });

  it('stores the last edit of the open design, then starts a new one without a question', async () => {
    store().loadDesign(design('open', 'Pens'));
    store().setParam('width', 5);
    const stored: number[] = [];
    const unregister = registerOpenDesignFlush(() => {
      if (stored.length === 0) {
        stored.push(store().params.width);
        trackDesignWrite(Promise.resolve(true));
      }
    });
    const { result } = renderHook(() => useNewDesign());

    let started = false;
    await act(async () => {
      started = await result.current();
    });

    expect(started).toBe(true);
    expect(stored).toEqual([5]);
    expect(store()).toMatchObject({ currentDesignId: null, designName: 'Untitled Bin' });
    expect(store().params.width).toBe(DEFAULT_BIN_PARAMS.width);
    expect(messages()).toEqual(['New design started. The last one is in Saved designs.']);
    unregister();
  });

  it('gives the new design a record after a design was opened through its address', async () => {
    window.history.replaceState(null, '', '/designer?id=open');
    store().loadDesign(design('open', 'Pens'));
    renderHook(() => useDesignerInit());
    const { result } = renderHook(() => useNewDesign());

    await act(async () => {
      await result.current();
    });

    await waitFor(() => expect(store().currentDesignId).toBe('fresh'));
    expect(DesignerStorage.createNewDesign).toHaveBeenCalledOnce();
  });

  it('takes the old design out of the address for every reader of it', async () => {
    window.history.replaceState(null, '', '/designer?id=open');
    store().loadDesign(design('open', 'Pens'));
    const other = renderHook(() => useDesignerRouting());
    const { result } = renderHook(() => useNewDesign());
    await act(async () => {
      await result.current();
    });
    expect(other.result.current.designIdFromUrl).toBeNull();
  });

  it('keeps the open design when its edits cannot be stored', async () => {
    store().loadDesign(design('open', 'Pens'));
    store().setParam('width', 5);
    const unregister = registerOpenDesignFlush(() => trackDesignWrite(Promise.resolve(false)));
    const { result } = renderHook(() => useNewDesign());

    await act(async () => {
      expect(await result.current()).toBe(false);
    });

    expect(store().currentDesignId).toBe('open');
    expect(store().params.width).toBe(5);
    expect(messages()).toEqual(['Save failed']);
    unregister();
  });

  it('stores an edit made while it reads the record, or stays when that fails', async () => {
    store().loadDesign(design('open', 'Pens'));
    vi.mocked(DesignerStorage.loadDesign).mockImplementation((id) => {
      store().setParam('width', 5);
      return Promise.resolve(ok(design(id, 'Pens')));
    });
    const unregister = registerOpenDesignFlush(() => {
      if (store().params.width === 5) trackDesignWrite(Promise.resolve(false));
    });
    const { result } = renderHook(() => useNewDesign());

    await act(async () => {
      expect(await result.current()).toBe(false);
    });

    expect(store()).toMatchObject({ currentDesignId: 'open', params: { width: 5 } });
    unregister();
  });

  it('saves an edited bin that has no record yet before it leaves the editor', async () => {
    vi.mocked(DesignerStorage.saveDesign).mockResolvedValue(ok(design('first')));
    store().setParam('width', 5);
    const { result } = renderHook(() => useNewDesign());

    await act(async () => {
      expect(await result.current()).toBe(true);
    });

    expect(vi.mocked(DesignerStorage.saveDesign).mock.calls[0][0].params?.width).toBe(5);
    expect(store().params.width).toBe(DEFAULT_BIN_PARAMS.width);
  });

  it('keeps an edited bin without a record when that save fails', async () => {
    vi.mocked(DesignerStorage.saveDesign).mockResolvedValue(err(storageUnavailable('indexedDB')));
    store().setParam('width', 5);
    const { result } = renderHook(() => useNewDesign());

    await act(async () => {
      expect(await result.current()).toBe(false);
    });

    expect(store().params.width).toBe(5);
    expect(messages()).toEqual(['Save failed']);
  });

  it('starts one design for two clicks made while the edits are stored', async () => {
    store().loadDesign(design('open', 'Pens'));
    trackDesignWrite(new Promise((resolve) => setTimeout(() => resolve(true), 5)));
    const { result } = renderHook(() => useNewDesign());

    let started: boolean[] = [];
    await act(async () => {
      started = await Promise.all([result.current(), result.current()]);
    });

    expect(started).toEqual([true, false]);
    await settleDesignSaves();
  });

  describe('while the open bin is new and untouched', () => {
    const pressNew = async (kind?: ItemKind): Promise<boolean> => {
      const { result } = renderHook(() => useNewDesign());
      let started = false;
      await act(async () => {
        started = await result.current(kind);
      });
      return started;
    };

    it('keeps it and says so, also after three clicks', async () => {
      store().loadDesign(design('open'));
      const { designSession } = store();

      for (let click = 0; click < 3; click += 1) expect(await pressNew()).toBe(true);

      expect(store()).toMatchObject({ currentDesignId: 'open', designSession });
      expect(messages()).toEqual(['You already have a new design open.']);
    });

    it("goes by the person's own start values", async () => {
      saveDefaultParams({ ...DEFAULT_BIN_PARAMS, width: 4 });
      store().loadDesign(design('open'));
      await pressNew();
      expect(store()).toMatchObject({ currentDesignId: null, params: { width: 4 } });

      store().setCurrentDesignId('second');
      await pressNew();
      expect(store().currentDesignId).toBe('second');
    });

    it.each<[string, () => void]>([
      ['has a name', () => store().setDesignName('Pens')],
      ['is of another kind', () => useDesignerStore.setState({ itemKind: 'assembly' })],
      ['has a tag', () => (record = { tags: ['desk'] })],
      ['is a variant', () => (record = { variantOf: designId('parent') })],
      ['has another text preset', () => store().setParam('textDefaults', TEXT_PRESETS.classic)],
      [
        'has its own file name',
        () => store().setExportFileNameConfig({ style: 'custom', customName: 'pens' }),
      ],
      [
        'belongs to a bin of the layout',
        () =>
          useLayoutStore.setState((s) => ({
            layout: {
              ...s.layout,
              bins: [createTestBin({ linkedDesignId: designId('open') })],
            },
          })),
      ],
      [
        'shows a preview',
        () => useDesignPreviewStore.setState({ session: {} as DesignPreviewSession }),
      ],
    ])('starts a new one when it %s', async (_, change) => {
      store().loadDesign(design('open'));
      change();
      await pressNew();
      expect(store().currentDesignId).toBeNull();
    });

    it('starts a new one when it belongs to a bin of another layout', async () => {
      const bins = [createTestBin({ linkedDesignId: designId('open') })];
      const { library } = useLibraryStore.getState();
      const made = expectOk(await createLayoutEntry(createTestLayout({ bins }), library));
      useLibraryStore.setState({ library: made.library });
      store().loadDesign(design('open'));
      await pressNew();
      expect(store().currentDesignId).toBeNull();
    });

    it('starts a build of another kind', async () => {
      store().loadDesign(design('open'));
      expect(await pressNew('assembly')).toBe(true);
      expect(store()).toMatchObject({ currentDesignId: null, itemKind: 'assembly' });
    });

    it('starts a new one when its record is gone, and points at no saved one', async () => {
      store().loadDesign(design('open'));
      vi.mocked(DesignerStorage.loadDesign).mockResolvedValue(err(storageNotFound('open')));
      await pressNew();
      expect(store().currentDesignId).toBeNull();
      expect(messages()).toEqual(['New design created']);
    });
  });

  it('gives way when it is no longer asked for', async () => {
    store().loadDesign(design('open'));
    const { result } = renderHook(() => useNewDesign());
    await act(async () => {
      expect(await result.current('bin', () => false)).toBe(false);
    });
    expect(store().currentDesignId).toBe('open');
  });
});
