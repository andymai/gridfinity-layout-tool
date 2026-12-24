import { beforeEach, expect, it, vi } from 'vitest';
import { useToastStore } from '@/core/store';
import { resetAllStores } from '@/test/testUtils';
import { offerUndo } from './offerUndo';

beforeEach(() => resetAllStores());

const toasts = () => useToastStore.getState().toasts;

it('goes with the next edit, and then stops waiting for one', () => {
  const stop = vi.fn();
  let edit = (): void => {};
  offerUndo({
    ...{ message: 'Removed: Scoop', undoLabel: 'Undo', key: 'scoop', undo: vi.fn() },
    onNextEdit: (then) => {
      edit = then;
      return stop;
    },
  });
  expect(toasts()).toMatchObject([{ message: 'Removed: Scoop', action: { label: 'Undo' } }]);
  edit();
  expect(toasts()).toEqual([]);
  expect(stop).toHaveBeenCalledTimes(1);
});
