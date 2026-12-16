/**
 * Update category fields. Captures `previous` values for the fields
 * being changed so undo can revert. apply() Object.assigns onto the
 * matching draft entry.
 */

import type { Result, LayoutError } from '@/core/result';
import { ok, err, layoutInvalidOperation } from '@/core/result';
import type { Category, CategoryId } from '@/core/types';
import { categoryId as toCategoryId } from '@/core/types';
import { defineCommand } from '../../defineCommand';
import { categoryUpdateSchema } from '@/core/cqrs/validation/schemas';

function capturePrevious(category: Category, changes: Partial<Category>): Partial<Category> {
  const previous: Partial<Category> = {};
  for (const key of Object.keys(changes) as Array<keyof Category>) {
    (previous as Record<string, unknown>)[key as string] = category[key];
  }
  return previous;
}

export const updateCategory = defineCommand({
  type: 'category.update',
  aggregate: 'layout',
  aggregateId: () => 'layout',
  payload: categoryUpdateSchema,
  emitted: 'category.updated',
  schemaVersion: 1,
  middleware: { undoCapture: true, validate: true, analytics: true },
  handle: (
    payload,
    ctx
  ): Result<
    {
      value: undefined;
      event: {
        payload: { id: CategoryId; changes: Partial<Category>; previous: Partial<Category> };
      };
    },
    LayoutError
  > => {
    const id = toCategoryId(payload.id);
    const existing = ctx.aggregate.categories.find((c) => c.id === id);
    if (!existing) {
      return err(layoutInvalidOperation('updateCategory', `Category ${id} not found`));
    }

    const changes: Partial<Category> = {};
    if (payload.updates.name !== undefined) changes.name = payload.updates.name;
    if (payload.updates.color !== undefined) changes.color = payload.updates.color;

    return ok({
      value: undefined,
      event: { payload: { id, changes, previous: capturePrevious(existing, changes) } },
    });
  },
  apply: (event, draft) => {
    const category = draft.categories.find((c) => c.id === event.payload.id);
    if (category) Object.assign(category, event.payload.changes);
  },
});
