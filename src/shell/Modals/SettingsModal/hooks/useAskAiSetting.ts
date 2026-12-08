import { useEffect } from 'react';
import { resolveFeatureEnabled, useLabsStore } from '@/core/store/labs';
import { checkAskAiAvailability, useAskAiStore } from '@/features/ask-ai/store/askAiStore';

/**
 * Whether the Show Ask AI switch has something to show: the server's app door
 * is open for this reader, and the Labs flag is on. Settings asks for the door
 * itself, because the header button does not while the switch is off.
 */
export function useAskAiSetting(): boolean {
  const door = useAskAiStore((s) => s.door);
  const flagOn = useLabsStore((state) => resolveFeatureEnabled(state.preferences, 'ask_ai'));
  useEffect(() => {
    void checkAskAiAvailability();
  }, []);
  return door && flagOn;
}
