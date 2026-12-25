import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store';
import { resetAllStores } from '@/test/testUtils';
import { useHiddenParts } from './useHiddenParts';

const ALL = { lid: true, feet: true, tray: true, rest: true };
const show = (isPreview = false) =>
  renderHook((canHide: typeof ALL) => useHiddenParts({ canHide, barsShown: true, isPreview }), {
    initialProps: ALL,
  });

beforeEach(() => {
  resetAllStores();
  act(() => useDesignerStore.getState().setHiddenParts(['lid', 'feet']));
});

it('shows a part again that left the design and came back', () => {
  const { result, rerender } = show();
  expect(result.current).toEqual(['lid', 'feet']);
  rerender({ ...ALL, lid: false });
  expect(result.current).toEqual(['feet']);
  rerender(ALL);
  expect(result.current).toEqual(['feet']);
});

it('leaves the view of the design alone while a proposal is on screen', () => {
  show(true).rerender({ lid: false, feet: false, tray: false, rest: false });
  expect(useDesignerStore.getState().ui.hiddenParts).toEqual(['lid', 'feet']);
});

it('starts another design with all of its parts', () => {
  const { result } = show();
  act(() => useDesignerStore.getState().newDesign());
  expect(result.current).toEqual([]);
});
