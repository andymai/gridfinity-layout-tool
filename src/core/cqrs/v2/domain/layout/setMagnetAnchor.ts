/** Set the layout-scoped magnet anchor. Captures `previousAnchor` for undo. */

import { ok } from '@/core/result';
import { defineCommand } from '../../defineCommand';
import { layoutSetMagnetAnchorSchema } from '@/core/cqrs/validation/schemas';

export const setMagnetAnchor = defineCommand({
  type: 'layout.setMagnetAnchor',
  aggregate: 'layout',
  aggregateId: () => 'layout',
  payload: layoutSetMagnetAnchorSchema,
  emitted: 'layout.magnetAnchorSet',
  schemaVersion: 1,
  middleware: { undoCapture: true, validate: true, analytics: true },
  handle: (payload, ctx) => {
    const previousAnchor = ctx.aggregate.magnetAnchor ?? 'edge';
    return ok({
      value: undefined,
      event: { payload: { anchor: payload.anchor, previousAnchor } },
    });
  },
  apply: (event, draft) => {
    draft.magnetAnchor = event.payload.anchor;
  },
});
