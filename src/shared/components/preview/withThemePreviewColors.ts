import { flushSync } from '@react-three/fiber';
import { hasCustomPreviewBackground, setPreviewCaptureThemeOnly } from './usePreviewColors';

/**
 * Run a capture with the scene in its theme colors, so saved and published
 * images look the same whatever backdrop this device shows. The flush makes the
 * Canvas commit the swap before `run` renders its frame; call this only from
 * outside a Canvas render or effect, where the flush can run.
 */
export function withThemePreviewColors<T>(run: () => T): T {
  if (!hasCustomPreviewBackground()) return run();
  flushSync(() => setPreviewCaptureThemeOnly(true));
  try {
    return run();
  } finally {
    flushSync(() => setPreviewCaptureThemeOnly(false));
  }
}
