/**
 * Update library entry fields. Accepts only the fields the central
 * pipeline schema allows (name, preview, author) — the v1 store
 * action's `modifiedAt` and `forkedFrom` aren't CQRS-reachable (the
 * validation middleware strips them). Names truncated inside handle()
 * so the event records the value that lands.
 */

import type { Result, LayoutError } from '@/core/result';
import { ok, err, layoutInvalidOperation } from '@/core/result';
import { CONSTRAINTS } from '@/core/constants';
import { layoutId as toLayoutId } from '@/core/types';
import type { LayoutId } from '@/core/types';
import { defineCommand } from '../../defineCommand';
import { libraryUpdateEntrySchema } from '@/core/cqrs/validation/librarySchemas';

export const updateEntry = defineCommand({
  type: 'library.updateEntry',
  aggregate: 'library',
  aggregateId: () => 'library',
  payload: libraryUpdateEntrySchema,
  emitted: 'library.entryUpdated',
  schemaVersion: 1,
  middleware: { undoCapture: false, validate: true, analytics: true },
  handle: (
    payload,
    ctx
  ): Result<
    {
      value: undefined;
      event: { payload: { layoutId: LayoutId; changes: Record<string, unknown> } };
    },
    LayoutError
  > => {
    const id = toLayoutId(payload.layoutId);
    const existing = ctx.aggregate.entries.find((e) => e.id === id);
    if (!existing) {
      return err(layoutInvalidOperation('library.updateEntry', `Entry ${id} not found`));
    }

    const updates = payload.updates;
    const changes: Record<string, unknown> = {};
    if (updates.name !== undefined)
      changes.name = updates.name.slice(0, CONSTRAINTS.NAME_MAX_LENGTH);
    if (updates.preview !== undefined) changes.preview = updates.preview;
    if (updates.author !== undefined) changes.author = updates.author;

    return ok({
      value: undefined,
      event: { payload: { layoutId: id, changes } },
    });
  },
  apply: (event, draft) => {
    const entry = draft.entries.find((e) => e.id === event.payload.layoutId);
    if (entry) {
      Object.assign(entry as Record<string, unknown>, event.payload.changes);
    }
  },
});
