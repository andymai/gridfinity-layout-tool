import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createDefaultLayout, SHARED_PREVIEW_ID } from '@/core/constants';
import { createLayoutEntry } from '@/core/storage';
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
import { renameLibraryLayout } from '@/shared/hooks/renameLayout';
import { addPreviewEntry } from '@/shared/utils/previewEntry';
import { setLayoutURL } from '@/shared/utils/url';
import { layoutCommands } from '@/test/layoutCommands';
import { expectOk, resetAllStores } from '@/test/testUtils';
import { useLayoutRouting } from '@/features/layout-library/hooks/useLayoutRouting';

const named = (name: string): Layout => ({ ...createDefaultLayout(), name });
const openId = (): string | null => useLayoutStore.getState().activeLayoutId;
const question = () => useSharedPreviewStore.getState().leaveQuestion;
const editPlan = (): void => act(() => void layoutCommands.setName('Edited plan'));

interface PreviewOptions {
  shareId?: string;
  addsEntry?: boolean;
}

function openPreview({ shareId, addsEntry = true }: PreviewOptions): void {
  const plan = named('Plan');
  act(() => {
    if (addsEntry) addPreviewEntry();
    useLayoutStore.getState().importLayout(plan, SHARED_PREVIEW_ID, 'init');
    useSharedPreviewStore
      .getState()
      .setSharedLayoutPreview(plan, 'Plan', undefined, shareId, 'view');
  });
}

function routeWithPreview(options: PreviewOptions) {
  const hook = renderHook(({ skip }) => useLayoutRouting({ skip }), {
    initialProps: { skip: false },
  });
  openPreview(options);
  return hook;
}

async function travel(go: () => void): Promise<void> {
  await act(async () => {
    const landed = new Promise((resolve) =>
      window.addEventListener('popstate', resolve, { once: true })
    );
    go();
    await landed;
    await queueLibraryWrite(() => undefined);
  });
}
const press = (steps: number): Promise<void> => travel(() => window.history.go(steps));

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
    let library: LayoutLibrary = { ...useLibraryStore.getState().library, entries: [] };
    const ids: LayoutId[] = [];
    for (const name of ['Alpha', 'Beta']) {
      const made = expectOk(await createLayoutEntry(named(name), library, { activate: true }));
      library = made.library;
      ids.push(toLayoutId(made.layoutId));
    }
    [alpha, beta] = ids;
    useLibraryStore.getState().initLibrary(library);
    openBeta();
    setLayoutURL(alpha, 'Alpha');
    setLayoutURL(beta, 'Beta', true);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.pushState(null, '', '/');
  });

  function openBeta(): void {
    useLayoutStore.getState().importLayout(named('Beta'), beta, 'init');
    noteStoredCopy(beta, useLayoutStore.getState().layout);
  }
  const forget = (gone: LayoutId, activeLayoutId: LayoutId): void =>
    act(() => {
      const { library } = useLibraryStore.getState();
      const entries = library.entries.filter(({ id }) => id !== gone);
      useLibraryStore.setState({ library: { ...library, activeLayoutId, entries } });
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
    routeWithPreview({});
    await press(-1);
    expect(question()).toBeNull();
    expectOwn(beta, 'beta');
    await press(-1);
    expectOwn(alpha, 'alpha');
  });

  it('opens the layout that the address names when the preview added no entry', async () => {
    routeWithPreview({ addsEntry: false });
    await press(-1);
    expectOwn(alpha, 'alpha');
  });

  it('asks first when the preview has edits, keeps the preview and its address on no, and leaves on yes', async () => {
    routeWithPreview({});
    editPlan();
    const before = window.location.href;
    for (const steps of [-1, -2]) {
      await press(steps);
      expect(question()).not.toBeNull();
      expectPreview();
      await answer(false);
      expect(question()).toBeNull();
      expectPreview();
      expect(useLayoutStore.getState().layout.name).toBe('Edited plan');
      expect(window.location.href).toBe(before);
    }
    await press(-1);
    await answer(true);
    expectOwn(alpha, 'alpha');
  });

  it('takes the question away when Forward returns to the preview', async () => {
    routeWithPreview({});
    editPlan();
    await press(-1);
    await press(1);
    expect(question()).toBeNull();
    expectPreview();
    expect(window.location.pathname).toBe(`/l/${beta}/beta`);
  });

  it('keeps an edit that lands after the press', async () => {
    routeWithPreview({});
    const work = queueLibraryWrite(async () => {
      await vi.waitFor(() => expect(window.history.state).not.toHaveProperty('preview'));
      await new Promise((resolve) => setTimeout(resolve, 0));
      layoutCommands.setName('Edited plan');
    });
    await press(-1);
    await work;
    expectPreview();
    expect(window.history.state).toMatchObject({ layoutId: beta, preview: 'twin' });
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it('goes to the layout before with one press after the person discards the preview', async () => {
    routeWithPreview({});
    act(() => openBeta());
    await travel(() => act(() => useSharedPreviewStore.getState().clearSharedLayoutPreview()));
    expectOwn(beta, 'beta');
    await press(-1);
    expectOwn(alpha, 'alpha');
  });

  it('goes to the layout before with one press after a rename under a discarded preview', async () => {
    routeWithPreview({});
    await act(async () => {
      expectOk(await renameLibraryLayout(beta, 'Gamma', { setName: layoutCommands.setName }));
    });
    expectPreview();
    act(() => {
      useLayoutStore.getState().importLayout(named('Gamma'), beta, 'init');
      noteStoredCopy(beta, useLayoutStore.getState().layout);
    });
    await travel(() => act(() => useSharedPreviewStore.getState().clearSharedLayoutPreview()));
    expectOwn(beta, 'gamma');
    await press(-1);
    expectOwn(alpha, 'alpha');
  });

  it('keeps the bin link of an older address when Back gives it the new name', async () => {
    window.history.replaceState(null, '', `/l/${beta}/beta?bin=b1#note`);
    renderHook(() => useLayoutRouting());
    window.history.pushState({ layoutId: beta }, '', `/l/${beta}/beta`);
    await act(async () => {
      expectOk(await renameLibraryLayout(beta, 'Gamma', { setName: layoutCommands.setName }));
    });
    await press(-1);
    expectOwn(beta, 'gamma');
    expect(window.location.search).toBe('?bin=b1');
    expect(window.location.hash).toBe('#note');
  });

  it('goes to the layout before the next preview after a kept preview is discarded', async () => {
    routeWithPreview({});
    editPlan();
    await press(-2);
    await answer(false);
    act(() => {
      openBeta();
      useSharedPreviewStore.getState().clearSharedLayoutPreview();
    });
    openPreview({});
    await press(-1);
    expectOwn(beta, 'beta');
    await press(-1);
    expectOwn(alpha, 'alpha');
  });

  it('follows a second Back while the layout of the first one loads', async () => {
    routeWithPreview({});
    editPlan();
    await press(-1);
    let release = (): void => undefined;
    const busy = queueLibraryWrite(() => new Promise<void>((resolve) => (release = resolve)));
    await act(async () => {
      question()?.(true);
      await Promise.resolve();
      const landed = new Promise((resolve) =>
        window.addEventListener('popstate', resolve, { once: true })
      );
      window.history.back();
      await landed;
      await new Promise((resolve) => setTimeout(resolve, 0));
      release();
      await busy;
      await queueLibraryWrite(() => undefined);
    });
    expect(question()).toBeNull();
    expectOwn(alpha, 'alpha');
  });

  it('leaves the preview when Back goes from another page to a layout', async () => {
    const { rerender } = routeWithPreview({});
    window.history.pushState(null, '', '/designer');
    rerender({ skip: true });
    await press(-1);
    expectPreview();
    await press(-1);
    expectOwn(beta, 'beta');
  });

  it('keeps an edited preview when Back returns to it and its layout is gone', async () => {
    routeWithPreview({});
    editPlan();
    forget(beta, alpha);
    window.history.pushState(null, '', '/designer');
    await press(-1);
    expect(question()).toBeNull();
    expectPreview();
  });

  it('keeps the preview at a hash, on another page, and at the address of its share', async () => {
    routeWithPreview({ shareId: 'AbCdEf123456' });
    for (const address of ['#main', '/designer', '/', '/l/AbCdEf123456/plan']) {
      window.history.pushState(null, '', address);
      act(() => dispatchSyntheticPopstate());
      await act(() => queueLibraryWrite(() => undefined));
      expectPreview();
    }
  });

  it('opens the active layout when the layout of the address is gone', async () => {
    routeWithPreview({});
    forget(alpha, beta);
    await press(-2);
    expectOwn(beta, 'beta');
  });

  it('keeps the preview and its address when the layout does not load', async () => {
    routeWithPreview({});
    const before = window.location.href;
    await indexedDb.clearAllData();
    localStorage.clear();
    await press(-1);
    expectPreview();
    expect(window.location.href).toBe(before);
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });
});
