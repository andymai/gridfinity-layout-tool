import type { SyncAdapter, SyncableItem } from '@/core/sync/adapters/types';

export function yieldsToAccount(
  adapter: SyncAdapter,
  item: SyncableItem | undefined,
  entry: { modifiedAt: number; deletedAt?: number }
): boolean {
  return (
    item !== undefined &&
    entry.deletedAt === undefined &&
    item.modifiedAt !== entry.modifiedAt &&
    adapter.isUnchangedFromLink?.(item) === true
  );
}
