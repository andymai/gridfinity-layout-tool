import { useSyncExternalStore } from 'react';
import type { CutoutWorkspacePointer } from './useCutoutWorkspacePointer';

export interface CursorReadoutProps {
  readonly cursor: CutoutWorkspacePointer['cursor'];
}

/** Where the pointer was last over the board, in mm. It stays after the pointer leaves. */
export function CursorReadout({ cursor }: CursorReadoutProps) {
  const position = useSyncExternalStore(cursor.subscribe, cursor.getState);
  if (!position) return null;
  return (
    <span className="hidden flex-shrink-0 whitespace-nowrap text-micro font-mono text-content-tertiary tabular-nums @4xl:inline">
      {`X: ${position.x.toFixed(1)} \u00a0 Y: ${position.y.toFixed(1)}`}
    </span>
  );
}
