import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { layoutRevision } from '@/core/cqrs/changeSet/revision';
import { useLayoutStore } from '@/core/store/layout';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useToastStore } from '@/core/store/toast';
import type { Layout } from '@/core/types';
import { RELOAD_GRACE_MS } from '@/shared/pwa/staleRecovery';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import {
  dropPreviewEdits,
  leavingPreview,
  mayLeavePreview,
  previewEdited,
  reloadPastPreview,
  withEditsDropped,
} from './previewEdits';

const t = (key: string): string => key;

function open(share?: 'view' | 'edit'): Layout {
  const layout = createTestLayout({ name: 'Workbench' });
  useSharedPreviewStore
    .getState()
    .setSharedLayoutPreview(layout, 'Workbench', undefined, share && 'abc', share);
  useLayoutStore.setState({ activeLayoutId: SHARED_PREVIEW_ID, layout });
  return layout;
}

const edit = (layout: Layout): void =>
  useLayoutStore.setState({ layout: { ...layout, bins: [...layout.bins, createTestBin()] } });

beforeEach(resetAllStores);

describe('previewEdited', () => {
  it('counts an edit until it is undone', () => {
    const layout = open();
    expect(previewEdited()).toBe(false);
    edit(layout);
    expect(previewEdited()).toBe(true);
    useLayoutStore.setState({ layout: { ...layout } });
    expect(previewEdited()).toBe(false);
  });

  it.each([
    ['view-only', 'view', 'pk_test', true],
    ['editable', 'edit', 'pk_test', false],
    ['editable, but without live editing', 'edit', '', true],
  ] as const)(
    'looks whether a room stores the edits: a share that is %s',
    (_, share, key, lost) => {
      vi.stubEnv('VITE_LIVEBLOCKS_PUBLIC_KEY', key);
      onTestFinished(() => void vi.unstubAllEnvs());
      edit(open(share));
      expect(previewEdited()).toBe(lost);
    }
  );

  it('does not count what the import changes in the settings of the baseplate', () => {
    const shared = createTestLayout({
      baseplateParams: { ...DEFAULT_BASEPLATE_PARAMS, magnetCrushRibs: false },
    });
    useSharedPreviewStore.getState().setSharedLayoutPreview(shared, 'Workbench');
    useLayoutStore.getState().importLayout(shared, SHARED_PREVIEW_ID, 'init');
    expect(layoutRevision(useLayoutStore.getState().layout)).not.toBe(layoutRevision(shared));
    expect(previewEdited()).toBe(false);

    edit(useLayoutStore.getState().layout);
    expect(previewEdited()).toBe(true);
  });

  it('ignores the layouts of the library', () => {
    edit(open());
    useLayoutStore.setState({ activeLayoutId: useLayoutStore.getInitialState().activeLayoutId });
    expect(previewEdited()).toBe(false);
  });
});

describe('dropPreviewEdits', () => {
  it('holds for the edits made so far only', () => {
    edit(open());
    dropPreviewEdits();
    expect(previewEdited()).toBe(false);
    edit(useLayoutStore.getState().layout);
    expect(previewEdited()).toBe(true);
  });
});

describe('reloadPastPreview', () => {
  it('reloads at once with nothing to lose', () => {
    open();
    const reload = vi.fn();
    reloadPastPreview(t, reload);
    expect(reload).toHaveBeenCalledOnce();
    expect(useToastStore.getState().toasts).toEqual([]);
  });

  it('asks first, and then gives the edits up', () => {
    edit(open());
    const reload = vi.fn(async () => {
      expect(previewEdited()).toBe(false);
      return true;
    });
    reloadPastPreview(t, reload);
    reloadPastPreview(t, reload);
    expect(reload).not.toHaveBeenCalled();
    const { toasts } = useToastStore.getState();
    expect(toasts).toMatchObject([{ message: 'askAi.update.unsaved', duration: 0 }]);
    void toasts[0]?.action?.onClick();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('counts the edits again when no reload came', async () => {
    edit(open());
    reloadPastPreview(t, async () => false);
    const answer = useToastStore.getState().toasts[0]?.action?.onClick();
    expect(previewEdited()).toBe(false);
    await answer;
    expect(previewEdited()).toBe(true);
  });

  it('counts them again when a reload that started did not take the page away', async () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    edit(open());
    reloadPastPreview(t, async () => true);
    void useToastStore.getState().toasts[0]?.action?.onClick();
    await vi.advanceTimersByTimeAsync(RELOAD_GRACE_MS - 1);
    expect(previewEdited()).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(previewEdited()).toBe(true);
  });

  it('does not keep the edits of a failed switch dropped while a reload is awaited', async () => {
    edit(open());
    reloadPastPreview(t, () => new Promise<boolean>(() => {}));
    void useToastStore.getState().toasts[0]?.action?.onClick();
    edit(useLayoutStore.getState().layout);
    await withEditsDropped(async () => expect(previewEdited()).toBe(false));
    expect(previewEdited()).toBe(true);
  });
});

describe('mayLeavePreview', () => {
  const question = (): ((leave: boolean) => void) | null =>
    useSharedPreviewStore.getState().leaveQuestion;

  it('asks nothing without edits', async () => {
    open();
    expect(await mayLeavePreview()).toBe(true);
    expect(question()).toBeNull();
  });

  it.each([true, false])('waits for the answer: %s', async (leave) => {
    edit(open());
    const answer = mayLeavePreview();
    question()?.(leave);
    expect(await answer).toBe(leave);
    expect(question()).toBeNull();
    // Only the way out is agreed to. A switch that fails leaves the edits there.
    expect(previewEdited()).toBe(true);
  });

  it('answers an older question with no', async () => {
    edit(open());
    const first = mayLeavePreview();
    const second = mayLeavePreview();
    expect(await first).toBe(false);
    question()?.(true);
    expect(await second).toBe(true);
  });
});

describe('leavingPreview', () => {
  it('runs nothing when the person stays', async () => {
    edit(open());
    const leave = vi.fn();
    const answer = leavingPreview(leave, 'kept');
    useSharedPreviewStore.getState().leaveQuestion?.(false);
    expect(await answer).toBe('kept');
    expect(leave).not.toHaveBeenCalled();
  });

  it('asks once for a way out with a second one in it', async () => {
    edit(open());
    const answer = leavingPreview(() => leavingPreview(async () => 'left', 'kept'), 'kept');
    useSharedPreviewStore.getState().leaveQuestion?.(true);
    expect(await answer).toBe('left');
  });
});

describe('withEditsDropped', () => {
  it('gives up the edits made so far, only while it runs', async () => {
    edit(open());
    const seen: boolean[] = [];
    await withEditsDropped(async () => {
      seen.push(previewEdited());
      edit(useLayoutStore.getState().layout);
      seen.push(previewEdited());
    });
    expect(seen).toEqual([false, true]);
  });

  it.each([[[0, 1]], [[1, 0]]])(
    'holds until the last of two ends, in the order %j',
    async (order) => {
      edit(open());
      const ends: (() => void)[] = [];
      const runs = [0, 1].map(() =>
        withEditsDropped(() => new Promise<void>((resolve) => ends.push(resolve)))
      );
      ends[order[0]]();
      await runs[order[0]];
      expect(previewEdited()).toBe(false);
      ends[order[1]]();
      await runs[order[1]];
      expect(previewEdited()).toBe(true);
    }
  );

  it('counts them again as soon as the way out is not wanted', async () => {
    edit(open());
    let wanted = true;
    await withEditsDropped(
      async () => {
        expect(previewEdited()).toBe(false);
        wanted = false;
        expect(previewEdited()).toBe(true);
      },
      undefined,
      () => wanted
    );
  });

  it('counts them again after a failure', async () => {
    edit(open());
    await expect(withEditsDropped(() => Promise.reject(new Error('full')))).rejects.toThrow('full');
    expect(previewEdited()).toBe(true);
  });
});
