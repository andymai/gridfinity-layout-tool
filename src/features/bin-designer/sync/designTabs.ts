import type { DesignId } from '@/core/types';

const CHANNEL_NAME = 'gflt-designs';

const listeners = new Set<(id: DesignId) => void>();
let channel: BroadcastChannel | null | undefined;

function tabChannel(): BroadcastChannel | null {
  if (channel !== undefined) return channel;
  channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(CHANNEL_NAME);
  if (channel) {
    channel.onmessage = ({ data }: MessageEvent<DesignId>) => {
      for (const listener of listeners) listener(data);
    };
    (channel as { unref?: () => void }).unref?.();
  }
  return channel;
}

export function onOtherTabDesign(listener: (id: DesignId) => void): () => void {
  tabChannel();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function tellOtherTabs(id: DesignId): void {
  try {
    tabChannel()?.postMessage(id);
  } catch {
    // The save itself is done, and the next save of the other tab finds it.
  }
}
