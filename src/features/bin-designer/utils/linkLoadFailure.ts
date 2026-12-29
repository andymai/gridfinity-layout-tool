import { useToastStore } from '@/core/store/toast';
import { RELOAD_GRACE_MS, isChunkLoadError, recoverStaleBundle } from '@/shared/pwa/staleRecovery';
import { designerReady } from '@/features/bin-designer/utils/designerReady';

interface FailedLink {
  readonly address: string;
  readonly message: () => string;
  readonly isCurrent: () => boolean;
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export async function handleLinkFailure(
  error: unknown,
  { address, message, isCurrent }: FailedLink
): Promise<void> {
  if (isChunkLoadError(error)) {
    await designerReady();
    await wait(0);
    if (!isCurrent()) return;
    window.history.replaceState(window.history.state, '', address);
    if (await recoverStaleBundle('design_link_chunk_load')) await wait(RELOAD_GRACE_MS);
  }
  if (!isCurrent()) return;
  useToastStore.getState().addToast({ message: message(), type: 'error', duration: 5000 });
}
