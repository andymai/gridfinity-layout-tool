import { isOfOtherTab } from '@/core/store/library';
import type { AdapterChange } from '@/core/sync/adapters/types';
import { stampAfter } from '@/shared/utils/editStamp';

const PAGE_LOADED_AT = Date.now();

export function deleteChange(id: string, lastEditAt: number): AdapterChange {
  if (!isOfOtherTab(id)) return { kind: 'delete', id, modifiedAt: stampAfter(lastEditAt) };
  const modifiedAt = Number.isFinite(lastEditAt) ? lastEditAt + 1 : PAGE_LOADED_AT;
  return { kind: 'delete', id, modifiedAt, isOfOtherTab: true };
}
