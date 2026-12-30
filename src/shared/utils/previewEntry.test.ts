// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useLibraryStore } from '@/core/store';
import { layoutId } from '@/core/types';
import { resetAllStores } from '@/test/testUtils';
import { addPreviewEntry, dropPreviewEntry, returnToPreviewEntry } from './previewEntry';
import { setLayoutURL } from './url';

beforeEach(() => {
  resetAllStores();
  window.history.replaceState(null, '', '/l/Abc123def456/desk');
});
afterEach(() => {
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

it('adds one entry, which the next preview or a switch to another layout uses again', () => {
  const push = vi.spyOn(window.history, 'pushState');
  addPreviewEntry();
  addPreviewEntry();
  setLayoutURL('Other1234567', 'Other', true);
  expect(push).toHaveBeenCalledTimes(1);
  expect(window.location.pathname).toBe('/l/Other1234567/other');
});

it.each([
  { change: 'a new name of its layout', id: 'Abc123def456', backs: 1 },
  { change: 'another layout', id: 'Other1234567', backs: 0 },
])('goes back $backs times when the entry got the address of $change', ({ id, backs }) => {
  const { library } = useLibraryStore.getState();
  useLibraryStore.setState({ library: { ...library, activeLayoutId: layoutId('Abc123def456') } });
  addPreviewEntry();
  const back = vi.spyOn(window.history, 'back').mockImplementation(() => undefined);
  setLayoutURL(id, 'Shelf');
  expect(window.location.pathname).toBe(`/l/${id}/shelf`);
  dropPreviewEntry();
  expect(back).toHaveBeenCalledTimes(backs);
});

it('adds no entry on another page', () => {
  window.history.replaceState(null, '', '/designer');
  const push = vi.spyOn(window.history, 'pushState');
  addPreviewEntry();
  expect(push).not.toHaveBeenCalled();
});

it('clears the address when the library has no open layout', () => {
  const { library } = useLibraryStore.getState();
  useLibraryStore.setState({ library: { ...library, entries: [] } });
  returnToPreviewEntry();
  expect(window.location.pathname).toBe('/');
});
