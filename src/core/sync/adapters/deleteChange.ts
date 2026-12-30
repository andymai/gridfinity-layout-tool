import { isOfOtherTab } from '@/core/store/library';
import type { AdapterChange } from '@/core/sync/adapters/types';
import { stampAfter } from '@/shared/utils/editStamp';

export function deleteChange(id: string, lastEditAt: number): AdapterChange {
  const seenAt = Number.isFinite(lastEditAt) ? lastEditAt : 0;
  return isOfOtherTab(id)
    ? { kind: 'delete', id, modifiedAt: seenAt + 1, isOfOtherTab: true }
    : { kind: 'delete', id, modifiedAt: stampAfter(seenAt) };
}
