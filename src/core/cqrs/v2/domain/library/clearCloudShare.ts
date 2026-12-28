/**
 * Clear cloudShare metadata from a library entry. The
 * `cqrs/subscribers/libraryPersistence` subscriber listens for
 * `library.cloudShareCleared` and persists the library snapshot.
 */

import { ok } from '@/core/result';
import { joinLinks, linksOf } from '@/core/shareLinks';
import { layoutId as toLayoutId } from '@/core/types';
import { defineCommand } from '../../defineCommand';
import { libraryClearCloudShareSchema } from '@/core/cqrs/validation/librarySchemas';

export const clearCloudShare = defineCommand({
  type: 'library.clearCloudShare',
  aggregate: 'library',
  aggregateId: () => 'library',
  payload: libraryClearCloudShareSchema,
  emitted: 'library.cloudShareCleared',
  schemaVersion: 1,
  middleware: { undoCapture: false, validate: true, analytics: true },
  handle: ({ deleteTokens, ...payload }, { aggregate }) => {
    const layoutId = toLayoutId(payload.layoutId);
    const entry = aggregate.entries.find((e) => e.id === layoutId);
    const left = joinLinks(
      linksOf(entry?.cloudShare).filter(
        (link) => deleteTokens && !deleteTokens.includes(link.deleteToken)
      )
    );
    return ok({
      value: undefined,
      event: { payload: { layoutId, ...(left ? { left } : {}) } },
    });
  },
  apply: (event, draft) => {
    const entry = draft.entries.find((e) => e.id === event.payload.layoutId);
    if (entry) entry.cloudShare = event.payload.left;
  },
});
