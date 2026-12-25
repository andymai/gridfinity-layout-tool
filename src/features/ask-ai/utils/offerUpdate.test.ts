import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SHARED_PREVIEW_ID } from '@/core/constants';
import { useLayoutStore } from '@/core/store';
import { usePWAUpdateStore } from '@/core/store/pwaUpdate';
import { useSharedPreviewStore } from '@/core/store/sharedPreview';
import { useToastStore } from '@/core/store/toast';
import { recoverStaleBundle } from '@/shared/pwa/staleRecovery';
import { createTestLayout, resetAllStores } from '@/test/testUtils';
import { offerUpdate } from './offerUpdate';

vi.mock('@/shared/pwa/staleRecovery', () => ({ recoverStaleBundle: vi.fn() }));

const t = (key: string): string => key;
const reload = (): void => {
  void useToastStore.getState().toasts[0]?.action?.onClick();
};

beforeEach(() => {
  resetAllStores();
  usePWAUpdateStore.getState().clearUpdate();
  vi.mocked(recoverStaleBundle).mockClear();
});

describe('offerUpdate', () => {
  it('keeps one offer on screen until the reader takes it', () => {
    offerUpdate(t);
    offerUpdate(t);
    expect(useToastStore.getState().toasts).toMatchObject([
      { message: 'askAi.update.needed', duration: 0, action: { label: 'pwaUpdate.reload' } },
    ]);
  });

  it('applies the update that is ready, which keeps the state of the screen', () => {
    const applyUpdate = vi.fn();
    usePWAUpdateStore.getState().announceUpdate(applyUpdate);
    offerUpdate(t);
    reload();
    expect(applyUpdate).toHaveBeenCalledOnce();
    expect(recoverStaleBundle).not.toHaveBeenCalled();
  });

  it('warns before a reload that drops the edits of a plan', () => {
    const opened = createTestLayout({ name: 'Workbench' });
    useSharedPreviewStore.getState().setSharedLayoutPreview(opened, 'Workbench');
    useLayoutStore.setState({
      activeLayoutId: SHARED_PREVIEW_ID,
      layout: { ...opened, name: 'My workbench' },
    });
    offerUpdate(t);
    reload();
    expect(recoverStaleBundle).not.toHaveBeenCalled();
    expect(useToastStore.getState().toasts).toMatchObject([{ message: 'askAi.update.unsaved' }]);
    reload();
    expect(recoverStaleBundle).toHaveBeenCalledOnce();
  });

  it('drops the cached version when no update is ready', () => {
    offerUpdate(t);
    reload();
    expect(recoverStaleBundle).toHaveBeenCalledExactlyOnceWith('ask_ai_outdated', { force: true });
  });
});
