import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { DEFAULT_BASEPLATE_PARAMS } from '@/core/baseplateDefaults';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { layoutRevision } from '@/core/cqrs/changeSet/revision';
import { useLayoutStore } from '@/core/store/layout';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useToastStore } from '@/core/store/toast';
import type { Layout } from '@/core/types';
import { createTestBin, createTestLayout, resetAllStores } from '@/test/testUtils';
import {
  dropPreviewEdits,
  mayLeavePreview,
  previewEdited,
  reloadPastPreview,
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
    const reload = vi.fn(() => expect(previewEdited()).toBe(false));
    reloadPastPreview(t, reload);
    reloadPastPreview(t, reload);
    expect(reload).not.toHaveBeenCalled();
    const { toasts } = useToastStore.getState();
    expect(toasts).toMatchObject([{ message: 'askAi.update.unsaved', duration: 0 }]);
    void toasts[0]?.action?.onClick();
    expect(reload).toHaveBeenCalledOnce();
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
