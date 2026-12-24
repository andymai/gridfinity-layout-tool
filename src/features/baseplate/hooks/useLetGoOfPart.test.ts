import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { useLayoutStore } from '@/core/store/layout';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import type { StoredBaseplateParams } from '@/core/types';
import { baseplateDesignId, layoutId } from '@/core/types';
import { resetAllStores } from '@/test/testUtils';
import { hoveredPart, selectedPart, useBaseplatePageStore } from '../store/baseplatePageStore';
import { useLetGoOfPart } from './useLetGoOfPart';

const picked = () => {
  const state = useBaseplatePageStore.getState();
  return [hoveredPart(state), selectedPart(state)];
};
const setPlate = (id: string | null, settings?: StoredBaseplateParams): void =>
  act(() => {
    const { layout, setActiveBaseplateLocal } = useLayoutStore.getState();
    const params = settings ?? layout.baseplateParams;
    if (!params) throw new Error('no settings');
    setActiveBaseplateLocal(id === null ? null : baseplateDesignId(id), params);
  });

beforeEach(() => {
  resetAllStores();
  useBaseplatePageStore.setState(useBaseplatePageStore.getInitialState(), true);
  useBaseplatePageStore.getState().setHoveredPart('grid');
  useBaseplatePageStore.getState().setSelectedPart('padding:left');
});

it('lets go with the page', () => {
  const { unmount } = renderHook(() => useLetGoOfPart());
  expect(picked()).toEqual(['grid', 'padding:left']);
  unmount();
  expect(picked()).toEqual([null, null]);
});

it('lets go with another layout', () => {
  renderHook(() => useLetGoOfPart());
  act(() => useLayoutStore.setState({ activeLayoutId: layoutId('other') }));
  expect(picked()).toEqual([null, null]);
});

it.each([null, 'a'])('lets go with another plate, coming from %s', (from) => {
  setPlate(from, DEFAULT_BASEPLATE_PARAMS);
  renderHook(() => useLetGoOfPart());
  setPlate('b', { ...DEFAULT_BASEPLATE_PARAMS });
  expect(picked()).toEqual([null, null]);
});

it('keeps the part when the plate is saved, or gets a copy of its own', () => {
  setPlate(null, DEFAULT_BASEPLATE_PARAMS);
  renderHook(() => useLetGoOfPart());
  setPlate('a');
  setPlate('copy');
  expect(picked()).toEqual(['grid', 'padding:left']);
});
