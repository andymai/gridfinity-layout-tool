/** Set the height unit in mm. Clamps to [1, 50]; captures `previousMm` for undo. */

import { ok } from '@/core/result';
import { clamp } from '@/shared/utils/math';
import { mm } from '@/core/types';
import { defineCommand } from '../../defineCommand';
import { layoutSetHeightUnitMmSchema } from '@/core/cqrs/validation/schemas';

export const setHeightUnitMm = defineCommand({
  type: 'layout.setHeightUnitMm',
  aggregate: 'layout',
  aggregateId: () => 'layout',
  payload: layoutSetHeightUnitMmSchema,
  emitted: 'layout.heightUnitMmSet',
  schemaVersion: 1,
  middleware: { undoCapture: true, validate: true, analytics: true },
  handle: (payload, ctx) => {
    const previousMm = ctx.aggregate.heightUnitMm as number;
    const newMm = clamp(payload.mm, 1, 50);
    return ok({
      value: undefined,
      event: { payload: { mm: newMm, previousMm } },
    });
  },
  apply: (event, draft) => {
    draft.heightUnitMm = mm(event.payload.mm);
  },
});
