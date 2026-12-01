import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { isFeatureEnabled, useFeatureFlag } from '@/shared/hooks/useFeatureFlag';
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
    // A switch turned off meanwhile, in another tab, forgot the question with it.
    if (answer && isFeatureEnabled('server_trace')) {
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
  const flag = useFeatureFlag('server_trace');
  const { answer, door } = useServerTrace(useShallow((s) => ({ answer: s.answer, door: s.door })));
  useEffect(() => {
    if (flag) void checkServerTraceDoor();
  }, [flag]);
  return flag && door === true && answer === 'allowed';
}
