// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { useLayoutStore, useLibraryStore } from '@/core/store';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { layoutId } from '@/core/types';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { addPreviewEntry, isPreviewEntry, returnToPreviewEntry } from './previewEntry';

const DESK = 'Abc123def456';

beforeEach(() => {
  resetAllStores();
  const { library } = useLibraryStore.getState();
  const [entry] = library.entries;
  useLibraryStore.setState({
    library: {
      ...library,
      activeLayoutId: layoutId(DESK),
      entries: [{ ...entry, id: layoutId(DESK), name: 'Desk' }],
    },
  });
  window.history.replaceState(null, '', `/l/${DESK}/desk`);
});
afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('addPreviewEntry', () => {
  it('adds one entry with the same address, and uses it again for the next preview', () => {
    const push = vi.spyOn(window.history, 'pushState');
    addPreviewEntry();
    addPreviewEntry();
    expect(push).toHaveBeenCalledTimes(1);
    expect(window.location.pathname).toBe(`/l/${DESK}/desk`);
    expect(isPreviewEntry(window.history.state)).toBe(true);
  });

  it('adds no entry on another page or over an open preview', () => {
    const push = vi.spyOn(window.history, 'pushState');
    window.history.replaceState(null, '', '/designer');
    addPreviewEntry();
    window.history.replaceState(null, '', `/l/${DESK}/desk`);
    const plan = createTestLayout({ name: 'Plan' });
    useLayoutStore.getState().importLayout(plan, SHARED_PREVIEW_ID, 'init');
    useSharedPreviewStore.getState().setSharedLayoutPreview(plan);
    addPreviewEntry();
    expect(push).not.toHaveBeenCalled();
  });
});

describe('isPreviewEntry', () => {
  it('refuses the entry of a preview that was over another layout', () => {
    expect(isPreviewEntry({ layoutId: 'other', preview: true })).toBe(false);
    expect(isPreviewEntry({ layoutId: DESK })).toBe(false);
    expect(isPreviewEntry(null)).toBe(false);
  });
});

describe('returnToPreviewEntry', () => {
  it('names the open layout again in a new entry', () => {
    window.history.replaceState(null, '', '/l/Other1234567/other');
    returnToPreviewEntry();
    expect(window.location.pathname).toBe(`/l/${DESK}/desk`);
    expect(isPreviewEntry(window.history.state)).toBe(true);
  });

  it('clears the address when the library has no open layout', () => {
    const { library } = useLibraryStore.getState();
    useLibraryStore.setState({ library: { ...library, entries: [] } });
    returnToPreviewEntry();
    expect(window.location.pathname).toBe('/');
  });
});
