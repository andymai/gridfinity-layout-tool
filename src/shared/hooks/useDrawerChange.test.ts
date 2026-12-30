import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { useHistoryStore } from '@/core/cqrs/undo/historyStore';
import { useLayoutStore } from '@/core/store';
import { gridUnits, mm } from '@/core/types';
import type { StoredBaseplateParams } from '@/core/types';
import { layoutCommands } from '@/test/layoutCommands';
import { resetAllStores } from '@/test/testUtils';
import { useDrawerChange } from './useDrawerChange';

// The default drawer is 10 x 8 units at 42 mm, so 430 x 345 mm leaves 10 x 9 mm.
const measure = (): void => layoutCommands.updateDrawer({ measuredMm: { width: 430, depth: 345 } });
const plate = (): StoredBaseplateParams | undefined =>
  useLayoutStore.getState().layout.baseplateParams;
const undo = (): void =>
  act(() => {
    useHistoryStore.getState().undo();
  });

describe('useDrawerChange', () => {
  beforeEach(() => {
    resetAllStores();
  });

  it('sizes the margins with the change, in one undo step', () => {
    const { result } = renderHook(() => useDrawerChange());
    expect(result.current.plateFollows).toBe(true);

    act(() => result.current.changeDrawer(measure));

    expect(plate()).toMatchObject({ paddingLeft: 5, paddingRight: 5, paddingFront: 4.5 });
    undo();
    expect(useLayoutStore.getState().layout.drawer.measuredMm).toBeUndefined();
    expect(plate()?.paddingLeft ?? 0).toBe(0);
  });

  it('leaves the plate alone when the margins were set by hand', () => {
    layoutCommands.setBaseplateParams({
      ...DEFAULT_BASEPLATE_PARAMS,
      paddingLeft: mm(3),
      paddingAnchor: 'custom',
    });
    const before = plate();
    const { result } = renderHook(() => useDrawerChange());
    expect(result.current.plateFollows).toBe(false);

    act(() => result.current.changeDrawer(measure));

    expect(plate()).toEqual(before);
  });

  it('asks `otherwise` only for a plate that does not follow, after the change', () => {
    const asked: number[] = [];
    const { result } = renderHook(() => useDrawerChange());
    const widen = (width: number): void =>
      act(() =>
        result.current.changeDrawer(
          () => layoutCommands.updateDrawer({ width: gridUnits(width) }),
          (after) => {
            asked.push(after.drawer.width);
            return { ...DEFAULT_BASEPLATE_PARAMS, paddingLeft: mm(1), paddingAnchor: 'custom' };
          }
        )
      );

    widen(9);
    expect(asked).toEqual([]);

    layoutCommands.setBaseplateParams({
      ...DEFAULT_BASEPLATE_PARAMS,
      paddingLeft: mm(3),
      paddingAnchor: 'custom',
    });
    widen(8);
    expect(asked).toEqual([8]);
    expect(plate()?.paddingLeft).toBe(1);
  });
});
