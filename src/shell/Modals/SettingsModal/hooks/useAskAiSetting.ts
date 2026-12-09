import { useEffect } from 'react';
import { checkAskAiAvailability, useAskAiStore } from '@/features/ask-ai/store/askAiStore';

/**
 * Whether the Show Ask AI switch has something to show: the server's app door
 * is open for this reader. Settings asks for the door itself, because the
 * header button does not while the switch is off.
 */
export function useAskAiSetting(): boolean {
  const door = useAskAiStore((s) => s.door);
  useEffect(() => {
    void checkAskAiAvailability();
  }, []);
  return door;
}
