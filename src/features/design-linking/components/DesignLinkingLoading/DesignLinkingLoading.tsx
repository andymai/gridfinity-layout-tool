import { useEffect } from 'react';
import { holdResizes } from '../../events/heldResizes';

/**
 * Stands in for `DesignLinkingDialogs` while its file loads.
 *
 * Import it by its path. In the barrel it could move into the file it waits for.
 */
export function DesignLinkingLoading() {
  useEffect(holdResizes, []);
  return null;
}
