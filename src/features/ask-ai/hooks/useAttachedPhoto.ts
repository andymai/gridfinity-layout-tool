import { useLayoutEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { AskPhoto } from '@/agent/client/session';
import { useAskAiPhoto } from '../store/askAiPhoto';
import { useAskAiStore } from '../store/askAiStore';
import { attachScan } from '../utils/attachScan';

interface AttachedPhoto {
  readonly photo: AskPhoto | null;
  readonly preparing: boolean;
  readonly problem: 'unreadable' | 'tooLarge' | null;
}

export function useAttachedPhoto(): AttachedPhoto {
  const waiting = useAskAiStore((s) => s.scan);
  // Before paint, so the question of a scan never shows without its photo on the way.
  useLayoutEffect(() => {
    // From the store: StrictMode runs this twice with one closure, and the scan goes one time.
    const scan = useAskAiStore.getState().scan;
    if (scan === null) return;
    useAskAiStore.setState({ scan: null });
    void attachScan(scan);
  }, [waiting]);
  return useAskAiPhoto(
    useShallow((s) => ({ photo: s.photo, preparing: s.preparing, problem: s.problem }))
  );
}
