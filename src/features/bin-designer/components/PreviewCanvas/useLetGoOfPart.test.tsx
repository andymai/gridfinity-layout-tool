import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store';
import { resetAllStores } from '@/test/testUtils';
import { useLetGoOfPart } from './useLetGoOfPart';

type Parts = readonly { readonly key: string }[];
const selected = () => useDesignerStore.getState().ui.selectedPartKey;
beforeEach(() => {
  resetAllStores();
  act(() => useDesignerStore.getState().setSelectedPartKey('lip'));
});
const LIP: Parts = [{ key: 'lip' }];
interface Shown {
  readonly on: boolean;
  readonly parts: Parts;
  readonly hiddenParts?: readonly string[];
}
const show = (picking: boolean, isPreview = false) => {
  const initialProps: Shown = { on: picking, parts: LIP };
  return renderHook(
    ({ on, parts, hiddenParts = [] }: Shown) =>
      useLetGoOfPart({ pickingParts: on, isPreview, parts, hiddenParts }),
    { initialProps }
  );
};

it('lets go of the part when a tool takes the clicks', () => {
  const { rerender } = show(true);
  expect(selected()).toBe('lip');
  rerender({ on: false, parts: LIP });
  expect(selected()).toBeNull();
});

it('keeps the part while the canvas is built again beside an editor', () => {
  show(true).unmount();
  show(true);
  expect(selected()).toBe('lip');
});

it('lets go of a part that the design no longer has', () => {
  const { rerender } = show(true);
  rerender({ on: true, parts: [{ key: 'lip' }, { key: 'scoop' }] });
  expect(selected()).toBe('lip');
  rerender({ on: true, parts: [{ key: 'scoop' }] });
  expect(selected()).toBeNull();
  // The model on screen can still show what was just taken away.
  act(() => useDesignerStore.getState().setSelectedPartKey('lip'));
  expect(selected()).toBeNull();
});

it('lets go of a part that is taken out of the view', () => {
  const { rerender } = show(true);
  rerender({ on: true, parts: LIP, hiddenParts: ['feet'] });
  expect(selected()).toBe('lip');
  rerender({ on: true, parts: LIP, hiddenParts: ['lip'] });
  expect(selected()).toBeNull();
});

it('leaves the design alone while a proposal is on screen', () => {
  show(false, true);
  expect(selected()).toBe('lip');
});
