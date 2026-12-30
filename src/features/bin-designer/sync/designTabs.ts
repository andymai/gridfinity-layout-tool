import { designId } from '@/core/types';
import type { DesignId } from '@/core/types';

let channel: BroadcastChannel | null | undefined;

function tabChannel(): BroadcastChannel | null {
  if (channel !== undefined) return channel;
  channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('gflt-designs');
  (channel as { unref?: () => void } | null)?.unref?.();
  return channel;
}

export function onOtherTabDesign(listener: (id: DesignId) => void): () => void {
  const hear = ({ data }: MessageEvent<string>): void => listener(designId(data));
  tabChannel()?.addEventListener('message', hear);
  return () => tabChannel()?.removeEventListener('message', hear);
}

export function tellOtherTabs(id: DesignId): void {
  tabChannel()?.postMessage(id);
}
