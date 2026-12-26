import type { BinId } from '@/core/types';
import { useInteractionStore } from '@/core/store';

export interface BinInteractionState {
  isBeingDragged: boolean;
  isBeingResized: boolean;
  /** Any interaction is active, also one that does not include this bin. */
  isInteracting: boolean;
}

/**
 * Each pointer move writes a new interaction object, so a selector that returns
 * the object renders every bin on every move. Select only booleans here.
 */
export function useBinInteractionState(binId: BinId): BinInteractionState {
  const isBeingDragged = useInteractionStore(
    ({ interaction }) => interaction?.type === 'drag' && interaction.binIds.includes(binId)
  );
  const isBeingResized = useInteractionStore(
    ({ interaction }) => interaction?.type === 'resize' && interaction.binIds.includes(binId)
  );
  const isInteracting = useInteractionStore(({ interaction }) => interaction !== null);

  return { isBeingDragged, isBeingResized, isInteracting };
}
