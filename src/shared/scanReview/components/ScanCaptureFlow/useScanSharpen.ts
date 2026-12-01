import { useCallback, useRef, type Dispatch, type SetStateAction } from 'react';
import type { SceneTraceOptions } from '@/shared/scanTrace';
import { useServerSharpen, type SharpenInput } from '../../useServerSharpen';
import { servedOnSheet, withServed, type Status } from './scanStatus';

/**
 * The scan dialog's server run: `start` it for a search, and its trace takes
 * the device's place when it comes, or waits behind Compare. `setSheet` keeps
 * the sheet the reader sized last, which a run already under way may have missed.
 */
export function useScanSharpen(setStatus: Dispatch<SetStateAction<Status>>) {
  const { state, start, reset, restore } = useServerSharpen();
  const sheet = useRef<SceneTraceOptions | null>(null);
  const startRun = useCallback(
    (input: SharpenInput) =>
      start(input, (served) =>
        setStatus((s) => withServed(s, servedOnSheet(s, served, sheet.current)))
      ),
    [start, setStatus]
  );
  const setSheet = useCallback((options: SceneTraceOptions | null) => {
    sheet.current = options;
  }, []);
  return { state, start: startRun, reset, restore, setSheet };
}
