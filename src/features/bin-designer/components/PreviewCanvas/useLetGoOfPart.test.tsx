import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { useDesignerStore } from '@/features/bin-designer/store';
import { resetAllStores } from '@/test/testUtils';
import { useLetGoOfPart } from './useLetGoOfPart';

const selected = () => useDesignerStore.getState().ui.selectedPartKey;
beforeEach(() => {
  resetAllStores();
  act(() => useDesignerStore.getState().setSelectedPartKey('lip'));
});
const show = (picking: boolean, isPreview = false) =>
  renderHook(({ on }) => useLetGoOfPart(on, isPreview), { initialProps: { on: picking } });

it('lets go of the part when a tool takes the clicks', () => {
  const { rerender } = show(true);
  expect(selected()).toBe('lip');
  rerender({ on: false });
  expect(selected()).toBeNull();
});

it('keeps the part while the canvas is built again beside an editor', () => {
  show(true).unmount();
  show(true);
  expect(selected()).toBe('lip');
});

it('leaves the design alone while a proposal is on screen', () => {
  show(false, true);
  expect(selected()).toBe('lip');
});
