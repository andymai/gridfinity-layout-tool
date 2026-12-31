import { useCallback, useMemo, useRef, type Dispatch, type SetStateAction } from 'react';
import type { SceneTraceOptions } from '@/shared/scanTrace';
import { useServerSharpen, type SharpenInput } from '../../useServerSharpen';
import { servedOnSheet, switchSide, withServed, type Status } from './scanStatus';

/**
 * The scan dialog's server run: `start` it for a search, and its trace takes
 * the device's place when it comes, or waits on the other side. `setSheet` keeps
 * the sheet the reader sized last, which a run already under way may have missed.
 */
export function useScanSharpen(setStatus: Dispatch<SetStateAction<Status>>) {
  const { state, start, reset, restore, answerOffer, keep, retry, ask, send } = useServerSharpen();
  const sheet = useRef<SceneTraceOptions | null>(null);
  const startRun = useCallback(
    (input: SharpenInput) =>
      start(input, (served, resting) =>
        setStatus((s) => withServed(s, servedOnSheet(s, served, sheet.current), resting))
      ),
    [start, setStatus]
  );
  const setSheet = useCallback((options: SceneTraceOptions | null) => {
    sheet.current = options;
  }, []);
  const actions = useMemo(
    () => ({
      onOffer: answerOffer,
      onKeep: keep,
      onRetry: retry,
      onAsk: ask,
      onSend: send,
      onSwitch: () => setStatus((s) => (s.kind === 'review' ? switchSide(s) : s)),
    }),
    [answerOffer, keep, retry, ask, send, setStatus]
  );
  return { state, start: startRun, reset, restore, setSheet, actions };
}
