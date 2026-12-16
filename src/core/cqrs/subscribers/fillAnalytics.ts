/**
 * Fill Analytics Event Subscriber
 *
 * Forwards `bin.layerFilled` to the PostHog and mlTracking helpers. Stored
 * events from older versions have no `fillType` and are ignored: counting
 * them at replay would distort the metrics of the current period.
 */

import { mlTracking } from '@/shared/analytics/useMLTracking';
import { markFeatureUsed, trackFillOperation, trackBinCreated } from '@/shared/analytics/posthog';
import type { UnsubscribeFn } from '../types';
import type { EventBus } from '../bus/eventBus';

/**
 * Connect the fill-analytics subscriber to the event bus. Returns an
 * unsubscribe function for symmetry with the other subscribers.
 */
export function connectFillAnalytics(bus: EventBus): UnsubscribeFn {
  return bus.subscribe('bin.layerFilled', (event) => {
    const { layerId, fillType, width, depth, bins } = event.payload;
    if (!fillType) return;

    const count = bins.length;
    if (count === 0) return;

    // A fill gives every bin the height of its layer.
    const layerHeight = bins[0].height as number;

    mlTracking.trackFill(
      fillType,
      count,
      layerId,
      fillType === 'uniform' && width !== undefined && depth !== undefined
        ? { width, depth }
        : undefined
    );
    markFeatureUsed('fill');
    trackFillOperation(fillType === 'uniform' ? 'fill_layer' : 'fill_gaps', count);
    trackBinCreated({
      method: fillType === 'uniform' ? 'fill_layer' : 'fill_gaps',
      count,
      ...(fillType === 'uniform' && width !== undefined && depth !== undefined
        ? { width, depth, height: layerHeight }
        : {}),
    });
  });
}
