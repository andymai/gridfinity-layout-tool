/**
 * Set the layout name. Truncates to NAME_MAX_LENGTH; captures
 * `previousName` for undo.
 */

import { ok } from '@/core/result';
import { CONSTRAINTS } from '@/core/constants';
import { defineCommand } from '../../defineCommand';
import { layoutSetNameSchema } from '@/core/cqrs/validation/schemas';

export const setName = defineCommand({
  type: 'layout.setName',
  aggregate: 'layout',
  aggregateId: () => 'layout',
  payload: layoutSetNameSchema,
  emitted: 'layout.nameSet',
  schemaVersion: 1,
  middleware: { undoCapture: true, validate: true, analytics: true },
  handle: (payload, ctx) => {
    const previousName = ctx.aggregate.name;
    const name = payload.name.slice(0, CONSTRAINTS.NAME_MAX_LENGTH);
    return ok({
      value: undefined,
      event: { payload: { name, previousName } },
    });
  },
  apply: (event, draft) => {
    draft.name = event.payload.name;
  },
});
