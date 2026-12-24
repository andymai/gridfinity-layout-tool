import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';
import { useLayoutStore } from '@/core/store/layout';
import type { Layout } from '@/core/types';
import { baseplateDesignId, layoutId } from '@/core/types';
import { resetAllStores } from '@/test/testUtils';
import { hoveredPart, selectedPart, useBaseplatePageStore } from '../store/baseplatePageStore';
import { useLetGoOfPart } from './useLetGoOfPart';

const picked = () => {
  const state = useBaseplatePageStore.getState();
  return [hoveredPart(state), selectedPart(state)];
};
const setPlate = (activeBaseplateId: Layout['activeBaseplateId']): void =>
  act(() => useLayoutStore.setState((s) => ({ layout: { ...s.layout, activeBaseplateId } })));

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

it('lets go with another plate, and not when a new plate is saved', () => {
  renderHook(() => useLetGoOfPart());
  setPlate(baseplateDesignId('a'));
  expect(picked()).toEqual(['grid', 'padding:left']);
  setPlate(baseplateDesignId('b'));
  expect(picked()).toEqual([null, null]);
});
