import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createDefaultLayout, SHARED_PREVIEW_ID } from '@/core/constants';
import { createLayoutEntry, loadLayoutAsync } from '@/core/storage';
import * as indexedDb from '@/core/storage/backends/indexedDB';
import {
  noteStoredCopy,
  queueLibraryWrite,
  useLayoutStore,
  useLibraryStore,
  useToastStore,
} from '@/core/store';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { layoutId as toLayoutId } from '@/core/types';
import type { Layout, LayoutId, LayoutLibrary } from '@/core/types';
import { dispatchSyntheticPopstate } from '@/shared/hooks/useDesignerRouting';
import { addPreviewEntry } from '@/shared/utils/previewEntry';
import { setLayoutURL } from '@/shared/utils/url';
import { layoutCommands } from '@/test/layoutCommands';
import { expectOk, resetAllStores } from '@/test/testUtils';
import { useLayoutRouting } from '@/features/layout-library/hooks/useLayoutRouting';

const named = (name: string): Layout => ({ ...createDefaultLayout(), name });
const openId = (): string | null => useLayoutStore.getState().activeLayoutId;
const question = () => useSharedPreviewStore.getState().leaveQuestion;

function openPreview(cloudShareId?: string, addsEntry = true): void {
  const plan = named('Plan');
  if (addsEntry) addPreviewEntry();
  useLayoutStore.getState().importLayout(plan, SHARED_PREVIEW_ID, 'init');
  useSharedPreviewStore
    .getState()
    .setSharedLayoutPreview(plan, 'Plan', undefined, cloudShareId, 'view');
}

async function travel(steps: number): Promise<void> {
  await act(async () => {
    const landed = new Promise((resolve) =>
      window.addEventListener('popstate', resolve, { once: true })
    );
    window.history.go(steps);
    await landed;
    await queueLibraryWrite(() => undefined);
  });
}

async function answer(leave: boolean): Promise<void> {
  await act(async () => {
    question()?.(leave);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await queueLibraryWrite(() => undefined);
  });
}

describe('Back while a preview is open', () => {
  let alpha: LayoutId;
  let beta: LayoutId;

  beforeEach(async () => {
    resetAllStores();
    await indexedDb.clearAllData();
    let library: LayoutLibrary = {
      version: '1.0',
      activeLayoutId: toLayoutId(''),
      settings: {},
      entries: [],
    };
    const ids: LayoutId[] = [];
    for (const name of ['Alpha', 'Beta']) {
      const made = expectOk(await createLayoutEntry(named(name), library, { activate: true }));
      library = made.library;
      ids.push(toLayoutId(made.layoutId));
    }
    [alpha, beta] = ids;
    useLibraryStore.getState().initLibrary(library);
    const stored = await loadLayoutAsync(beta);
    if (!stored) throw new Error('not stored');
    useLayoutStore.getState().importLayout(stored, beta, 'init');
    noteStoredCopy(beta, useLayoutStore.getState().layout);
    window.history.pushState(null, '', '/');
    setLayoutURL(alpha, 'Alpha');
    setLayoutURL(beta, 'Beta', true);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.pushState(null, '', '/');
  });

  const expectPreview = (): void => {
    expect(openId()).toBe(SHARED_PREVIEW_ID);
    expect(useSharedPreviewStore.getState().sharedPreview).not.toBeNull();
  };
  const expectOwn = (id: LayoutId, slug: string): void => {
    expect(openId()).toBe(id);
    expect(useSharedPreviewStore.getState().sharedPreview).toBeNull();
    expect(window.location.pathname).toBe(`/l/${id}/${slug}`);
    expect(useLibraryStore.getState().library.activeLayoutId).toBe(id);
  };

  it('opens the layout from before the preview when the preview has no edits', async () => {
    renderHook(() => useLayoutRouting());
    act(() => openPreview());
    await travel(-1);
    expect(question()).toBeNull();
    expectOwn(beta, 'beta');
    await travel(-1);
    expectOwn(alpha, 'alpha');
  });

  it('opens the layout that the address names when the preview added no entry', async () => {
    renderHook(() => useLayoutRouting());
    act(() => openPreview(undefined, false));
    await travel(-1);
    expectOwn(alpha, 'alpha');
  });

  it('asks first when the preview has edits, and keeps the preview and its address on no', async () => {
    renderHook(() => useLayoutRouting());
    act(() => openPreview());
    act(() => layoutCommands.setName('Edited plan'));
    const before = window.location.href;
    for (const steps of [-1, -2]) {
      await travel(steps);
      expect(question()).not.toBeNull();
      expectPreview();
      await answer(false);
      expect(question()).toBeNull();
      expectPreview();
      expect(useLayoutStore.getState().layout.name).toBe('Edited plan');
      expect(window.location.href).toBe(before);
    }
  });

  it('drops the edits and opens the layout on yes', async () => {
    renderHook(() => useLayoutRouting());
    act(() => openPreview());
    act(() => layoutCommands.setName('Edited plan'));
    await travel(-1);
    await answer(true);
    expectOwn(beta, 'beta');
  });

  it('takes the question away when Forward returns to the preview', async () => {
    renderHook(() => useLayoutRouting());
    act(() => openPreview());
    act(() => layoutCommands.setName('Edited plan'));
    await travel(-1);
    await travel(1);
    expect(question()).toBeNull();
    expectPreview();
    expect(window.location.pathname).toBe(`/l/${beta}/beta`);
  });

  it('keeps an edit that lands after the press', async () => {
    renderHook(() => useLayoutRouting());
    act(() => openPreview());
    const before = window.location.href;
    const work = queueLibraryWrite(async () => {
      await vi.waitFor(() => expect(window.history.state).not.toHaveProperty('preview'));
      await new Promise((resolve) => setTimeout(resolve, 0));
      layoutCommands.setName('Edited plan');
    });
    await travel(-1);
    await work;
    expectPreview();
    expect(window.location.href).toBe(before);
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it('leaves the preview when Back goes from another page to a layout', async () => {
    const { rerender } = renderHook(({ skip }) => useLayoutRouting({ skip }), {
      initialProps: { skip: false },
    });
    act(() => openPreview());
    window.history.pushState(null, '', '/designer');
    rerender({ skip: true });
    await travel(-1);
    expectPreview();
    await travel(-1);
    expectOwn(beta, 'beta');
  });

  it('keeps the preview when the app changes the page or the address gets a hash', async () => {
    renderHook(() => useLayoutRouting());
    act(() => openPreview());
    for (const address of ['#main', '/designer', '/']) {
      window.history.pushState(null, '', address);
      act(() => dispatchSyntheticPopstate());
      await act(async () => {
        await queueLibraryWrite(() => undefined);
      });
      expectPreview();
    }
  });

  it('keeps a shared layout when Back goes to its own address', async () => {
    renderHook(() => useLayoutRouting());
    act(() => openPreview('AbCdEf123456'));
    window.history.pushState(null, '', '/l/AbCdEf123456/plan');
    window.history.pushState(null, '', '/');
    await travel(-1);
    expectPreview();
  });

  it('opens the active layout when the layout of the address is gone', async () => {
    renderHook(() => useLayoutRouting());
    act(() => openPreview());
    const { library } = useLibraryStore.getState();
    useLibraryStore.setState({
      library: { ...library, entries: library.entries.filter(({ id }) => id !== alpha) },
    });
    await travel(-2);
    expectOwn(beta, 'beta');
  });

  it('keeps the preview and its address when the layout does not load', async () => {
    renderHook(() => useLayoutRouting());
    act(() => openPreview());
    const before = window.location.href;
    await indexedDb.clearAllData();
    localStorage.clear();
    await travel(-1);
    expectPreview();
    expect(window.location.href).toBe(before);
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });
});
