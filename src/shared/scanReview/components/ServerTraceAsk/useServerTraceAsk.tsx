import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import {
  checkServerTraceDoor,
  serverTraceUnasked,
  useServerTrace,
  type ServerTraceAnswer,
} from '../../serverTraceConsent';
import { warmServerTrace } from '../../serverTrace';
import { ServerTraceAsk } from './ServerTraceAsk';

/**
 * `ask` resolves once the scan may go on: at once when there is nothing to
 * ask, else when the reader answers or closes the question. Render `prompt`.
 *
 * A scan mounts it when it opens, so it also wakes the trace server then, if
 * the reader allowed it: a GPU is up by the time the photo comes.
 */
export function useServerTraceAsk(): {
  readonly ask: () => Promise<void>;
  readonly prompt: ReactNode;
} {
  const [open, setOpen] = useState(false);
  // One question at a time: scans that start together wait on the same one.
  const pending = useRef<Promise<void> | null>(null);
  const release = useRef<(() => void) | null>(null);

  useEffect(() => {
    void warmServerTrace();
  }, []);

  const ask = useCallback((): Promise<void> => {
    pending.current ??= (async () => {
      if (!(await serverTraceUnasked())) return;
      await new Promise<void>((resolve) => {
        release.current = resolve;
        setOpen(true);
      });
    })().finally(() => {
      pending.current = null;
    });
    return pending.current;
  }, []);

  const onAnswer = useCallback((answer: ServerTraceAnswer | null) => {
    // Closed without an answer: this scan stays on the device, and the next one asks again.
    if (answer) {
      useServerTrace.getState().setAnswer(answer);
      // The device traces first, so a GPU woken now gains that time.
      if (answer === 'allowed') void warmServerTrace();
    }
    setOpen(false);
    release.current?.();
    release.current = null;
  }, []);

  return { ask, prompt: <ServerTraceAsk open={open} onAnswer={onAnswer} /> };
}

/** Whether a photo scanned here goes to the trace server, for the line that says where it goes. */
export function useServerTraceUpload(): boolean {
  const { answer, door } = useServerTrace(useShallow((s) => ({ answer: s.answer, door: s.door })));
  const allowed = answer === 'allowed';
  // Only a reader who said yes needs the door: everyone else's line says the photo stays.
  useEffect(() => {
    if (allowed) void checkServerTraceDoor();
  }, [allowed]);
  return allowed && door === true;
}
