import { useEffect } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { checkServerTraceDoor, useServerTrace } from './serverTraceConsent';
import { warmServerTrace } from './serverTrace';

/**
 * Wakes the trace server when a scan opens, for a reader who chose Always, so
 * a GPU is up by the time the photo comes. Anyone else is asked after the
 * device's trace shows, and nothing goes before that.
 */
export function useServerTraceWake(): void {
  useEffect(() => {
    void warmServerTrace();
  }, []);
}

/** Whether a photo scanned here goes to the trace server, for the line that says where it goes. */
export function useServerTraceUpload(): boolean {
  const { answer, door } = useServerTrace(useShallow((s) => ({ answer: s.answer, door: s.door })));
  const allowed = answer === 'allowed';
  // Only a reader who said Always needs the door: everyone else's line says the photo stays.
  useEffect(() => {
    if (allowed) void checkServerTraceDoor();
  }, [allowed]);
  // Until the door answers, a promise that the photo stays could be false, so the line says it goes.
  return allowed && door !== false;
}
