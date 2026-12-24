import { beforeEach, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useBaseplatePageStore } from '../../store/baseplatePageStore';
import { usePiecePointer } from './usePiecePointer';

const store = useBaseplatePageStore;
const event = (drag = {}) => ({
  stopPropagation: vi.fn(),
  shiftKey: false,
  delta: 0,
  nativeEvent: {},
  ...drag,
});
const renderPointer = (label: string, pickable = true) =>
  renderHook(({ on }) => usePiecePointer(label, on), { initialProps: { on: pickable } });

beforeEach(() => {
  store.setState({ hoveredPieceLabel: null, selectedPieceLabel: null });
  document.body.style.cursor = '';
});

it('keeps a hover and a click from the pieces behind it', () => {
  const { result } = renderPointer('A1');
  const over = event();
  const click = event();
  act(() => result.current?.onPointerOver(over));
  expect(store.getState().hoveredPieceLabel).toBe('A1');
  act(() => result.current?.onClick(click));
  expect(store.getState().selectedPieceLabel).toBe('A1');
  expect(over.stopPropagation).toHaveBeenCalled();
  expect(click.stopPropagation).toHaveBeenCalled();
  act(() => result.current?.onClick(event()));
  expect(store.getState().selectedPieceLabel).toBeNull();
});

it('leaves the hover to a piece that has it by now', () => {
  const a = renderPointer('A1').result;
  const b = renderPointer('B1').result;
  act(() => a.current?.onPointerOver(event()));
  act(() => b.current?.onPointerOver(event()));
  act(() => a.current?.onPointerOut());
  expect(store.getState().hoveredPieceLabel).toBe('B1');
  expect(document.body.style.cursor).toBe('pointer');
  act(() => b.current?.onPointerOut());
  expect(store.getState().hoveredPieceLabel).toBeNull();
  expect(document.body.style.cursor).toBe('auto');
});

it('gives the cursor back when a piece goes away under it', () => {
  const { result, unmount } = renderPointer('A1');
  act(() => result.current?.onPointerOver(event()));
  unmount();
  expect(document.body.style.cursor).toBe('auto');
});

it('gives the cursor back after a rebuild that let go of the hover', () => {
  const { result } = renderPointer('A1');
  act(() => result.current?.onPointerOver(event()));
  store.setState({ hoveredPieceLabel: null });
  act(() => result.current?.onPointerOut());
  expect(document.body.style.cursor).toBe('auto');
});

it('leaves a cursor alone that it did not set', () => {
  document.body.style.cursor = 'grabbing';
  renderPointer('A1').unmount();
  expect(document.body.style.cursor).toBe('grabbing');
});

it('takes the end of a drag for no click', () => {
  const { result } = renderPointer('A1');
  act(() => result.current?.onClick(event({ delta: 12 })));
  act(() => result.current?.onClick(event({ shiftKey: true })));
  expect(store.getState().selectedPieceLabel).toBeNull();
  const finger = { delta: 8, nativeEvent: { pointerType: 'touch' } };
  act(() => result.current?.onClick(event(finger)));
  expect(store.getState().selectedPieceLabel).toBe('A1');
});

it('lets go of the hover when measuring takes the pointer', () => {
  const { result, rerender } = renderPointer('A1');
  act(() => result.current?.onPointerOver(event()));
  rerender({ on: false });
  expect(result.current).toBeNull();
  expect(store.getState().hoveredPieceLabel).toBeNull();
  expect(document.body.style.cursor).toBe('auto');
});
