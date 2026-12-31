import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { aiTraceOn, checkServerTraceDoor, useServerTrace } from './serverTraceConsent';
import { keepServerWarm, warmServerTrace } from './serverTrace';

const KEEP_WARM_TICK_MS = 20_000;

/**
 * Wakes the trace server when a scan opens, for a reader who chose Always, so
 * a GPU is up by the time the photo comes. Anyone else is asked after the
 * device's trace shows, and nothing goes before that. While the scan stays
 * open and in view, it keeps the GPU that it woke or used up for the next photo.
 */
export function useServerTraceWake(): void {
  useEffect(() => {
    void warmServerTrace();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void keepServerWarm();
    }, KEEP_WARM_TICK_MS);
    return () => clearInterval(timer);
  }, []);
}

/** Whether a photo scanned here goes to the trace server, for the line that says where it goes. */
export function useServerTraceUpload(): boolean {
  const { answer, door } = useServerTrace(useShallow((s) => ({ answer: s.answer, door: s.door })));
  // The AI trace sends a photo on a click only, so nothing uploads by itself.
  const allowed = answer === 'allowed' && !aiTraceOn();
  // Only a reader who said Always needs the door: everyone else's line says the photo stays.
  useEffect(() => {
    if (allowed) void checkServerTraceDoor();
  }, [allowed]);
  // Until the door answers, a promise that the photo stays could be false, so the line says it goes.
  return allowed && door !== false;
}
