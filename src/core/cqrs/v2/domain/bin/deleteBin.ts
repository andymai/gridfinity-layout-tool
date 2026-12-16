/**
 * Delete a bin. The event payload carries the full Bin so undo can
 * reconstruct it (and so the audit log records what was deleted).
 */

import { ok, err } from '@/core/result';
import { layoutInvalidOperation } from '@/core/result';
import { binId as toBinId } from '@/core/types';
import { defineCommand } from '../../defineCommand';
import { binDeleteSchema } from '@/core/cqrs/validation/schemas';

export const deleteBin = defineCommand({
  type: 'bin.delete',
  aggregate: 'layout',
  aggregateId: () => 'layout',
  payload: binDeleteSchema,
  emitted: 'bin.deleted',
  schemaVersion: 1,
  middleware: { undoCapture: true, validate: true, analytics: true },
  handle: (payload, ctx) => {
    const id = toBinId(payload.id);
    const bin = ctx.aggregate.bins.find((b) => b.id === id);
    if (!bin) {
      return err(layoutInvalidOperation('deleteBin', `Bin ${id} not found`));
    }
    return ok({
      value: undefined,
      event: { payload: { bin: { ...bin } } },
    });
  },
  apply: (event, draft) => {
    draft.bins = draft.bins.filter((b) => b.id !== event.payload.bin.id);
  },
});
