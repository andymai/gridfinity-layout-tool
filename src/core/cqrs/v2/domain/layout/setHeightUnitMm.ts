/** Set the height unit in mm. Clamps to its range; captures `previousMm` for undo. */

import { ok } from '@/core/result';
import { HEIGHT_UNIT_MM_MAX, HEIGHT_UNIT_MM_MIN } from '@/shared/utils/drawerOutline';
import { clamp } from '@/shared/utils/math';
import { mm } from '@/core/types';
import { defineCommand } from '../../defineCommand';
import { withoutPrintedMarks } from '@/core/cqrs/v2/domain/bin/printedMark';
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
    const newMm = clamp(payload.mm, HEIGHT_UNIT_MM_MIN, HEIGHT_UNIT_MM_MAX);
    return ok({
      value: undefined,
      event: { payload: { mm: newMm, previousMm } },
    });
  },
  apply: (event, draft) => {
    if (event.payload.mm !== event.payload.previousMm) {
      draft.bins = withoutPrintedMarks(draft.bins);
    }
    draft.heightUnitMm = mm(event.payload.mm);
  },
});
