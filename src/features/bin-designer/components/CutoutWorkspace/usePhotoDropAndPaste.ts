import { useEffect } from 'react';
import type { RefObject } from 'react';
import { usePhotoDrop } from '@/shared/hooks/usePhotoDrop';
import { firstPhoto } from '@/shared/photo/photoFile';
import { focusKeepsKey } from '../panel/CutoutsSection/handlers/keyboardHandler';

export type PhotoArrival = 'drop' | 'paste';

/**
 * A photo dropped on the board, or pasted into the editor, goes to Trace a
 * photo. `onPhoto` must be stable: the paste listener re-registers when it
 * changes. `scope` is the board: a paste is ignored while it sits in an inert
 * subtree (a variant's locked editor), which a window listener can't see.
 */
export function usePhotoDropAndPaste(
  enabled: boolean,
  onPhoto: (file: File, how: PhotoArrival) => void,
  scope?: RefObject<HTMLElement | null>
) {
  useEffect(() => {
    if (!enabled) return;
    const onPaste = (e: ClipboardEvent) => {
      if (focusKeepsKey(e.target, 'v') || scope?.current?.closest('[inert]')) return;
      // Another dialog open over the editor owns the paste.
      if (e.target instanceof Element && e.target.closest('[role="dialog"]')) return;
      const file = firstPhoto(e.clipboardData?.files);
      if (!file) return;
      e.preventDefault();
      onPhoto(file, 'paste');
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [enabled, onPhoto, scope]);

  return usePhotoDrop((file) => onPhoto(file, 'drop'), enabled);
}
