import { beforeEach, describe, expect, it, vi } from 'vitest';
import { err, layoutLibraryLimit, OK, storageUnavailable } from '@/core/result';
import type { Result, StorageError, Unit } from '@/core/result';
import { INITIAL_TOAST_STATE, useToastStore } from '@/core/store/toast';
import type { Toast } from '@/core/store/toast';
import { offerRestore } from './offerRestore';

const newest = (): Toast => {
  const toast = useToastStore.getState().toasts.at(-1);
  if (toast === undefined) throw new Error('no toast');
  return toast;
};
const pressUndo = async (): Promise<void> => {
  await Promise.resolve(newest().action?.onClick());
};
type Restored = Result<Unit, StorageError>;
const back = async (): Promise<Restored> => OK;

describe('offerRestore', () => {
  beforeEach(() => {
    useToastStore.setState(INITIAL_TOAST_STATE);
  });

  it('offers Undo for 10 seconds', () => {
    offerRestore('Deleted "Vice"', [back]);
    expect(newest()).toMatchObject({
      message: 'Deleted "Vice"',
      type: 'success',
      duration: 10_000,
      action: { label: 'Undo' },
    });
  });

  it('keeps each Undo for its 10 seconds, however many messages follow', async () => {
    const restores = Array.from({ length: 5 }, () => vi.fn(back));
    restores.forEach((restore, i) => offerRestore(`Deleted ${i}`, [restore]));
    for (let i = 0; i < 4; i += 1) useToastStore.getState().addToast(`Saved ${i}`, 'success');

    expect(useToastStore.getState().toasts.map(({ message }) => message)).toEqual([
      ...restores.map((_, i) => `Deleted ${i}`),
      'Saved 1',
      'Saved 2',
      'Saved 3',
    ]);
    await Promise.resolve(useToastStore.getState().toasts[0].action?.onClick());
    expect(restores[0]).toHaveBeenCalledOnce();
  });

  it('brings the items back one at a time, the last delete first', async () => {
    const order: string[] = [];
    const restore = (name: string) => async () => {
      order.push(`${name} starts`);
      await Promise.resolve();
      order.push(`${name} ends`);
      return OK;
    };
    offerRestore('Deleted 2 designs', [restore('first'), restore('last')]);
    await pressUndo();
    expect(order).toEqual(['last starts', 'last ends', 'first starts', 'first ends']);
    expect(useToastStore.getState().toasts).toHaveLength(1);
  });

  it('offers Undo again only for the items that did not come back', async () => {
    const fine = vi.fn(back);
    const flaky = vi.fn(back).mockResolvedValueOnce(err(storageUnavailable('indexedDB')));
    offerRestore('Deleted 2 designs', [flaky, fine]);
    await pressUndo();
    expect(newest()).toMatchObject({
      message: 'Could not put everything back. Try Undo again.',
      type: 'error',
      duration: 10_000,
    });
    await pressUndo();
    expect(fine).toHaveBeenCalledOnce();
    expect(flaky).toHaveBeenCalledTimes(2);
    expect(useToastStore.getState().toasts).toHaveLength(2);
  });

  it('says so when the library has no place for the layout', async () => {
    offerRestore('Layout deleted', [async () => err(layoutLibraryLimit(100, 100))]);
    await pressUndo();
    expect(newest().message).toMatch(/100/);
    expect(newest().action?.label).toBe('Undo');
  });
});
