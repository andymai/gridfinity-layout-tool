import { describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import {
  useDoublePress,
  type BoardPress,
} from '@/features/bin-designer/components/CutoutWorkspace/useDoublePress';

const press = (overrides: Partial<BoardPress> = {}): BoardPress => ({
  button: 0,
  shiftKey: false,
  clientX: 100,
  clientY: 100,
  timeStamp: 1000,
  ...overrides,
});

function pressShapeThenBoard(second: Partial<BoardPress>) {
  const onSelect = vi.fn();
  const onOpen = vi.fn();
  const { result } = renderHook(() => useDoublePress(onSelect, onOpen));
  let opened = false;
  act(() => {
    result.current.notePress(press());
    result.current.selectPressed('a', false);
    result.current.notePress(press({ timeStamp: 1200, ...second }));
    opened = result.current.openFirstPressed();
  });
  return { opened, onSelect, onOpen, result };
}

describe('useDoublePress', () => {
  it('opens the shape under the first press when the second press misses it', () => {
    const { opened, onSelect, onOpen } = pressShapeThenBoard({ clientX: 102 });
    expect(onSelect.mock.calls).toEqual([['a', false]]);
    expect(opened).toBe(true);
    expect(onOpen.mock.calls).toEqual([['a']]);
  });

  it.each([
    ['comes too late', { timeStamp: 1600 }],
    ['is somewhere else', { clientY: 120 }],
    ['is a middle press', { button: 1 }],
    ['holds Shift', { shiftKey: true }],
  ])('opens nothing when the second press %s', (_name, second) => {
    const { opened, onOpen } = pressShapeThenBoard(second);
    expect(opened).toBe(false);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it.each([
    ['opens nothing after a drag', 180, false],
    ['opens the shape after a click', 101, true],
  ])('%s', (_name, releaseX, opens) => {
    const onOpen = vi.fn();
    const { result } = renderHook(() => useDoublePress(vi.fn(), onOpen));
    result.current.notePress(press());
    result.current.selectPressed('a', false);
    result.current.noteRelease(press({ clientX: releaseX }));
    result.current.notePress(press({ timeStamp: 1400 }));
    expect(result.current.openFirstPressed()).toBe(opens);
  });

  it('opens nothing on a third press', () => {
    const { result, onOpen } = pressShapeThenBoard({});
    act(() => result.current.notePress(press({ timeStamp: 1400 })));
    expect(result.current.openFirstPressed()).toBe(false);
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('opens nothing on a third press on the board after a double-click that ends on a neighbor', () => {
    const { result, onOpen } = pressShapeThenBoard({});
    act(() => {
      result.current.selectPressed('b', false);
      result.current.notePress(press({ timeStamp: 1400 }));
    });
    expect(result.current.openFirstPressed()).toBe(false);
    expect(onOpen.mock.calls).toEqual([['a']]);
  });

  it('opens a shape on the second of two double-clicks in a row', () => {
    const { result, onOpen } = pressShapeThenBoard({});
    act(() => {
      result.current.notePress(press({ timeStamp: 1400 }));
      result.current.selectPressed('b', false);
      result.current.notePress(press({ timeStamp: 1600 }));
    });
    expect(result.current.openFirstPressed()).toBe(true);
    expect(onOpen.mock.calls).toEqual([['a'], ['b']]);
  });
});
