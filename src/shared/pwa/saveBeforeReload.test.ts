// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  _resetSaversForTests,
  reloadAfter,
  saveBeforeReload,
  saveEdits,
  saveEditsOrAsk,
} from './saveBeforeReload';
import type { EditSaver } from './saveBeforeReload';

afterEach(() => {
  _resetSaversForTests();
  vi.useRealTimers();
});

/** Holds `edits` edits, and stores one in each call. */
function saverOf(edits: number, store: () => Promise<boolean> = async () => true) {
  return vi.fn<EditSaver>(() => (edits-- > 0 ? store() : null));
}

const nextTask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('saveEdits', () => {
  it('waits for every saver', async () => {
    const finish: (() => void)[] = [];
    const hold = (): Promise<boolean> => new Promise((resolve) => finish.push(() => resolve(true)));
    saveBeforeReload(saverOf(1, hold));
    saveBeforeReload(saverOf(1, hold));
    let done: boolean | null = null;
    const saved = saveEdits().then((isStored) => (done = isStored));
    await nextTask();

    finish[0]();
    await nextTask();
    expect(done).toBeNull();

    finish[1]();
    await saved;
    expect(done).toBe(true);
  });

  it('asks each saver again until none has an edit left', async () => {
    let layoutEdits = 1;
    const layout = vi.fn<EditSaver>(() =>
      layoutEdits > 0 ? Promise.resolve(--layoutEdits >= 0) : null
    );
    saveBeforeReload(layout);
    // The stored design resizes its bins, once the layout is saved.
    saveBeforeReload(
      saverOf(1, async () => {
        await nextTask();
        layoutEdits = 1;
        return true;
      })
    );

    expect(await saveEdits()).toBe(true);
    expect(layoutEdits).toBe(0);
    expect(layout).toHaveBeenCalledTimes(3);
  });

  it('runs the other savers to their end when one fails, and tries that one once', async () => {
    const failing = [
      saverOf(9, () => {
        throw new Error('no storage');
      }),
      saverOf(9, () => Promise.reject(new Error('disk full'))),
      saverOf(9, async () => false),
    ];
    const other = saverOf(2);
    for (const save of [...failing, other]) saveBeforeReload(save);

    expect(await saveEdits()).toBe(false);
    for (const save of failing) expect(save).toHaveBeenCalledOnce();
    expect(other).toHaveBeenCalledTimes(3);
  });

  it('gives up on an edit that comes back each time', async () => {
    saveBeforeReload(saverOf(Infinity));
    expect(await saveEdits()).toBe(false);
  });

  it('stops waiting for a save that hangs', async () => {
    vi.useFakeTimers();
    saveBeforeReload(saverOf(1, () => new Promise(() => {})));
    let done: boolean | null = null;
    void saveEdits().then((isStored) => (done = isStored));

    await vi.advanceTimersByTimeAsync(2_900);
    expect(done).toBeNull();
    await vi.advanceTimersByTimeAsync(200);
    expect(done).toBe(false);
  });

  it('leaves out a saver that was removed', async () => {
    const save = saverOf(1);
    saveBeforeReload(save)();
    expect(await saveEdits()).toBe(true);
    expect(save).not.toHaveBeenCalled();
  });

  it('sees an edit whose saver only learns of it a moment later', async () => {
    let edits = 0;
    const save = vi.fn<EditSaver>(() => (edits > 0 ? Promise.resolve(--edits === 0) : null));
    saveBeforeReload(save);
    void Promise.resolve().then(() => (edits = 1));

    expect(await saveEdits()).toBe(true);
    expect(save).toHaveBeenCalledTimes(2);
  });

  it.each([true, false])('waits for a write under way that ends with %s', async (stored) => {
    let finish = (_isStored: boolean): void => undefined;
    reloadAfter('design:1', new Promise((resolve) => (finish = resolve)));
    const saved = saveEdits();
    finish(stored);

    expect(await saved).toBe(stored);
  });

  it('counts a failed write as unsaved until a later write of the same item is stored', async () => {
    reloadAfter('design:1', Promise.reject(new Error('disk full')));
    await nextTask();
    expect(await saveEdits()).toBe(false);

    reloadAfter('design:2', Promise.resolve(true));
    await nextTask();
    expect(await saveEdits()).toBe(false);

    reloadAfter('design:1', Promise.resolve(true));
    await nextTask();
    expect(await saveEdits()).toBe(true);
  });
});

describe('saveEditsOrAsk', () => {
  const asks = (): boolean => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('lets the page go once all is stored', async () => {
    saveBeforeReload(saverOf(1));
    await saveEditsOrAsk();
    expect(asks()).toBe(false);
  });

  it('has the browser ask, for one reload, when an edit could not be stored', async () => {
    saveBeforeReload(saverOf(1, async () => false));
    await saveEditsOrAsk();
    expect(asks()).toBe(true);
    expect(asks()).toBe(false);
  });
});
