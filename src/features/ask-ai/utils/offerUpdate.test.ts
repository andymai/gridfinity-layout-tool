import { beforeEach, describe, expect, it, vi } from 'vitest';
import { usePWAUpdateStore } from '@/core/store/pwaUpdate';
import { useToastStore } from '@/core/store/toast';
import { recoverStaleBundle } from '@/shared/pwa/staleRecovery';
import { resetAllStores } from '@/test/testUtils';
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

  it('drops the cached version when no update is ready', () => {
    offerUpdate(t);
    reload();
    expect(recoverStaleBundle).toHaveBeenCalledExactlyOnceWith('ask_ai_outdated', { force: true });
  });
});
