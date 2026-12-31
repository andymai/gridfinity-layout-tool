import { useState } from 'react';
import type { DragEvent } from 'react';
import { dragHasPhoto, firstPhoto } from '@/shared/photo/photoFile';

interface PhotoDrop {
  readonly dragging: boolean;
  readonly dropHandlers: {
    readonly onDragOver: (event: DragEvent<HTMLElement>) => void;
    readonly onDragLeave: (event: DragEvent<HTMLElement>) => void;
    readonly onDrop: (event: DragEvent<HTMLElement>) => void;
  };
}

/**
 * Spread `dropHandlers` on the element that takes a dropped photo. It claims
 * every drag of files, so the browser never opens one in place of the app, and
 * leaves other drags alone. `onPhoto` gets the first photo of a drop; null
 * claims the files and takes none. With `enabled` false it claims nothing.
 * `dragging` is true while a photo that it would take is over the element.
 */
export function usePhotoDrop(onPhoto: ((file: File) => void) | null, enabled = true): PhotoDrop {
  const [dragging, setDragging] = useState(false);
  const claims = (event: DragEvent<HTMLElement>): boolean =>
    enabled && Array.from(event.dataTransfer.types).includes('Files');

  return {
    dragging: enabled && onPhoto !== null && dragging,
    dropHandlers: {
      onDragOver: (event) => {
        if (!claims(event)) return;
        event.preventDefault();
        const takes = onPhoto !== null && dragHasPhoto(event.dataTransfer.items);
        event.dataTransfer.dropEffect = takes ? 'copy' : 'none';
        setDragging(takes);
      },
      onDragLeave: (event) => {
        if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
        setDragging(false);
      },
      onDrop: (event) => {
        setDragging(false);
        if (!claims(event)) return;
        event.preventDefault();
        const file = firstPhoto(event.dataTransfer.files);
        if (file) onPhoto?.(file);
      },
    },
  };
}
