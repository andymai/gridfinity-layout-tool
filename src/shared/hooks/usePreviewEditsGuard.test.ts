import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { useLayoutStore } from '@/core/store/layout';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { _resetSaversForTests, saveEdits } from '@/shared/pwa/saveBeforeReload';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { usePreviewEditsGuard } from './usePreviewEditsGuard';

const asksToLeave = (): boolean => {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
};

beforeEach(resetAllStores);
afterEach(_resetSaversForTests);

describe('usePreviewEditsGuard', () => {
  it('asks before the page goes, and stops a reload by the app, only while there are edits', async () => {
    const layout = createTestLayout({ name: 'Workbench' });
    useSharedPreviewStore.getState().setSharedLayoutPreview(layout, 'Workbench');
    useLayoutStore.setState({ activeLayoutId: SHARED_PREVIEW_ID, layout });
    const { unmount } = renderHook(usePreviewEditsGuard);
    expect(asksToLeave()).toBe(false);
    expect(await saveEdits()).toBe(true);

    act(() => useLayoutStore.setState({ layout: { ...layout, name: 'Mine' } }));
    expect(asksToLeave()).toBe(true);
    expect(await saveEdits()).toBe(false);

    act(() => useLayoutStore.setState({ layout: { ...layout } }));
    expect(asksToLeave()).toBe(false);
    expect(await saveEdits()).toBe(true);

    act(() => useLayoutStore.setState({ layout: { ...layout, name: 'Mine' } }));
    act(() => useSharedPreviewStore.getState().clearSharedLayoutPreview());
    expect(asksToLeave()).toBe(false);
    unmount();
  });
});
