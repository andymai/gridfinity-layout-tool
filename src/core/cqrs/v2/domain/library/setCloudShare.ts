/**
 * Set cloudShare metadata on a library entry. The
 * `cqrs/subscribers/libraryPersistence` subscriber listens for
 * `library.cloudShareUpdated` and persists the library snapshot
 * immediately (cloudShare isn't covered by the debounced useAutoSave).
 * No-ops silently when the layout id isn't in entries.
 */

import { ok } from '@/core/result';
import { joinLinks, linksOf } from '@/core/shareLinks';
import { layoutId as toLayoutId } from '@/core/types';
import type { CloudShareInfo } from '@/core/types';
import { defineCommand } from '../../defineCommand';
import { librarySetCloudShareSchema } from '../../../validation/librarySchemas';

export const setCloudShare = defineCommand({
  type: 'library.setCloudShare',
  aggregate: 'library',
  aggregateId: () => 'library',
  payload: librarySetCloudShareSchema,
  emitted: 'library.cloudShareUpdated',
  schemaVersion: 1,
  middleware: { undoCapture: false, validate: true, analytics: true },
  handle: (payload, { aggregate }) => {
    const layoutId = toLayoutId(payload.layoutId);
    const entry = aggregate.entries.find((e) => e.id === layoutId);
    const [changed] = linksOf(payload.shareInfo);
    const others = linksOf(entry?.cloudShare).filter(
      (link) => link.deleteToken !== changed.deleteToken
    );
    const shareInfo: CloudShareInfo = joinLinks([changed, ...others]) ?? changed;
    return ok({
      value: undefined,
      event: { payload: { layoutId, shareInfo } },
    });
  },
  apply: (event, draft) => {
    const entry = draft.entries.find((e) => e.id === event.payload.layoutId);
    if (entry) entry.cloudShare = event.payload.shareInfo;
  },
});
