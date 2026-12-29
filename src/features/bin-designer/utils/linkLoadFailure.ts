import { useToastStore } from '@/core/store/toast';
import { RELOAD_GRACE_MS, isChunkLoadError, recoverStaleBundle } from '@/shared/pwa/staleRecovery';
import { useDesignerStore } from '@/features/bin-designer/store';
import { designerReady } from '@/features/bin-designer/utils/designerReady';
import {
  designerStartupOver,
  onDesignerStartupEnd,
} from '@/features/bin-designer/utils/designerStartup';

interface FailedLink {
  readonly address: string;
  readonly message: () => string;
  readonly isCurrent: () => boolean;
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function watchReloadCancel(): { readonly cancelled: Promise<void>; readonly stop: () => void } {
  const watch = new AbortController();
  const cancelled = new Promise<void>((resolve) => {
    const onPrompt = (event: Event): void => {
      setTimeout(() => {
        if (event.defaultPrevented) resolve();
      }, 0);
    };
    window.addEventListener('beforeunload', onPrompt, { signal: watch.signal });
  });
  return { cancelled, stop: () => watch.abort() };
}

export async function handleLinkFailure(
  error: unknown,
  { address, message, isCurrent }: FailedLink
): Promise<void> {
  if (isChunkLoadError(error)) {
    const putBack = async (): Promise<void> => {
      await wait(0);
      if (isCurrent()) window.history.replaceState(window.history.state, '', address);
    };
    await designerReady();
    if (!useDesignerStore.getState().currentDesignId && !designerStartupOver()) {
      const stop = onDesignerStartupEnd(() => {
        stop();
        void putBack();
      });
    }
    await putBack();
    if (!isCurrent()) return;
    const cancel = watchReloadCancel();
    if (await recoverStaleBundle('design_link_chunk_load')) {
      await Promise.race([wait(RELOAD_GRACE_MS), cancel.cancelled]);
    }
    cancel.stop();
  }
  if (!isCurrent()) return;
  useToastStore.getState().addToast({ message: message(), type: 'error', duration: 5000 });
}
