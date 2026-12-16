/**
 * Fill a layer with uniform-sized bins. `fillAllWithSize` runs against
 * the frozen layout snapshot; the resulting bins go into the event
 * payload alongside `fillType: 'uniform'`, `width`, `depth` so apply()
 * is a deterministic push and the fill-analytics subscriber has
 * everything it needs without reading transient store state.
 */

import { ok } from '@/core/result';
import { fillAllWithSize } from '@/shared/utils/fill';
import { layerId as toLayerId, categoryId as toCategoryId } from '@/core/types';
import { defineCommand } from '../../defineCommand';
import { binFillLayerSchema } from '@/core/cqrs/validation/schemas';

export const fillLayer = defineCommand({
  type: 'bin.fillLayer',
  aggregate: 'layout',
  aggregateId: () => 'layout',
  payload: binFillLayerSchema,
  emitted: 'bin.layerFilled',
  schemaVersion: 1,
  middleware: { undoCapture: true, validate: true, analytics: true },
  handle: (payload, ctx) => {
    const layerId = toLayerId(payload.layerId);
    const categoryId = toCategoryId(payload.categoryId);

    const result = fillAllWithSize(
      ctx.aggregate,
      layerId,
      payload.width,
      payload.depth,
      categoryId,
      payload.halfGridMode ?? false
    );

    return ok({
      value: result.bins.length,
      event: {
        payload: {
          layerId,
          binsCreated: result.bins.length,
          bins: result.bins,
          fillType: 'uniform' as const,
          width: payload.width,
          depth: payload.depth,
        },
      },
    });
  },
  apply: (event, draft) => {
    if (event.payload.bins.length === 0) return;
    draft.bins.push(...event.payload.bins);
  },
});
