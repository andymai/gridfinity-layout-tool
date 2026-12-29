import { useEffect } from 'react';
import { watchLeaving } from '@/shared/pwa/pageLeave';
import { isChunkLoadError, recoverStaleBundle } from '@/shared/pwa/staleRecovery';
import { SPACEMOUSE_SETTINGS_STORAGE_KEY } from './constants';
import { useSpaceMouseStore } from './settingsStore';

/**
 * Starts SpaceMouse device management while the Settings option is on. Mount
 * once, app-wide. Auto-reconnects to an already-paired device; pairing a new one
 * still needs a user gesture (see requestSpaceMousePairing).
 */
export function useSpaceMouseDevice(): void {
  const enabled = useSpaceMouseStore((s) => s.enabled);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let stop: (() => void) | undefined;
    watchLeaving(import('@/shared/spacemouse/deviceManager'))
      .then((device) => {
        if (!active) return;
        stop = device.stopSpaceMouse;
        device.startSpaceMouse();
      })
      .catch((error: unknown) => {
        if (!active) return;
        useSpaceMouseStore.getState().setConnection('error');
        // The browser can remember a failed import, so the option cannot retry it.
        if (isChunkLoadError(error)) void recoverStaleBundle('spacemouse_chunk_load');
      });
    return () => {
      active = false;
      stop?.();
    };
  }, [enabled]);

  // Another tab's change has to land here too: this tab would keep probing, and
  // its next tuning or connection write would put the old opt-in back.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === SPACEMOUSE_SETTINGS_STORAGE_KEY) void useSpaceMouseStore.persist.rehydrate();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);
}
