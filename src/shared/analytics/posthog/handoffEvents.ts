/**
 * Moves between a saved design and the layouts that use it.
 *
 * Leaf-tier module: only `./trackEvent`, so the interaction store can
 * deep-import it without the chunk cycle that `events.ts` explains.
 */

import { trackEvent } from './trackEvent';

type DesignHandoffAction = 'sent' | 'placed' | 'tray_placed' | 'opened_designer' | 'back_to_layout';

/** `count` is the number of bins that one placement put on the grid. */
export function trackDesignHandoff(action: DesignHandoffAction, count?: number): void {
  trackEvent('design_handoff', count === undefined ? { action } : { action, count });
}
