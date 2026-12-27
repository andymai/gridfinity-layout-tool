import { useEffect } from 'react';
import { useInteractionStore } from '@/core/store';
import { LoadFailureDialog } from '@/shared/components/BackgroundMountBoundary';

export function PlacementLoadFailure() {
  const endPlacement = useInteractionStore((s) => s.endPlacement);
  const endPlacementDrag = useInteractionStore((s) => s.endPlacementDrag);

  // The release of a dragged card cancels a placement in drag mode, which would take the message away.
  useEffect(() => endPlacementDrag(), [endPlacementDrag]);

  return (
    <LoadFailureDialog isOpen reason="dialog_chunk_load:PlacementLayer" onClose={endPlacement} />
  );
}
