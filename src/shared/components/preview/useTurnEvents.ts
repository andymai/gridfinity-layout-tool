import { useMemo, useRef } from 'react';
import { useLatestRef } from '@/shared/hooks/useLatestRef';

/**
 * Props for `OrbitControls` that tell when someone turned, moved or zoomed the
 * view. Its `start` alone also fires for a click, and its `change` alone also
 * fires when the app moves the camera.
 */
export function useTurnEvents(onTurned: () => void) {
  const latest = useLatestRef(onTurned);
  const held = useRef(false);
  return useMemo(
    () => ({
      onStart: () => {
        held.current = true;
      },
      onChange: () => {
        if (!held.current) return;
        held.current = false;
        latest.current();
      },
      onEnd: () => {
        held.current = false;
      },
    }),
    [latest]
  );
}
