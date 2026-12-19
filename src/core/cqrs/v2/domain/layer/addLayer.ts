/**
 * Add a layer. Validates the layer-count limit before generating one. A
 * layer's height is only the default for bins drawn on it, so layers never
 * share out the drawer height. Reads `defaultLayerHeight` from the settings
 * store directly — settings are config-not-state, outside the layout
 * aggregate snapshot.
 */

import type { Result, LayoutError } from '@/core/result';
import { ok, err, layoutLayerLimit } from '@/core/result';
import { generateLayerId, CONSTRAINTS, DEFAULT_LAYER_HEIGHT } from '@/core/constants';
import type { Layer, LayerId } from '@/core/types';
import { heightUnits } from '@/core/types';
import { wholeLayerHeight } from '@/shared/utils/heightUnits';
import { defineCommand } from '../../defineCommand';
import { layerAddSchema } from '@/core/cqrs/validation/schemas';

export const addLayer = defineCommand({
  type: 'layer.add',
  aggregate: 'layout',
  aggregateId: () => 'layout',
  payload: layerAddSchema,
  emitted: 'layer.added',
  schemaVersion: 1,
  middleware: { undoCapture: true, validate: true, analytics: true },
  handle: (
    _payload,
    ctx
  ): Result<{ value: LayerId; event: { payload: { layer: Layer } } }, LayoutError> => {
    const layout = ctx.aggregate;

    if (layout.layers.length >= CONSTRAINTS.LAYERS_MAX) {
      return err(layoutLayerLimit(layout.layers.length, CONSTRAINTS.LAYERS_MAX));
    }

    const defaultLayerHeight = ctx.defaultLayerHeight ?? DEFAULT_LAYER_HEIGHT;
    const id = generateLayerId();
    const layer: Layer = {
      id,
      name: `Layer ${String(layout.layers.length + 1)}`,
      height: heightUnits(wholeLayerHeight(defaultLayerHeight, layout.drawer.height)),
    };

    return ok({
      value: id,
      event: { payload: { layer } },
    });
  },
  apply: (event, draft) => {
    draft.layers.push(event.payload.layer);
  },
});
