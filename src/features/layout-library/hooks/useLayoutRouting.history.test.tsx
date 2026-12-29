import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createDefaultLayout } from '@/core/constants';
import { createLayoutEntry, loadLayoutAsync } from '@/core/storage';
import * as indexedDb from '@/core/storage/backends/indexedDB';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { layoutId as toLayoutId } from '@/core/types';
import type { Layout, LayoutId, LayoutLibrary } from '@/core/types';
import { MutationsContext } from '@/shared/contexts';
import { useLayoutSwitcher } from '@/shared/hooks/useLayoutSwitcher';
import { layoutCommands } from '@/test/layoutCommands';
import { expectOk, resetAllStores } from '@/test/testUtils';
import { useLayoutRouting } from '@/features/layout-library/hooks/useLayoutRouting';

const named = (name: string): Layout => ({ ...createDefaultLayout(), name });
const wrapper = ({ children }: { children: ReactNode }): ReactNode => (
  <MutationsContext.Provider value={layoutCommands}>{children}</MutationsContext.Provider>
);

function renderSwitcher() {
  return renderHook(
    () => {
      useLayoutRouting();
      return useLayoutSwitcher();
    },
    { wrapper }
  ).result;
}

describe('browser history of the open layout', () => {
  let open: LayoutId;
  let other: LayoutId;

  beforeEach(async () => {
    resetAllStores();
    await indexedDb.clearAllData();
    window.history.replaceState(null, '', '/');
    let library: LayoutLibrary = {
      version: '1.0',
      activeLayoutId: toLayoutId(''),
      settings: {},
      entries: [],
    };
    const ids: LayoutId[] = [];
    for (const name of ['Drawer', 'Desk']) {
      const made = expectOk(
        await createLayoutEntry(named(name), library, { activate: ids.length === 0 })
      );
      library = made.library;
      ids.push(toLayoutId(made.layoutId));
    }
    [open, other] = ids;
    useLibraryStore.getState().initLibrary(library);
    const stored = await loadLayoutAsync(open);
    if (!stored) throw new Error('not stored');
    useLayoutStore.getState().importLayout(stored, open, 'init');
  });
  afterEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState(null, '', '/');
  });

  it('adds an entry to the browser history when another layout opens', async () => {
    const result = renderSwitcher();
    const push = vi.spyOn(window.history, 'pushState');
    await act(async () => {
      expectOk(await result.current.switchLayout(other));
    });
    expect(window.location.pathname).toContain(other);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('adds an entry to the browser history when a new layout opens', async () => {
    const result = renderSwitcher();
    const push = vi.spyOn(window.history, 'pushState');
    let made = '';
    await act(async () => {
      made = expectOk(await result.current.createNewLayout('Shelf'));
    });
    expect(window.location.pathname).toBe(`/l/${made}/shelf`);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('opens the layout before when the person presses Back', async () => {
    const result = renderSwitcher();
    await act(async () => {
      expectOk(await result.current.switchLayout(other));
    });
    await act(async () => {
      window.history.back();
      await vi.waitFor(() => expect(useLayoutStore.getState().activeLayoutId).toBe(open));
    });
    expect(window.location.pathname).toBe(`/l/${open}/drawer`);
  });
});
