/**
 * Switch the active layout. Captures `previousLayoutId` for undo.
 * No validation that the target id exists — the layout-activation hook
 * handles lookup downstream.
 */

import { ok } from '@/core/result';
import { layoutId as toLayoutId } from '@/core/types';
import { defineCommand } from '../../defineCommand';
import { librarySwitchActiveSchema } from '@/core/cqrs/validation/librarySchemas';

export const switchActive = defineCommand({
  type: 'library.switchActive',
  aggregate: 'library',
  aggregateId: () => 'library',
  payload: librarySwitchActiveSchema,
  emitted: 'library.activeLayoutSwitched',
  schemaVersion: 1,
  middleware: { undoCapture: false, validate: true, analytics: true },
  handle: (payload, ctx) => {
    const newLayoutId = toLayoutId(payload.layoutId);
    const previousLayoutId = ctx.aggregate.activeLayoutId;
    return ok({
      value: undefined,
      event: { payload: { previousLayoutId, newLayoutId } },
    });
  },
  apply: (event, draft) => {
    draft.activeLayoutId = event.payload.newLayoutId;
  },
});
