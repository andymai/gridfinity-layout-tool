import { useEffect, useRef } from 'react';
import { useInteractionStore } from '@/core/store/interaction';

/**
 * Says each step of the chat in the app's one live region, so a card that asks never takes the
 * focus. `line` is what the next question costs. A change of it waits for the end of the answer,
 * because the region holds one message at a time.
 */
export function useAnnounced(step: string, line: string, working: boolean): void {
  const saidStep = useRef('');
  // The question field describes itself with the line, so the first one needs no words of its own.
  const saidLine = useRef(line);
  useEffect(() => {
    const words = [
      step === saidStep.current ? '' : step,
      working || line === saidLine.current ? '' : line,
    ].filter(Boolean);
    saidStep.current = step;
    if (!working) saidLine.current = line;
    if (words.length > 0) {
      useInteractionStore.getState().announceToScreenReader(words.join(' '));
    }
  }, [step, line, working]);
}
